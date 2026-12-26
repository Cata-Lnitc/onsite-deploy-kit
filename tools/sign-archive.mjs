import { basename, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { bounded } from '../src/core/signature.ts';
import { digestFile } from '../src/deploy/integrity.ts';
import { signBytes } from './signing.mjs';

const [input, approved, ...extra] = process.argv.slice(2);
if (extra.length || !input || !/^[0-9a-f]{64}$/.test(approved ?? '') ||
    !/^onsite-deploy-kit-v\d+\.\d+\.\d+-(linux|darwin)-(x64|arm64)-(tools|private)\.tar\.gz$/.test(basename(input))) {
  throw new Error('Expected reviewed native Node archive and independent SHA-256 approval');
}
const file = resolve(input);
const receipt = bounded(file + '.sha256', 2048);
if (digestFile(file) !== approved || !receipt.equals(Buffer.from(approved + '  ' + basename(file) + '\n'))) {
  throw new Error('Archive mismatch');
}
writeFileSync(file + '.sha256.sig', signBytes(receipt), { flag: 'wx' });
console.log('Signed ' + basename(file));
