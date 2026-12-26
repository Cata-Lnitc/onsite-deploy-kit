import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function digest(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex');
}

export function digestFile(file: string, buffer = Buffer.allocUnsafe(1024 * 1024)) {
  const hash = createHash('sha256');
  const fd = openSync(file, 'r');
  try {
    let count: number;
    while ((count = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, count));
    }
  } finally { closeSync(fd); }
  return hash.digest('hex');
}

// Compare the exact set of packaged files as well as their contents.
// An external trusted digest is still needed to establish publisher identity.
export function inventory(root: string) {
  const records: string[] = [];
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  function visit(relative: string) {
    const path = join(root, relative);
    const entry = lstatSync(path);
    if (entry.isDirectory()) {
      for (const name of readdirSync(path).sort()) visit(relative + '/' + name);
    } else if (entry.isFile()) {
      records.push(digestFile(path, buffer) + '  ' + relative);
    } else {
      throw new Error('Unsupported link in offline payload / 离线包中存在链接');
    }
  }
  for (const item of ['stack', 'InstanceHost.exe', 'WindowsInventory.exe', 'node.exe']) visit(item);
  return records.join('\n') + '\n';
}

export function verifyPayload(runtime: string): string {
  const manifest = join(runtime, 'payload.sha256');
  const stat = lstatSync(manifest);
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw new Error('Unexpected payload manifest');
  const expected = readFileSync(manifest, 'utf8');
  if (inventory(runtime) !== expected) {
    throw new Error('Payload mismatch. Re-extract trusted media. / 程序包校验失败，请使用完整原包。');
  }
  return digest(expected);
}
