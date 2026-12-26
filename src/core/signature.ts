import { createPublicKey, verify } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { digest } from '../deploy/integrity.ts';

export function bounded(path: string, limit: number) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > limit || stat.nlink !== 1) throw new Error('Unexpected file type or size');
  return readFileSync(path);
}

export function fingerprint(pem: Buffer | string) {
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Ed25519 public key required');
  return digest(key.export({ format: 'der', type: 'spki' }));
}

export function authenticate(pem: Buffer | string, input: Buffer, signature: Buffer) {
  fingerprint(pem);
  if (signature.length !== 64 || !verify(null, input, pem, signature)) {
    throw new Error('Signature verification failed / 签名验证失败');
  }
}
