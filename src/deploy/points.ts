import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { openRecord, sealRecord } from '../core/envelope.ts';
import { directory, files, safeRelative } from '../core/files.ts';
import { backupWindow } from '../core/schedule.ts';
import { bounded } from '../core/signature.ts';
import { pointPattern, validateActive } from './contracts.ts';
import type { Active } from './contracts.ts';
import { digest } from './integrity.ts';
import { exportSchema, rehearse } from './mysql-ops.ts';
import type { Access, Dump } from './mysql-ops.ts';
import { home, readJson, root } from './project.ts';
import type { Plan } from './project.ts';
import { protect, unwrap, writeJson } from './session.ts';

const folder = join(home, 'points');
const latestFile = join(folder, 'verified.json');
const shared = join(home, 'shared');

type Reason = 'initial' | 'manual' | 'scheduled' | 'upgrade' | 'rollback' | 'restore';
interface Asset { path: string; bytes: string; sha256: string }
export interface Point {
  id: string;
  created: string;
  reason: Reason;
  active: Active;
  dump: Dump;
  assets: Asset[];
}
export interface PointInfo { id: string; created: string; reason: Reason; checksum: string; checked: string }

function checkId(id: string) {
  if (!pointPattern.test(id)) throw new Error('A 32-character recovery point ID is required');
  return id;
}

function privateFolder(path: string) {
  if (!existsSync(path)) mkdirSync(path, { mode: 0o700 });
  directory(path);
}

export function assetRoot(active: Active) {
  privateFolder(shared);
  const path = join(shared, validateActive(active).files);
  privateFolder(path);
  return path;
}

function capture(active: Active): Asset[] {
  const path = assetRoot(active);
  return files(path, 16 * 1024 * 1024, 512).map(file => {
    const bytes = readFileSync(join(path, file));
    return { path: file, bytes: bytes.toString('base64'), sha256: digest(bytes) };
  });
}

function verifyAssets(assets: Asset[]) {
  const seen = new Set<string>();
  let size = 0;
  if (!Array.isArray(assets) || assets.length > 512) throw new Error('Asset count exceeds limits');
  for (const asset of assets) {
    const name = safeRelative(asset.path).toLowerCase();
    const raw = Buffer.from(asset.bytes, 'base64');
    size += raw.length;
    if (size > 16 * 1024 * 1024 || seen.has(name) || digest(raw) !== asset.sha256) throw new Error('Invalid asset snapshot');
    seen.add(name);
  }
}

export function restoreAssets(point: Point) {
  verifyAssets(point.assets);
  privateFolder(shared);
  const name = 'files_' + randomBytes(8).toString('hex');
  const target = join(shared, name);
  mkdirSync(target);
  for (const asset of point.assets) {
    const output = join(target, safeRelative(asset.path));
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, Buffer.from(asset.bytes, 'base64'), { flag: 'wx', flush: true });
    if (digest(readFileSync(output)) !== asset.sha256) throw new Error('Asset verification failed');
  }
  return name;
}

export function latest(): PointInfo | undefined {
  if (!existsSync(folder)) return;
  directory(folder);
  if (!existsSync(latestFile)) return;
  const meta = readJson(latestFile);
  checkId(meta.id);
  if (!Number.isFinite(Date.parse(meta.created)) || !/^[0-9a-f]{64}$/.test(meta.checksum)) throw new Error('Invalid backup metadata');
  if (!existsSync(join(folder, meta.id + '.odk'))) return;
  return meta;
}

export function pointList() {
  if (!existsSync(folder)) return [];
  directory(folder);
  return readdirSync(folder).filter(name => /^[0-9a-f]{32}\.odk$/.test(name)).map(name => name.slice(0, -4));
}

export function pointIntact(point: PointInfo) {
  try { return digest(bounded(join(folder, checkId(point.id) + '.odk'), 81 * 1024 * 1024)) === point.checksum; }
  catch { return false; }
}

export function due(plan: Plan, now = Date.now()) {
  const last = latest();
  return !last || !pointIntact(last) || backupWindow(plan.site.backupMinutes ?? 1440, last.created, now).due;
}

function decode(plan: Plan, bytes: Buffer, id: string) {
  const decoded = openRecord(bytes, plan.key + ':' + checkId(id), blob => {
    const protectedValue = JSON.parse(unwrap(blob.toString('base64')).toString('utf8'));
    return Buffer.from(protectedValue.key, 'hex');
  }) as Point;
  return validatePoint(decoded, id);
}

export function validatePoint(decoded: Point, id: string) {
  if (decoded.id !== checkId(id) || !Number.isFinite(Date.parse(decoded.created)) || !decoded.dump?.content ||
      decoded.dump.history.length !== decoded.active.revision - 1) throw new Error('Invalid backup metadata');
  validateActive(decoded.active);
  verifyAssets(decoded.assets);
  return decoded;
}

export function openPoint(plan: Plan, id: string) {
  const filename = checkId(id) + '.odk';
  const inbox = join(home, 'transfer', 'inbox');
  const source = existsSync(join(folder, filename)) ? folder :
    existsSync(join(inbox, filename)) ? inbox : join(root, 'recovery');
  directory(source);
  return decode(plan, bounded(join(source, filename), 81 * 1024 * 1024), id);
}

export function encodePoint(plan: Plan, point: Point) {
  validatePoint(point, point.id);
  return sealRecord(point, plan.key + ':' + point.id, bytes => Buffer.from(protect({ key: bytes.toString('hex') }), 'base64'));
}

export async function checkpoint(plan: Plan, access: Access, active: Active, reason: Reason) {
  privateFolder(folder);
  const id = randomBytes(16).toString('hex');
  const previous = latest();
  const assets = capture(active);
  const dump = await exportSchema(access, active.database, active.revision);
  if (JSON.stringify(assets) !== JSON.stringify(capture(active))) throw new Error('Attachments changed during backup');
  const point: Point = { id, created: new Date().toISOString(), reason, active, dump, assets };
  const sealed = encodePoint(plan, point);
  const final = join(folder, id + '.odk');
  const temp = final + '.tmp';
  writeFileSync(temp, sealed, { flag: 'wx', flush: true });
  try {
    const stored = bounded(temp, 81 * 1024 * 1024);
    const restored = decode(plan, stored, id);
    await rehearse(access, restored.dump);
    renameSync(temp, final);
    const meta: PointInfo = { id, created: point.created, reason, checksum: digest(stored), checked: new Date().toISOString() };
    writeJson(latestFile, meta);
    // Only retire a consecutive automatic point that still matches its original receipt.
    // Explicit and pre-change recovery points always require an operator's retention decision.
    if (reason === 'scheduled' && previous?.reason === 'scheduled') {
      const old = join(folder, checkId(previous.id) + '.odk');
      const prior = bounded(old, 81 * 1024 * 1024);
      if (digest(prior) === previous.checksum && decode(plan, prior, previous.id).reason === 'scheduled') unlinkSync(old);
    }
    return { meta, point: restored };
  } finally { if (existsSync(temp)) unlinkSync(temp); }
}
