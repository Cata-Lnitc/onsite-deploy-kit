import { existsSync, unlinkSync } from 'node:fs';
import { createServer, get } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { writeJson } from '../core/files.ts';
import { base, ensurePrivate, fileId, profile, readInstance, sessionPath } from './profile.ts';
import type { NodeProfile } from './profile.ts';
import { backupNode, exclusive, initializeNode, newId, nodeDue, open } from './storage.ts';

export interface LocalApp {
  install(db: DatabaseSync): void;
  check(db: DatabaseSync): void;
  handle(req: IncomingMessage, res: ServerResponse, db: DatabaseSync): void | Promise<void>;
}

export async function moduleFor(plan: NodeProfile): Promise<LocalApp> {
  const app = await import(pathToFileURL(join(plan.path, 'app.mjs')).href);
  if (['install', 'check', 'handle'].some(key => typeof app[key] !== 'function')) throw new Error('Invalid Node project contract');
  return app;
}

function probe(port: number, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = get({ host: '127.0.0.1', port, path, agent: false, signal: AbortSignal.timeout(6000) }, res => {
      res.resume();
      res.once('error', reject);
      res.once('end', () => res.statusCode === 200 ? resolve() : reject(new Error('HTTP readiness failed')));
    });
    req.once('error', reject);
  });
}

export async function serve(initial: boolean, expected: string, token = newId()) {
  fileId(token);
  const plan = profile();
  if (plan.key !== expected) throw new Error('Project changed since approval');
  ensurePrivate(initial);
  const lease = exclusive();
  let stop = false;
  let db: DatabaseSync | undefined;
  const signal = join(base, 'stop-' + token);
  const mark = (phase: string, warning?: string) => writeJson(sessionPath,
    { phase, token, updated: new Date().toISOString(), pid: process.pid, warning });
  const { port, publicOrigin } = plan.site;
  const localHost = '127.0.0.1:' + port;
  const host = publicOrigin && new URL(publicOrigin).host;
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000, keepAliveTimeout: 2500 });
  let failed = true;
  try {
    mark('starting');
    const app = await moduleFor(plan);
    if (initial) initializeNode(plan, app.install);
    const instance = readInstance(plan);
    if (!instance) throw new Error('Deploy the Node app first');
    const live = db = open(instance.file);
    app.check(live);
    if (nodeDue(plan)) await backupNode(plan, live);
    server.on('request', async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      res.setHeader('Referrer-Policy', 'no-referrer');
      const allowed = req.headers.host === localHost || (host && req.headers.host === host);
      const origin = req.headers.origin;
      if (!allowed || (origin && !['http://' + localHost, publicOrigin].includes(origin)) ||
          (req.method !== 'GET' && req.headers['x-onsite-app'] !== '1')) {
        res.writeHead(403).end();
        return;
      }
      try {
        if (req.url === '/health/ready' && req.method === 'GET') {
          app.check(live);
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 'UP', version: plan.version }));
        } else await app.handle(req, res, live);
      } catch {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      }
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen({ host: '127.0.0.1', port, exclusive: true }, resolve);
    });
    await probe(port, '/health/ready');
    await probe(port, '/');
    process.once('SIGINT', () => { stop = true; });
    process.once('SIGTERM', () => { stop = true; });
    mark('ready');
    let next = Date.now() + 60000;
    while (!stop && !existsSync(signal)) {
      if (Date.now() >= next) {
        next = Date.now() + 60000;
        try { if (nodeDue(plan)) { await backupNode(plan, live); mark('ready'); } }
        catch { mark('ready', 'Backup failed / 备份失败'); next = Date.now() + 300000; }
      }
      await delay(300);
    }
    failed = false;
  } finally {
    if (server.listening) {
      const limit = setTimeout(() => server.closeAllConnections(), 8000);
      await new Promise<void>(resolve => server.close(() => resolve()));
      clearTimeout(limit);
    }
    db?.close();
    if (existsSync(signal)) unlinkSync(signal);
    mark(failed ? 'failed' : 'stopped');
    lease.close();
  }
}
