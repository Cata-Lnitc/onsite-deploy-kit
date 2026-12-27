import { existsSync, readdirSync } from 'node:fs';
import { Readable } from 'node:stream';
import { bounded } from '../core/signature.ts';
import { hashPattern, pointPattern } from '../deploy/contracts.ts';
import { record } from '../deploy/project.ts';
import { allowedPath, captureAssets, writeAssets } from './assets.ts';
import { blockSize, checkSpace, decrypt, encrypt, indexes, indexLimit, indexPath, item, master, put, randomId, replay, sink } from './chunks.ts';
import type { Item, Store } from './chunks.ts';
import { boundedInt, check } from './config.ts';
import type { Suite } from './config.ts';
import { exportSql, flyway, importSql, newSchema } from './mysql.ts';
import type { Connection } from './mysql.ts';
import { activeOf, canRead, edition, slotOf } from './release.ts';
import type { Active } from './release.ts';

export interface Checkpoint {
  id: string;
  created: string;
  state: Active;
  assets: Item[];
  databases: number;
  sql: Item | null;
  proof: string | null;
  added: number;
  reused: number;
}
export function entries(point: Checkpoint) {
  return point.sql ? [point.sql,...point.assets] : point.assets;
}
export function describe(point: Checkpoint) {
  const {id,created,added,reused,databases} = point;
  return {id,created,added,reused,databases,files:point.assets.length,sqlBytes:point.sql?.size ?? 0};
}
export function validateIndex(suite: Suite, id: string, value: unknown) {
  const p = record(value,['id','created','state','assets','databases','sql','proof','added','reused']);
  check(pointPattern.test(id) && p.id === id && typeof p.created === 'string' &&
    new Date(p.created).toISOString() === p.created,'Unexpected backup ID or date');
  activeOf(p.state,suite);
  const max = suite.policy.maxGiB * 2 ** 30;
  check(Array.isArray(p.assets) && p.assets.length <= suite.policy.maxFiles,'Excessive file count');
  boundedInt(p.databases,0,p.assets.length,'SQLite count');
  if (suite.site.mysqlPort) check(p.sql && typeof p.proof === 'string' && hashPattern.test(p.proof),'Missing SQL proof');
  else check(p.sql === null && p.proof === null,'Unexpected SQL data');
  const seen = new Set<string>();
  const point = value as Checkpoint;
  let bytes = 0;
  for (const entry of entries(point)) {
    record(entry,['path','size','hash','blocks']);
    check(typeof entry.path === 'string' && typeof entry.hash === 'string' && hashPattern.test(entry.hash),
      'Invalid content metadata');
    if (entry === point.sql) check(entry.path === '@sql' && entry.size > 0,'Invalid SQL stream');
    else allowedPath(suite,entry.path);
    const path = entry.path.toLowerCase();
    check(!seen.has(path),'Duplicate path');
    seen.add(path);
    bytes += boundedInt(entry.size,0,max,'content size');
    check(bytes <= max && Array.isArray(entry.blocks) && entry.blocks.length === Math.ceil(entry.size / blockSize) &&
      entry.blocks.every(b => typeof b === 'string' && hashPattern.test(b)),'Invalid object list');
  }
  check(bytes === boundedInt(p.added,0,max,'new bytes') + boundedInt(p.reused,0,max,'reused bytes'),'Invalid totals');
  return point;
}
export function storeFor(suite: Suite, create = false): Store {
  return {key:master(create),binding:suite.key,remaining:suite.policy.maxGiB * 2 ** 30,
    reserve:Math.min(suite.policy.diskGiB * 2 ** 28,2 ** 30),nextCheck:0,added:0,reused:0};
}
export function readIndex(suite: Suite, store: Store, id: string) {
  const decoded = decrypt(store.key,store.binding + ':index:' + id,bounded(indexPath(id),indexLimit + 28));
  return validateIndex(suite,id,JSON.parse(decoded.toString('utf8')));
}
export function saveIndex(suite: Suite, store: Store, point: Checkpoint) {
  const data = Buffer.from(JSON.stringify(validateIndex(suite,point.id,point)));
  check(data.length <= indexLimit,'Backup index too large');
  put(indexPath(point.id),encrypt(store.key,store.binding + ':index:' + point.id,data));
  readIndex(suite,store,point.id);
}
export function listPoints(suite: Suite) {
  if (!existsSync(indexes)) return [];
  const store = storeFor(suite);
  try {
    return readdirSync(indexes).filter(n => /^[a-f0-9]{32}\.odk3$/.test(n))
      .map(file => describe(readIndex(suite,store,file.slice(0,32))))
      .sort((a,b) => b.created.localeCompare(a.created));
  } finally { store.key.fill(0); }
}
export function verifyObjects(store: Store, point: Checkpoint) {
  for (const entry of entries(point)) for (const _block of replay(store,entry)) { /* authenticate each stream */ }
}
export async function applySql(suite: Suite, c: Connection, store: Store, point: Checkpoint, trial: boolean) {
  check(point.sql && point.proof,'Expected a logical backup');
  checkSpace(store,2 * point.sql.size + 64 * 2 ** 20);
  const schema = edition(suite,point.state.schemaRelease,true);
  return newSchema(c,trial,async name => {
    await importSql(suite,c,name,Readable.from(replay(store,point.sql!)),point.proof!);
    await flyway(suite,c,name,schema,'validate');
  });
}
async function rehearse(suite: Suite, c: Connection | undefined, store: Store, point: Checkpoint) {
  const app = edition(suite,point.state.release,true);
  canRead(app,edition(suite,point.state.schemaRelease,true));
  if (point.state.previous) edition(suite,point.state.previous,true);
  // Digest equality ties every restored byte to the stopped, integrity-checked SQLite set.
  for (const entry of point.assets) for (const _block of replay(store,entry)) { /* authenticate */ }
  check(!!point.sql === !!c,'Missing private MySQL process');
  if (c) await applySql(suite,c,store,point,true);
}
export async function capture(suite: Suite, c: Connection | undefined, state: Active) {
  const store = storeFor(suite,true);
  try {
    const {assets,databases} = await captureAssets(suite,store,slotOf(state.slot));
    const sql = c ? item('@sql') : null;
    const proof = c ? await exportSql(suite,c,state.database!,sink(store,sql!)) : null;
    const point: Checkpoint = {id:randomId(),created:new Date().toISOString(),state,assets,databases,sql,proof,
      added:store.added,reused:store.reused};
    validateIndex(suite,point.id,point);
    await rehearse(suite,c,store,point);
    saveIndex(suite,store,point);
    return point;
  } finally { store.key.fill(0); }
}
export async function checkPoint(suite: Suite, c: Connection | undefined, id: string) {
  const store = storeFor(suite);
  try {
    const point = readIndex(suite,store,id);
    await rehearse(suite,c,store,point);
    return point;
  } finally { store.key.fill(0); }
}

export async function clonePoint(suite: Suite, c: Connection | undefined, point: Checkpoint) {
  const store = storeFor(suite);
  try {
    checkSpace(store,point.added + point.reused + (point.sql?.size ?? 0) + 64 * 2 ** 20);
    const slot = await writeAssets(suite,store,point.assets,point.databases);
    const database = c ? await applySql(suite,c,store,point,false) : null;
    return {...point.state,slot,database};
  } finally { store.key.fill(0); }
}
