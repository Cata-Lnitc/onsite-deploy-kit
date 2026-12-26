import { randomBytes } from 'node:crypto';
import { renameSync, writeFileSync, copyFileSync, constants, lstatSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { digestFile } from '../deploy/integrity.ts';

// A portable bundle must extract to the same tree on case-insensitive Windows and macOS volumes.
export function safeRelative(value: string) {
  if (typeof value !== 'string' || !value || value.length > 220 ||
      value.split('/').some(part => !part || part === '.' || part === '..' ||
        part !== part.normalize('NFC') || /[\x00-\x1f\\:*?"<>|]|[. ]$/.test(part) ||
        /^(CON|PRN|AUX|NUL|COM\d|LPT\d)(\.|$)/i.test(part))) {
    throw new Error('Unsafe archive path / 文件路径不安全');
  }
  return value;
}

export function directory(path: string) {
  const absolute = resolve(path);
  const stat = lstatSync(absolute);
  if (!stat.isDirectory() || stat.isSymbolicLink() ||
      realpathSync.native(absolute) !== absolute && process.platform !== 'win32') {
    throw new Error('Use an ordinary local directory without links');
  }
  for (let cur = absolute; dirname(cur) !== cur; cur = dirname(cur)) {
    if (lstatSync(cur).isSymbolicLink()) throw new Error('Directory links are not allowed');
  }
}

export function files(root: string, limit = 512 * 1024 * 1024, maxFiles = 4096) {
  directory(root);
  const entries: string[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  function visit(folder: string) {
    for (const name of readdirSync(join(root, folder)).sort()) {
      const relative = safeRelative(folder ? folder + '/' + name : name);
      const key = relative.toLowerCase();
      if (seen.has(key) || seen.size >= maxFiles * 2) throw new Error('Duplicate or excessive archive paths');
      seen.add(key);
      const stat = lstatSync(join(root, relative));
      if (stat.isDirectory()) visit(relative);
      else if (stat.isFile() && stat.nlink === 1) {
        bytes += stat.size;
        if (bytes > limit || entries.length >= maxFiles) throw new Error('Bundle exceeds configured limits');
        entries.push(relative);
      } else throw new Error('Expected ordinary files without hard links');
    }
  }
  visit('');
  return entries.sort();
}

export function treeHashList(root: string) {
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  return files(root).map(name => digestFile(join(root, name), buffer) + '  ' + name).join('\n') + '\n';
}

export function duplicateTree(source: string, target: string) {
  const entries = files(source);
  mkdirSync(target, { mode: 0o700 });
  for (const name of entries) {
    const output = join(target, name);
    mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
    copyFileSync(join(source, name), output, constants.COPYFILE_EXCL);
  }
}

export function writeJson(path: string, value: unknown) {
  const temporary = path + '.' + randomBytes(8).toString('hex') + '.tmp';
  writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
  renameSync(temporary, path);
}
