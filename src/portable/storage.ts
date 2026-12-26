import { randomBytes } from 'node:crypto';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { backupWindow } from '../core/schedule.ts';
import { writeJson } from '../core/files.ts';
import { digestFile } from '../deploy/integrity.ts';
import { readJson } from '../deploy/project.ts';
import { backups, fileId, guard, meta, readInstance, slots } from './profile.ts';
import type { NodeProfile } from './profile.ts';

export function newId() { return randomBytes(16).toString('hex'); }

export function ordinary(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected private database file');
}

export function open(file: string, readOnly = false) {
  if (existsSync(file)) ordinary(file);
  const db = new DatabaseSync(file, { readOnly, allowExtension: false, enableForeignKeyConstraints: true });
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000;');
  return db;
}

// A separate rollback-journal SQLite file owns the lease. An OS crash releases its lock.
export function exclusive() {
  const lease = open(guard);
  try {
    lease.exec('PRAGMA busy_timeout=0; PRAGMA journal_mode=DELETE; CREATE TABLE IF NOT EXISTS owner(id INTEGER PRIMARY KEY); BEGIN EXCLUSIVE;');
    return lease;
  } catch {
    lease.close();
    throw new Error('Instance busy / 已有实例操作在执行');
  }
}

export function held() {
  if (!existsSync(guard)) return false;
  ordinary(guard);
  const probe = new DatabaseSync(guard, { readOnly: true, allowExtension: false });
  try {
    probe.prepare('SELECT COUNT(*) FROM sqlite_schema').get();
    return false;
  } catch (e) {
    if ((e as { errcode?: number }).errcode === 5) return true;
    throw e;
  } finally { probe.close(); }
}

function inspect(file: string) {
  ordinary(file);
  const db = open(file, true);
  try {
    if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
        db.prepare('PRAGMA foreign_key_check').get()) throw new Error('SQLite integrity check failed');
  } finally { db.close(); }
  return digestFile(file);
}

interface Receipt {
  key: string;
  id: string;
  hash: string;
  at: string;
}

export function latestNodePoint() {
  const file = join(backups, 'latest.json');
  if (!existsSync(file)) return;
  const item = readJson(file) as Receipt;
  fileId(item.id);
  if (!Number.isFinite(Date.parse(item.at))) throw new Error('Invalid Node backup time');
  return item;
}

export function nodeDue(profile: NodeProfile) {
  const last = latestNodePoint();
  if (!last || last.key !== profile.key || !existsSync(join(backups, last.id + '.sqlite'))) return true;
  const file = join(backups, last.id + '.sqlite');
  ordinary(file);
  return digestFile(file) !== last.hash || backupWindow(profile.site.backupMinutes, last.at).due;
}

export function verifyNodePoint(profile: NodeProfile, id: string) {
  const receipt = readJson(join(backups, fileId(id) + '.json')) as Receipt;
  const file = join(backups, id + '.sqlite');
  if (receipt.id !== id || receipt.key !== profile.key || inspect(file) !== receipt.hash) {
    throw new Error('Recovery point mismatch / 数据库备份不匹配');
  }
  return file;
}

export async function backupNode(profile: NodeProfile, db: DatabaseSync) {
  const id = newId();
  const file = join(backups, id + '.sqlite');
  if (existsSync(file)) throw new Error('Point exists');
  await backup(db, file);
  const receipt: Receipt = { id, key: profile.key, hash: inspect(file), at: new Date().toISOString() };
  writeJson(join(backups, id + '.json'), receipt);
  verifyNodePoint(profile, id);
  writeJson(join(backups, 'latest.json'), receipt);
  return id;
}

export function initializeNode(profile: NodeProfile, install: (db: DatabaseSync) => void) {
  if (readInstance(profile)) return;
  if (readdirSync(slots).length) throw new Error('Unknown database files preserved. Review before installing');
  const slot = newId();
  const file = join(slots, slot + '.sqlite');
  const db = open(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    install(db);
    db.exec('COMMIT');
  } finally { db.close(); }
  inspect(file);
  writeJson(meta, { key: profile.key, slot });
}

export async function restoreNode(profile: NodeProfile, id: string, check: (db: DatabaseSync) => void) {
  const active = readInstance(profile);
  if (!active) throw new Error('Deploy first');
  const candidate = verifyNodePoint(profile, id);
  const live = open(active.file, true);
  try { await backupNode(profile, live); } finally { live.close(); }
  const slot = newId();
  const file = join(slots, slot + '.sqlite');
  if (existsSync(file)) throw new Error('Slot exists');
  const from = open(candidate, true);
  try { await backup(from, file); } finally { from.close(); }
  inspect(file);
  const probe = open(file, true);
  try { check(probe); } finally { probe.close(); }
  writeJson(meta, { key: profile.key, slot, previous: active.id });
}
