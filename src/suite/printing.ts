// The print ledger belongs to the physical site. It never follows the selected data slot.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bounded } from '../core/signature.ts';
import { hashPattern } from '../deploy/contracts.ts';
import { digest } from '../deploy/integrity.ts';
import { home, payload, readJson, record } from '../deploy/project.ts';
import { protect, unwrap } from '../deploy/session.ts';
import { boundedInt, check, slug } from './config.ts';
import type { Suite } from './config.ts';
import { put, randomId } from './chunks.ts';

export interface Device {
  id: string;
  printer: string | null;
  widthMm: number;
  heightMm: number;
  xMm: number;
  yMm: number;
}
export interface Job { id: string; device: string; text: string; widthMm: number; heightMm: number }
type Receipt = 'proof' | 'submitted' | 'uncertain';
export const exampleDevice: Device = {id:'proof-01',printer:null,widthMm:70,heightMm:40,xMm:0,yMm:0};
export const jobId = (id: unknown) => {
  check(typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id),'Invalid job ID');
  return id;
};
export function deviceOf(raw: unknown): Device {
  const d = record(raw,['id','printer','widthMm','heightMm','xMm','yMm']);
  slug(d.id);
  check(d.printer === null || (typeof d.printer === 'string' && d.printer.trim().length > 0 &&
    d.printer.length <= 120 && !/[\x00-\x1f\\/:*?"<>|]/.test(d.printer)),'Use an approved local printer name');
  for (const value of [d.widthMm,d.heightMm]) boundedInt(value,20,300,'label dimension');
  for (const value of [d.xMm,d.yMm]) check(typeof value === 'number' && Number.isFinite(value) && Math.abs(value)<=10,
    'Invalid calibration offset');
  return d as unknown as Device;
}
export function devices(): Device[] {
  const file = join(payload,'devices.json');
  const list = existsSync(file) ? readJson(file) : [exampleDevice];
  check(Array.isArray(list) && list.length > 0 && list.length <= 32,'Invalid device list');
  const result = list.map(deviceOf);
  check(new Set(result.map(d=>d.id)).size === result.length,'Duplicate device ID');
  return result;
}
export function jobOf(raw: unknown, device: Device) {
  const j = record(raw,['id','device','text','widthMm','heightMm']);
  check(j.device === device.id && j.widthMm === device.widthMm && j.heightMm === device.heightMm &&
    typeof j.text === 'string' && /^[\p{L}\p{N} _.-]{1,32}$/u.test(j.text),'Invalid device, payload or dimensions');
  return {id:jobId(j.id),device:device.id,text:j.text,widthMm:device.widthMm,heightMm:device.heightMm};
}
export function agentKey(id: string, create = false) {
  const file = join(home,'device-' + slug(id) + '.dpapi');
  if (create && !existsSync(file)) put(file,protect({token:randomBytes(32).toString('hex')}));
  const {token} = JSON.parse(unwrap(bounded(file,8192).toString('utf8')).toString('utf8'));
  check(typeof token === 'string' && hashPattern.test(token),'Device not paired');
  return token;
}
export function ledger(db: DatabaseSync) {
  db.exec(`PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS queue (
      id TEXT PRIMARY KEY, device TEXT NOT NULL, body TEXT NOT NULL, stamp TEXT NOT NULL,
      state TEXT NOT NULL, ticket TEXT, changed INTEGER NOT NULL);
    UPDATE queue SET state='uncertain',ticket=NULL WHERE state='claimed';`);
  const row = (id: string) => db.prepare('SELECT * FROM queue WHERE id=?').get(jobId(id));
  function enqueue(job: Job) {
    const body = JSON.stringify(job), stamp = digest(body);
    db.prepare("INSERT OR IGNORE INTO queue VALUES(?,?,?,?,'queued',NULL,?)")
      .run(job.id,job.device,body,stamp,Date.now());
    const saved = row(job.id)!;
    check(saved.stamp === stamp,'A job ID belongs to a different label');
    return {id:job.id,state:String(saved.state)};
  }
  function expire() {
    db.prepare("UPDATE queue SET state='uncertain',ticket=NULL WHERE state='claimed' AND changed < ?").run(Date.now()-120000);
  }
  function claim(device: Device,id: string) {
    expire();
    const ticket = randomId();
    const current = row(id);
    check(current?.device === device.id && current.state === 'queued','Already claimed or incorrect device');
    const job = jobOf(JSON.parse(String(current.body)),device);
    check(digest(JSON.stringify(job)) === current.stamp,'Job contents changed');
    const result = db.prepare("UPDATE queue SET state='claimed',ticket=?,changed=? WHERE device=? AND id=? AND state='queued'")
      .run(ticket,Date.now(),device.id,id);
    check(result.changes === 1,'Already claimed');
    return {ticket,job};
  }
  function receipt(device: Device,id: string,ticket: string,state: Receipt) {
    expire();
    check(state === 'uncertain' || state === (device.printer?'submitted':'proof'),'Unexpected device receipt');
    const result = db.prepare("UPDATE queue SET state=?,changed=?,ticket=NULL WHERE device=? AND id=? AND ticket=? AND state='claimed'")
      .run(state,Date.now(),device.id,jobId(id),ticket);
    check(result.changes === 1,'Invalid claim');
    return {id,state};
  }
  function resolve(device: Device,id: string,decision: string) {
    expire();
    check(decision === 'verified' || decision === 'void','Manual review required');
    const result = db.prepare("UPDATE queue SET state=?,changed=? WHERE device=? AND id=? AND state IN ('uncertain','submitted')")
      .run(decision,Date.now(),device.id,jobId(id));
    check(result.changes === 1,'Nothing to reconcile');
    return {id,state:decision};
  }
  function list(device: Device) {
    expire();
    return db.prepare('SELECT id,state,changed FROM queue WHERE device=? ORDER BY changed DESC LIMIT 40').all(device.id);
  }
  return {enqueue,claim,receipt,list,resolve};
}
function authorized(req: IncomingMessage, token: string) {
  const supplied = Buffer.from(req.headers.authorization ?? '');
  const expected = Buffer.from('Bearer ' + token);
  return supplied.length === expected.length && timingSafeEqual(supplied,expected);
}
export async function broker(suite: Suite) {
  const port = suite.site.printPort;
  if (!port) return;
  let online = false;
  const keys = new Map(devices().map(d => [d.id,{device:d,key:agentKey(d.id,true)}]));
  const token = randomBytes(32).toString('hex');
  const database = new DatabaseSync(join(home,'print.sqlite3'),{allowExtension:false});
  const queue = ledger(database);
  async function handle(req: IncomingMessage, res: ServerResponse) {
    try {
      check(online && req.method === 'POST' && req.headers.host === '127.0.0.1:' + port &&
        !req.headers.origin && req.headers['content-type'] === 'application/json' &&
        req.socket.remoteAddress === '127.0.0.1','Unavailable');
      let bytes = '';
      req.setEncoding('utf8');
      for await (const chunk of req) { bytes += chunk; check(bytes.length <= 2048,'Job too large'); }
      const data = JSON.parse(bytes);
      const pair = keys.get(data.device);
      check(pair,'Unknown device');
      const {device,key} = pair;
      let result;
      if (req.url === '/jobs' && authorized(req,token)) result = queue.enqueue(jobOf(data,device));
      else {
        check(authorized(req,key),'Agent identity required');
        if (req.url === '/claim') result = queue.claim(device,data.id);
        else if (req.url === '/receipt') result = queue.receipt(device,data.id,data.ticket,data.state);
        else if (req.url === '/resolve') result = queue.resolve(device,data.id,data.decision);
        else if (req.url === '/list') result = queue.list(device);
        else throw new Error('Unknown route');
      }
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'}).end(JSON.stringify(result));
    } catch { res.writeHead(409,{'content-type':'application/json'}).end('{"error":"Job refused"}'); }
  }
  const server = createServer({maxHeaderSize:4096,requestTimeout:5000,headersTimeout:5000},handle);
  server.maxConnections = 16;
  await new Promise<void>((resolve,reject) => {
    server.once('error',reject);
    server.listen(port,'127.0.0.1',resolve);
  });
  return {
    token, enable(value: boolean) { online = value; },
    close: async () => {
      online = false;
      await new Promise<void>(resolve => { server.close(()=>resolve()); server.closeAllConnections(); });
      database.close();
    }
  };
}
