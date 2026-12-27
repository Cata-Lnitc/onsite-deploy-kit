import { existsSync, lstatSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { digestFile } from '../deploy/integrity.ts';
import { directory, files, safeRelative } from './files.ts';
import { authenticate, bounded } from './signature.ts';

// Verify a trusted extraction. The operator must first authenticate the outer archive independently.
export function verifyMedia(root: string, mode: 'strict' | 'listed' | 'launch' = 'listed') {
  directory(root);
  const index = join(root, 'SHA256SUMS.txt');
  const signed = existsSync(index + '.sig');
  if (mode === 'launch' && !signed && !existsSync(index) && !existsSync(join(root, 'COMPONENTS.json'))) return;
  const data = bounded(index, 4 * 1024 * 1024);
  if (signed) authenticate(bounded(join(root, 'keys', 'release.pub'), 1024), data, bounded(index + '.sig', 64));
  else if (process.platform === 'win32') throw new Error('Missing Windows inventory signature');
  const expected = new Set<string>(['SHA256SUMS.txt']);
  if (signed) expected.add('SHA256SUMS.txt.sig');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const checked = new Set<string>();
  let count = 0;
  for (const line of data.toString('utf8').trimEnd().split('\n')) {
    if (!/^[0-9a-f]{64}  .+$/u.test(line)) throw new Error('Invalid release file list');
    const relative = safeRelative(line.slice(66));
    if (expected.has(relative)) throw new Error('Duplicate file in release manifest');
    expected.add(relative);
    // Runtime stack and pending Java updates have separate, complete checks at the point of use.
    if (mode === 'launch' && /^(?:runtime\/stack\/|updates\/(?:next|suite)\/)/.test(relative)) continue;
    const file = join(root, relative);
    if (!checked.has(dirname(file))) {
      directory(dirname(file));
      checked.add(dirname(file));
    }
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || digestFile(file, buffer) !== line.slice(0, 64)) {
      throw new Error('Damaged release file / 介质文件校验失败 ' + relative);
    }
    count++;
  }
  if (mode === 'strict') {
    const all = files(root, 8 * 1024 ** 3, 48000);
    if (all.length !== expected.size || all.some(file => !expected.has(file))) throw new Error('Unexpected files in clean extraction');
  }
  return { count, signed };
}
