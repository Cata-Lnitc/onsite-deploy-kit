import { createHash, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, lstatSync, openSync, readSync, renameSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { directory } from '../core/files.ts';
import { hashPattern, pointPattern } from '../deploy/contracts.ts';
import { digestFile } from '../deploy/integrity.ts';
import { home, root } from '../deploy/project.ts';
import { loadRecipient, options, pinnedPublicKey } from '../deploy/transfer.ts';
import { blockSize, checkSpace, decrypt, encrypt, folder, indexLimit, indexPath, randomId, readBlock, storeBlock } from './chunks.ts';
import { check } from './config.ts';
import type { Suite } from './config.ts';
import { entries, readIndex, saveIndex, storeFor, validateIndex, verifyObjects } from './vault.ts';
import type { Checkpoint } from './vault.ts';

const marker = Buffer.from('ODKX3\x00');
const unique = (p: Checkpoint) => new Set(entries(p).flatMap(e => e.blocks));
const label = (suite: Suite, id: string) => 'send:' + suite.key + ':' + id;

export function exportPackage(suite: Suite,id: string,pin: string) {
  check(pointPattern.test(id) && hashPattern.test(pin),'Expected point ID and public key hash');
  const target = pinnedPublicKey(pin);
  const out = join(folder(join(folder(join(home,'transfer')),'outbox')),id + '.odkx3');
  check(!existsSync(out),'Export already exists');
  const temporary = out + '.' + randomId() + '.tmp';
  const key = randomBytes(32);
  const store = storeFor(suite);
  try {
    const point = readIndex(suite,store,id);
    verifyObjects(store,point);
    checkSpace(store,point.added+point.reused+indexLimit);
    const fd = openSync(temporary,'wx',0o600);
    const hash = createHash('sha256');
    function write(bytes: Buffer) {
      hash.update(bytes);
      let offset = 0;
      while (offset < bytes.length) {
        const written = writeSync(fd,bytes,offset,bytes.length-offset);
        check(written > 0,'Export write failed');
        offset += written;
      }
    }
    function send(name: string, data: Buffer) {
      const body = encrypt(key,label(suite,id) + ':' + name,data);
      const size = Buffer.alloc(4);
      size.writeUInt32BE(body.length);
      write(size);
      write(body);
    }
    try {
      write(marker);
      write(publicEncrypt({...options,key:target},key));
      send('index',Buffer.from(JSON.stringify(point)));
      for (const name of unique(point)) send(name,readBlock(store,name));
      fsyncSync(fd);
    } finally { closeSync(fd); }
    const expected = hash.digest('hex');
    check(digestFile(temporary) === expected,'Export failed verification');
    renameSync(temporary,out);
    return expected;
  } finally { store.key.fill(0); key.fill(0); }
}
export function importPackage(suite: Suite,id: string,pin: string) {
  check(pointPattern.test(id) && hashPattern.test(pin) && !existsSync(indexPath(id)),'Expected new ID and SHA-256');
  directory(join(home,'transfer'));
  directory(join(root,'recovery'));
  const path = join(root,'recovery',id + '.odkx3');
  const stat = lstatSync(path);
  check(stat.isFile() && stat.nlink === 1 && stat.size <= suite.policy.maxGiB * 2 ** 30 * 2 &&
    digestFile(path) === pin, 'Expected an independently approved package hash');
  const receiver = loadRecipient();
  const store = storeFor(suite,true);
  const hash = createHash('sha256');
  const fd = openSync(path,'r');
  function read(size: number) {
    const bytes = Buffer.allocUnsafe(size);
    let done = 0;
    while (done < size) {
      const n = readSync(fd,bytes,done,size-done,null);
      check(n > 0,'Truncated recovery archive');
      done += n;
    }
    hash.update(bytes);
    return bytes;
  }
  try {
    check(read(marker.length).equals(marker),'Invalid recovery archive');
    const key = privateDecrypt({...options,key:receiver},read(384));
    try {
      function receive(name: string, limit: number) {
        const length = read(4).readUInt32BE();
        check(length > 28 && length <= limit + 28,'Invalid transfer frame length');
        return decrypt(key,label(suite,id) + ':' + name,read(length));
      }
      const point = validateIndex(suite,id,JSON.parse(receive('index',indexLimit).toString('utf8')));
      for (const name of unique(point)) check(storeBlock(store,receive(name,blockSize)) === name,'Chunk order mismatch');
      check(readSync(fd,Buffer.alloc(1),0,1,null) === 0 && hash.digest('hex') === pin,'Transfer changed in transit');
      verifyObjects(store,point);
      saveIndex(suite,store,point);
      return point;
    } finally { key.fill(0); }
  } finally { closeSync(fd); store.key.fill(0); }
}
