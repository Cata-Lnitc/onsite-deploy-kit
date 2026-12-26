import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const header = Buffer.from('ODK2\x00', 'binary');
const max = 80 * 1024 * 1024;

// The wrapping mechanism is supplied by the platform. Authenticate the instance binding
// and the protected-key bytes as well as the compressed data before parsing its contents.
export function sealRecord(data: unknown, binding: string, wrap: (key: Buffer) => Buffer) {
  const plain = Buffer.from(JSON.stringify(data));
  if (plain.length > max) throw new Error('Backup exceeds 80 MiB uncompressed');
  const key = randomBytes(32);
  try {
    const protectedKey = wrap(key);
    if (!protectedKey.length || protectedKey.length > 8192) throw new Error('Invalid wrapped key');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(protectedKey.length);
    const nonce = randomBytes(12);
    const prefix = Buffer.concat([header, length, protectedKey, nonce]);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.concat([Buffer.from(binding), prefix]));
    const encrypted = cipher.update(gzipSync(plain, { level: 4 }));
    return Buffer.concat([prefix, encrypted, cipher.final(), cipher.getAuthTag()]);
  } finally {
    key.fill(0);
    plain.fill(0);
  }
}

export function openRecord(bytes: Buffer, binding: string, unwrap: (key: Buffer) => Buffer): unknown {
  if (bytes.length <= 36 || bytes.length > max + 65536 || !bytes.subarray(0, 5).equals(header)) throw new Error('Invalid backup format');
  const length = bytes.readUInt16BE(5);
  const start = 7 + length;
  if (!length || length > 8192 || start + 28 >= bytes.length) throw new Error('Invalid protected-key length');
  const key = unwrap(bytes.subarray(7, start));
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(start, start + 12));
    decipher.setAAD(Buffer.concat([Buffer.from(binding), bytes.subarray(0, start + 12)]));
    decipher.setAuthTag(bytes.subarray(-16));
    const data = Buffer.concat([decipher.update(bytes.subarray(start + 12, -16)), decipher.final()]);
    return JSON.parse(gunzipSync(data, { maxOutputLength: max }).toString('utf8'));
  } catch {
    throw new Error('Backup authentication failed / 恢复点校验失败，保留原实例');
  } finally { key.fill(0); }
}
