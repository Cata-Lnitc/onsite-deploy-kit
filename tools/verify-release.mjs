import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authenticate, bounded, fingerprint } from '../src/core/signature.ts';
import { digestFile } from '../src/deploy/integrity.ts';

const argv = process.argv.slice(2);
if (argv.length < 1 || argv.length > 2) throw new Error('verify-release.mjs ARCHIVE [PINNED-PUBLIC-KEY]');
const file = resolve(argv[0]);
const pub = bounded(argv[1] ?? fileURLToPath(new URL('../keys/release.pub', import.meta.url)), 1024);
const signed = bounded(file + '.sha256', 2048);
authenticate(pub, signed, bounded(file + '.sha256.sig', 64));
if (!signed.equals(Buffer.from(digestFile(file) + '  ' + basename(file) + '\n'))) throw new Error('Archive digest or name mismatch');
console.log('Verified / 签名与摘要通过  ' + basename(file) + '\nSPKI SHA-256  ' + fingerprint(pub));
