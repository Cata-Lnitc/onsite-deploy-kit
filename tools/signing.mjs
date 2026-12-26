// Offline publisher utility. No private key leaves this Windows user's protected storage in plaintext.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authenticate, bounded, fingerprint } from '../src/core/signature.ts';
import { directory } from '../src/core/files.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
function keyPaths() {
  if (process.platform !== 'win32' || !process.env.ODK_KEY_FILE || !process.env.ODK_PUBLIC_KEY) {
    throw new Error('Supply local ODK_KEY_FILE and ODK_PUBLIC_KEY paths on the Windows build machine');
  }
  const secret = resolve(process.env.ODK_KEY_FILE);
  const publicKey = resolve(process.env.ODK_PUBLIC_KEY);
  if (![secret, publicKey].every(p => /^[A-Z]:\\/i.test(p)) || !secret.endsWith('.dpapi')) {
    throw new Error('Local publisher key paths required');
  }
  return { secret, publicKey };
}

function protect(op, input) {
  const result = spawnSync(join(root, 'runtime', 'InstanceHost.exe'), [op], {
    windowsHide: true, timeout: 15000, input: input.toString('base64') + '\n', encoding: 'utf8',
    env: { SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32') }
  });
  if (result.status !== 0 || !result.stdout) throw new Error('Publisher key operation failed');
  return Buffer.from(result.stdout, 'base64');
}

export function signBytes(bytes) {
  const { secret, publicKey } = keyPaths();
  directory(dirname(secret));
  const encoded = protect('unseal', bounded(secret, 8192));
  try {
    const key = createPrivateKey({ key: encoded, format: 'der', type: 'pkcs8' });
    const signature = sign(null, bytes, key);
    authenticate(bounded(publicKey, 1024), bytes, signature);
    return signature;
  } finally { encoded.fill(0); }
}

function createIdentity() {
  const { secret, publicKey } = keyPaths();
  if (existsSync(secret) || existsSync(publicKey)) throw new Error('A publisher key already exists. Choose new paths');
  for (const path of [secret, publicKey]) {
    mkdirSync(dirname(path), { recursive: true });
    directory(dirname(path));
  }
  const pair = generateKeyPairSync('ed25519');
  const pem = createPublicKey(pair.privateKey).export({ format: 'pem', type: 'spki' });
  const encoded = pair.privateKey.export({ format: 'der', type: 'pkcs8' });
  try {
    writeFileSync(secret, protect('seal', encoded), { flag: 'wx', mode: 0o600 });
    writeFileSync(publicKey, pem, { flag: 'wx' });
  } finally { encoded.fill(0); }
  signBytes(Buffer.from('onsite-deploy-kit publisher key check'));
  console.log('Public key SHA-256 (SPKI): ' + fingerprint(pem));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv[2] !== 'init' || process.argv.length !== 3) throw new Error('Use signing.mjs init');
  createIdentity();
}
