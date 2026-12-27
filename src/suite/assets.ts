import { closeSync, createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, openSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { files, safeRelative } from '../core/files.ts';
import { digest, digestFile } from '../deploy/integrity.ts';
import { check, slotsRoot } from './config.ts';
import type { Suite } from './config.ts';
import { checkSpace, folder, item, randomId, replay, sink } from './chunks.ts';
import type { Item, Store } from './chunks.ts';
import { slotOf } from './release.ts';

export function allowedPath(suite: Suite, path: string) {
  const parts = safeRelative(path).split('/');
  check(parts.length > 1 && suite.policy.components.some(component => component === parts[0]),
    'Place assets under an enabled java/ or python/ directory');
  check(!/-(?:wal|shm|journal)$/i.test(path), 'SQLite sidecars are not standalone assets');
  return path;
}
export function newSlot(suite: Suite) {
  folder(slotsRoot);
  const id = randomId();
  const path = join(slotsRoot,id);
  mkdirSync(path,{mode:0o700});
  for (const part of suite.policy.components) mkdirSync(join(path,part));
  return id;
}
const magic = Buffer.from('SQLite format 3\x00');
function sqlite(path: string) {
  const fd = openSync(path,'r');
  try {
    const header = Buffer.alloc(16);
    return readSync(fd,header,0,16,0) === 16 && header.equals(magic);
  } finally { closeSync(fd); }
}
function validateDatabase(path: string) {
  const db = new DatabaseSync(path, {readOnly:true,allowExtension:false});
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY;');
    const rows = db.prepare('PRAGMA integrity_check(1)').all();
    check(rows.length === 1 && rows[0]?.integrity_check === 'ok' && !db.prepare('PRAGMA foreign_key_check').get(),
      'SQLite integrity or foreign key check failed');
  } finally { db.close(); }
}
function inspect(suite: Suite, path: string, verify: boolean) {
  const names = files(path,suite.policy.maxGiB * 2 ** 30,suite.policy.maxFiles);
  const namesSet = new Set(names);
  const ordinary: string[] = [];
  let databases = 0;
  for (const name of names) {
    const full = join(path,name);
    if (/-(?:wal|shm|journal)$/i.test(name)) {
      const stem = name.slice(0,name.lastIndexOf('-'));
      check(namesSet.has(stem) && sqlite(join(path,stem)) &&
        (name.endsWith('-shm') || lstatSync(full).size === 0), 'Stop writers and checkpoint SQLite WAL before capture');
      continue;
    }
    allowedPath(suite,name);
    if (verify) {
      if (sqlite(full)) {
        check(['-wal','-journal'].every(suffix => !existsSync(full+suffix) || lstatSync(full+suffix).size === 0),
          'SQLite WAL is not drained. Checkpoint in the application first');
        validateDatabase(full);
        databases++;
      } else check(!/\.(?:sqlite\d?|db)$/i.test(name),'Unreadable SQLite file in managed assets');
    }
    ordinary.push(name);
  }
  return {names:ordinary,databases};
}
export function treeId(items: Item[]) {
  return digest(JSON.stringify(items.map(({path,size,hash}) => [path,size,hash])));
}
export function assetFingerprint(suite: Suite, path: string) {
  const info = inspect(suite,path,true);
  const scratch = Buffer.allocUnsafe(1024 * 1024);
  return treeId(info.names.map(name => {
    const full = join(path,name);
    return {...item(name),size:lstatSync(full).size,hash:digestFile(full,scratch)};
  }));
}
export async function captureAssets(suite: Suite, store: Store, path: string) {
  const {names,databases} = inspect(suite,path,true);
  const assets: Item[] = [];
  for (const name of names) {
    const entry = item(name);
    await pipeline(createReadStream(join(path,name)),sink(store,entry));
    assets.push(entry);
  }
  const scratch = Buffer.allocUnsafe(1024 * 1024);
  check(JSON.stringify(names) === JSON.stringify(inspect(suite,path,false).names) &&
    assets.every(a => digestFile(join(path,a.path),scratch) === a.hash),
    'Managed files changed during capture / 附件在备份期间发生变化');
  return {assets,databases};
}

export async function writeAssets(suite: Suite, store: Store, assets: Item[], databases: number) {
  checkSpace(store,assets.reduce((total,a)=>total+a.size+4096,0));
  const slot = newSlot(suite);
  const path = slotOf(slot);
  for (const entry of assets) {
    const file = join(path,allowedPath(suite,entry.path));
    mkdirSync(dirname(file),{recursive:true,mode:0o700});
    await pipeline(Readable.from(replay(store,entry)),createWriteStream(file,{flags:'wx',mode:0o600,flush:true}));
  }
  const info = inspect(suite,path,true);
  const scratch = Buffer.allocUnsafe(1024 * 1024);
  check(info.databases === databases && info.names.length === assets.length &&
    assets.every((a,i) => info.names[i] === a.path && digestFile(join(path,a.path),scratch) === a.hash),
    'Recovered assets differ');
  return slot;
}
