// Bounded memory also for mysqldump and large attachments. Deduplication never trusts
// a file merely because its name matches. A reused object must authenticate and hash.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, statfsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { directory } from '../core/files.ts';
import { bounded } from '../core/signature.ts';
import { hashPattern, pointPattern } from '../deploy/contracts.ts';
import { digest } from '../deploy/integrity.ts';
import { home } from '../deploy/project.ts';
import { protect, unwrap } from '../deploy/session.ts';
import { check } from './config.ts';

export const vault = join(home,'vault');
export const objects = join(vault,'objects');
export const indexes = join(vault,'indexes');
export const blockSize = 4 * 1024 * 1024;
export const indexLimit = 64 * 1024 * 1024;
const secret = join(vault,'master.dpapi');
export const randomId = () => randomBytes(16).toString('hex');
export function folder(path: string) {
  if (!existsSync(path)) mkdirSync(path, {mode:0o700});
  directory(path);
  return path;
}
export function put(path: string, bytes: Buffer | string) {
  check(!existsSync(path), 'Refusing to replace an existing archive');
  const temporary = path + '.' + randomId() + '.tmp';
  writeFileSync(temporary, bytes, {flag:'wx',mode:0o600,flush:true});
  renameSync(temporary,path);
}
export function master(create = false) {
  if (create && !existsSync(vault)) {
    folder(vault);
    put(secret,protect({key:randomBytes(32).toString('hex')}));
  }
  directory(vault);
  const data = unwrap(bounded(secret,8192).toString('utf8'));
  try {
    const {key} = JSON.parse(data.toString('utf8'));
    check(typeof key === 'string' && hashPattern.test(key),'Backup key unavailable');
    if (create) { folder(indexes); folder(objects); }
    else { directory(indexes); directory(objects); }
    return Buffer.from(key,'hex');
  } finally { data.fill(0); }
}

export function encrypt(key: Buffer, context: string, bytes: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from('ODK3:' + context));
  return Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
}
export function decrypt(key: Buffer, context: string, bytes: Buffer) {
  check(bytes.length >= 28, 'Archive truncated');
  try {
    const cipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    cipher.setAAD(Buffer.from('ODK3:' + context));
    cipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
  } catch { throw new Error('Backup authentication failed / 备份认证失败'); }
}
export interface Item { path: string; size: number; hash: string; blocks: string[] }
export interface Store {
  key: Buffer;
  binding: string;
  remaining: number;
  reserve: number;
  nextCheck: number;
  added: number;
  reused: number;
}
export function item(path: string): Item { return {path,size:0,hash:'',blocks:[]}; }
function ref(id: string) {
  check(hashPattern.test(id),'Invalid chunk reference');
  return join(objects,id);
}
export function indexPath(id: string) {
  check(pointPattern.test(id),'Invalid checkpoint ID');
  return join(indexes,id + '.odk3');
}
export function readBlock(store: Store, id: string) {
  const bytes = decrypt(store.key,store.binding + ':block:' + id,bounded(ref(id),blockSize + 28));
  check(digest(bytes) === id && bytes.length > 0,'Corrupt backup object');
  return bytes;
}
export function checkSpace(store: Store, bytes: number) {
  const vol = statfsSync(home);
  check(vol.bavail * vol.bsize >= store.reserve + bytes,'Insufficient staging space / 可用空间不足，停止创建副本');
}
export function storeBlock(store: Store, bytes: Buffer) {
  check(bytes.length > 0 && bytes.length <= blockSize, 'Invalid block length');
  const id = digest(bytes);
  const output = ref(id);
  if (existsSync(output)) {
    check(readBlock(store,id).equals(bytes), 'Mismatched existing object');
    store.reused += bytes.length;
  } else {
    if (store.added >= store.nextCheck) {
      checkSpace(store,64 * 2 ** 20);
      store.nextCheck = store.added + 64 * 2 ** 20;
    }
    put(output,encrypt(store.key,store.binding + ':block:' + id,bytes));
    store.added += bytes.length;
  }
  return id;
}
export function sink(store: Store, entry: Item) {
  const hash = createHash('sha256');
  let pending: Buffer[] = [], count = 0;
  function flush() {
    if (count) entry.blocks.push(storeBlock(store,Buffer.concat(pending,count)));
    pending = [];
    count = 0;
  }
  return new Writable({
    write(chunk: Buffer, _encoding, done) {
      try {
        check(chunk.length <= store.remaining,'Backup exceeds project policy');
        store.remaining -= chunk.length;
        entry.size += chunk.length;
        hash.update(chunk);
        for (let pos = 0; pos < chunk.length;) {
          const step = Math.min(blockSize-count,chunk.length-pos);
          pending.push(chunk.subarray(pos,pos+step));
          count += step;
          pos += step;
          if (count === blockSize) flush();
        }
        done();
      } catch (error) { done(error as Error); }
    },
    final(done) {
      try { flush(); entry.hash = hash.digest('hex'); done(); }
      catch (error) { done(error as Error); }
    }
  });
}
export function* replay(store: Store, entry: Item) {
  const hash = createHash('sha256');
  let remaining = entry.size;
  for (const id of entry.blocks) {
    const bytes = readBlock(store,id);
    check(bytes.length === Math.min(blockSize,remaining), 'Unexpected block size');
    remaining -= bytes.length;
    hash.update(bytes);
    yield bytes;
  }
  check(remaining === 0 && hash.digest('hex') === entry.hash,'Restored stream differs / 恢复内容校验不一致');
}
