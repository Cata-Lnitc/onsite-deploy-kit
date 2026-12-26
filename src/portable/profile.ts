import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { directory, treeHashList } from '../core/files.ts';
import { readJson, record, root } from '../deploy/project.ts';
import { digest } from '../deploy/integrity.ts';

export const base = join(root, '.onsite-node');
export const meta = join(base, 'instance.json');
export const sessionPath = join(base, 'session.json');
export const guard = join(base, 'lease.sqlite');
export const slots = join(base, 'slots');
export const backups = join(base, 'backups');
export const sample = join(root, 'examples', 'parcel-board');
export interface NodeSite { siteId: string; port: number; backupMinutes: number; publicOrigin?: string }
export interface NodeProfile {
  site: NodeSite;
  id: string;
  version: string;
  key: string;
  path: string;
}

export function parseNodeSite(input: unknown): NodeSite {
  const fields = ['siteId', 'port', 'backupMinutes'];
  if (input && typeof input === 'object' && Object.hasOwn(input, 'publicOrigin')) fields.push('publicOrigin');
  const raw = record(input, fields);
  if (typeof raw.siteId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(raw.siteId) ||
      typeof raw.port !== 'number' || !Number.isInteger(raw.port) || raw.port < 1024 || raw.port > 65535 ||
      typeof raw.backupMinutes !== 'number' || !Number.isInteger(raw.backupMinutes) ||
      raw.backupMinutes < 15 || raw.backupMinutes > 10080) throw new Error('Invalid site, port or schedule / 站点参数错误');
  const site: NodeSite = { siteId: raw.siteId, port: raw.port, backupMinutes: raw.backupMinutes };
  if (fields.includes('publicOrigin')) {
    if (typeof raw.publicOrigin !== 'string') throw new Error('Expected an HTTPS origin');
    const target = new URL(raw.publicOrigin);
    if (target.protocol !== 'https:' || target.origin !== raw.publicOrigin) throw new Error('Expected only an HTTPS origin');
    site.publicOrigin = target.origin;
  }
  return site;
}

export function profile(): NodeProfile {
  if (!['win32', 'linux', 'darwin'].includes(process.platform)) throw new Error('Unsupported platform');
  directory(root);
  const site = parseNodeSite(readJson(join(root, existsSync(join(root, 'node.site.json')) ? 'node.site.json' : 'node.site.example.json')));
  const path = existsSync(join(root, 'node-project')) ? join(root, 'node-project') : sample;
  const hash = digest(treeHashList(path));
  const p = record(readJson(join(path, 'project.json')), ['id', 'version']);
  if (typeof p.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(p.id) ||
      typeof p.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(p.version) || !lstatSync(join(path, 'app.mjs')).isFile()) {
    throw new Error('Invalid local Node project');
  }
  return { id: p.id, version: p.version, site, key: digest(JSON.stringify([hash, site])), path };
}

export function ensurePrivate(create = false) {
  if (!existsSync(base) && !create) throw new Error('Deploy the Node project first');
  if (existsSync(base)) directory(base);
  if (process.platform === 'win32') {
    const result = spawnSync(join(root, 'runtime', 'ServiceHost.exe'), ['private-node'], {
      cwd: root, timeout: 12000, windowsHide: true, stdio: 'ignore',
      env: { SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot!, 'System32') }
    });
    if (result.status !== 0) throw new Error('Private NTFS directory unavailable. Check ServiceHost.exe');
  } else {
    if (!existsSync(base)) mkdirSync(base, { mode: 0o700 });
    const stat = lstatSync(base);
    if (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) throw new Error('Private instance must be owned by the current user with mode 0700');
  }
  for (const path of [slots, backups]) {
    if (create && !existsSync(path)) mkdirSync(path, { mode: 0o700 });
    if (existsSync(path)) directory(path);
  }
}

export function fileId(value: string) {
  if (typeof value !== 'string' || !/^[a-f0-9]{32}$/.test(value)) throw new Error('Invalid local identifier');
  return value;
}

export function readInstance(plan: NodeProfile) {
  if (!existsSync(meta)) return;
  directory(base);
  const item = readJson(meta);
  if (item.key !== plan.key) throw new Error('Node project or site changed. Restore the matching bundle before reuse');
  const id = fileId(item.slot);
  const file = join(slots, id + '.sqlite');
  directory(slots);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Invalid application database file');
  return { id, file };
}

export function recent() {
  if (!existsSync(sessionPath)) return;
  directory(base);
  const record = readJson(sessionPath);
  fileId(record.token);
  if (!Number.isSafeInteger(record.pid) || record.pid < 1 || !['starting', 'ready', 'stopped', 'failed'].includes(record.phase)) throw new Error('Unexpected Node state');
  return record as { token: string; phase: string; pid: number; updated: string; warning?: string };
}
