// Explicit, offline re-encryption to an independently verified recovery recipient.
// The sender and receiver authenticate file fingerprints through a separate trusted channel.
import { constants, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { openRecord, sealRecord } from '../core/envelope.ts';
import { directory } from '../core/files.ts';
import { bounded } from '../core/signature.ts';
import { hashPattern, pointPattern } from './contracts.ts';
import { digest } from './integrity.ts';
import { encodePoint, openPoint, validatePoint } from './points.ts';
import type { Point } from './points.ts';
import { getPlan, home, root } from './project.ts';
import { forRestore } from './releases.ts';
import { installed, locked, protect, unwrap } from './session.ts';

const transfer = join(home, 'transfer');
const secret = join(transfer, 'receiver.dpapi');
const publicFile = join(transfer, 'receiver.pub');
const inbound = join(root, 'recovery');
export const transferCommands = ['receiver-init', 'export-point', 'import-point'];
export const options = { oaepHash: 'sha256', padding: constants.RSA_PKCS1_OAEP_PADDING };
const label = (key: string, id: string) => 'transfer-v1:' + key + ':' + id;

function folder(path: string) {
  if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  directory(path);
  return path;
}

function write(file: string, data: Buffer | string) {
  writeFileSync(file, data, { flag: 'wx', mode: 0o600, flush: true });
}

export function loadRecipient() {
  const raw = unwrap(bounded(secret, 8192).toString('utf8'));
  try {
    const der = Buffer.from(JSON.parse(raw.toString('utf8')).key, 'base64');
    try { return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }); }
    finally { der.fill(0); }
  } finally { raw.fill(0); }
}

export function enroll() {
  folder(transfer);
  if (!existsSync(secret)) {
    if (existsSync(publicFile)) throw new Error('Existing recipient lacks its private key. Preserve it for review');
    const pair = generateKeyPairSync('rsa', { modulusLength: 3072 });
    const bytes = pair.privateKey.export({ format: 'der', type: 'pkcs8' });
    try { write(secret, protect({ key: bytes.toString('base64') })); }
    finally { bytes.fill(0); }
  }
  const receiver = loadRecipient();
  const pem = createPublicKey(receiver).export({ type: 'spki', format: 'pem' });
  if (!existsSync(publicFile)) write(publicFile, pem);
  const stored = bounded(publicFile, 2048);
  if (!stored.equals(Buffer.from(pem))) throw new Error('Recipient public key mismatch');
  const challenge = randomBytes(32);
  const proof = privateDecrypt({ ...options, key: receiver }, publicEncrypt({ ...options, key: pem }, challenge));
  if (!proof.equals(challenge)) throw new Error('Receiver proof failed');
  return digest(stored);
}

function expected(file: string, checksum: string, max: number) {
  const bytes = bounded(file, max);
  if (digest(bytes) !== checksum) throw new Error('Trusted fingerprint mismatch / 与独立核对的摘要不符');
  return bytes;
}

export function pinnedPublicKey(pin: string) {
  directory(inbound);
  const pem = expected(join(inbound, 'receiver.pub'), pin, 2048);
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails?.modulusLength !== 3072 ||
      !pem.equals(Buffer.from(key.export({ format: 'pem', type: 'spki' })))) throw new Error('Invalid recovery recipient');
  return key;
}

export function transferPoint(operation: string, args: string[]) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 Java profile required');
  const plan = getPlan();
  if (!installed(plan) || locked()) throw new Error('Deploy and stop the instance first / 请先部署并停机');
  if (operation === 'receiver-init') {
    if (args.length !== 1 || args[0] !== '--yes') throw new Error('Confirm creation with receiver-init --yes');
    console.log('Receiver public key / 接收端公钥  ' + publicFile + '\nSHA-256  ' + enroll());
    return 0;
  }
  const { values } = parseArgs({ args, strict: true, options: { point: { type: 'string' }, expect: { type: 'string' } } });
  const id = values.point;
  const pin = values.expect;
  if (!id || !pin || !pointPattern.test(id) || !hashPattern.test(pin) || args.length !== 4) {
    throw new Error('Provide --point ID --expect TRUSTED_SHA256 separately');
  }
  directory(inbound);
  const file = id + '.odkx';
  if (operation === 'export-point') {
    const key = pinnedPublicKey(pin);
    const point = openPoint(plan, id);
    const encrypted = sealRecord(point, label(plan.key, id), bytes => publicEncrypt({ ...options, key }, bytes));
    folder(transfer);
    const output = join(folder(join(transfer, 'outbox')), file);
    write(output, encrypted);
    const hash = digest(encrypted);
    expected(output, hash, 81 * 1024 * 1024);
    console.log('Encrypted / 定向加密文件  ' + output + '\nSHA-256  ' + hash);
  } else if (operation === 'import-point') {
    const encrypted = expected(join(inbound, file), pin, 81 * 1024 * 1024);
    directory(transfer);
    const key = loadRecipient();
    const point = validatePoint(openRecord(encrypted, label(plan.key, id),
      bytes => privateDecrypt({ ...options, key }, bytes)) as Point, id);
    forRestore(plan, point.active.release);
    if (existsSync(join(home, 'points', id + '.odk'))) throw new Error('Already available in the local instance');
    const out = join(folder(join(transfer, 'inbox')), id + '.odk');
    write(out, encodePoint(plan, point));
    if (JSON.stringify(openPoint(plan, id)) !== JSON.stringify(point)) throw new Error('Failed to verify local copy');
    console.log('Imported only / 已导入，尚未切换。先执行 restore-check --point ' + id);
  } else throw new Error('Unknown transfer operation');
  return 0;
}
