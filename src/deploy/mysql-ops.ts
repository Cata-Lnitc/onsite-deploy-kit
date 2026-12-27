import { randomBytes } from 'node:crypto';
import { freshPassword, sql } from './database.ts';
import type { Database } from './database.ts';
import { changeHash, databaseName, hashPattern, identifier, migration, quoted } from './contracts.ts';
import type { Migration } from './contracts.ts';

export interface Access {
  db: Database;
  admin: string;
}

export interface Revision {
  revision: number;
  checksum: string;
  phase: 'applied' | 'intent';
}

export interface Dump {
  content: string;
  evidence: string;
  history: Revision[];
}

const nonce = () => randomBytes(8).toString('hex');
const admin = (db: Access, text: string) => sql(db.db, 'root', db.admin, text);

// No restore stream or project SQL is ever interpreted under the admin identity.
export async function scoped<T>(access: Access, name: string, mode: 'export' | 'import' | 'extend',
                         body: (run: (text: string) => Promise<string>, user: string, password: string) => Promise<T>) {
  const schema = databaseName(name);
  const user = 'odk_tmp_' + nonce();
  const secret = freshPassword();
  const grant = mode === 'export' ? 'SELECT, SHOW VIEW' :
    mode === 'import' ? 'CREATE, ALTER, INDEX, REFERENCES, SELECT, INSERT' : 'ALTER, CREATE, INSERT, SELECT';
  await admin(access, `CREATE USER '${user}'@'localhost' IDENTIFIED BY '${secret}';`);
  try {
    await admin(access, `GRANT ${grant} ON ${quoted(schema)}.* TO '${user}'@'localhost';`);
    return await body(text => sql(access.db, user, secret, text, schema, mode === 'export'), user, secret);
  } finally {
    await admin(access, `DROP USER '${user}'@'localhost';`);
  }
}

function parseRow(text: string, index: number): Revision {
  const parts = text.split('\t');
  const revision = Number(parts[0]);
  const checksum = parts[1] ?? '';
  const phase = parts[2];
  if (revision !== index + 2 || !hashPattern.test(checksum) || (phase !== 'intent' && phase !== 'applied')) {
    throw new Error('Unrecognized database history / 迁移记录不连续');
  }
  return { revision, checksum, phase };
}

export async function history(access: Access, name: string) {
  const text = (await admin(access, `SELECT revision,checksum,phase FROM odk_control.migrations
    WHERE db_name='${databaseName(name)}' ORDER BY revision;`)).trim();
  return text ? text.split('\n').map(parseRow) : [];
}

export async function checkRevision(access: Access, name: string, revision: number) {
  const rows = await history(access, name);
  if (rows.length + 1 !== revision || rows.some(r => r.phase !== 'applied')) {
    throw new Error('Migration history needs reconciliation / 迁移未完成，请核对日志后运行 resume');
  }
  return rows;
}

export async function evidence(access: Access, name: string, tableLimit = 256) {
  const schema = databaseName(name);
  const scope = `table_schema='${schema}'`;
  const unusual = await admin(access, `SELECT
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE ${scope} AND (TABLE_TYPE<>'BASE TABLE' OR ENGINE<>'InnoDB')) +
    (SELECT COUNT(*) FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA='${schema}') +
    (SELECT COUNT(*) FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA='${schema}') +
    (SELECT COUNT(*) FROM information_schema.EVENTS WHERE EVENT_SCHEMA='${schema}') +
    (SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE ${scope} AND REFERENCED_TABLE_SCHEMA<>'${schema}');`);
  if (unusual.trim() !== '0') throw new Error('Backup profile requires standalone InnoDB tables without executable objects');
  const names = (await admin(access, `SELECT TABLE_NAME FROM information_schema.TABLES
    WHERE ${scope} ORDER BY BINARY TABLE_NAME;`)).trim();
  const tables = names.split('\n').map(identifier);
  if (tables.length > tableLimit) throw new Error('Too many tables for this backup policy');
  const qualified = tables.map(table => quoted(schema) + '.' + quoted(table));
  const counts = await admin(access, qualified.map(t => 'SELECT COUNT(*) FROM ' + t + ';').join('\n'));
  // Reading each table first initializes lazy InnoDB sequence metadata after server startup.
  const rows = (await admin(access, `SET SESSION information_schema_stats_expiry=0;
    SELECT TABLE_NAME,IFNULL(AUTO_INCREMENT,0) FROM information_schema.TABLES
    WHERE ${scope} ORDER BY BINARY TABLE_NAME;`)).trim();
  const values = await admin(access, 'CHECKSUM TABLE ' + qualified.join(',') + ' EXTENDED;');
  const checks = values.trim().split('\n').map(row => row.split('\t')[1]);
  if (checks.length !== tables.length || checks.some(v => !v || !/^\d+$/.test(v))) throw new Error('Table checksums unavailable');
  const columns = await admin(access, `SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE,COALESCE(COLUMN_DEFAULT,'<null>'),EXTRA
    FROM information_schema.COLUMNS WHERE ${scope} ORDER BY BINARY TABLE_NAME,ORDINAL_POSITION;`);
  return JSON.stringify([rows, counts, checks, columns]);
}

export async function exportSchema(access: Access, name: string, revision: number): Promise<Dump> {
  const revisions = await checkRevision(access, name, revision);
  const before = await evidence(access, name);
  const content = await scoped(access, name, 'export', run => run(''));
  if (!content.includes('CREATE TABLE ') || Buffer.byteLength(content) > 32 * 1024 * 1024) throw new Error('Invalid dump or over 32 MiB');
  const after = await evidence(access, name);
  if (before !== after) {
    const oldValues = JSON.parse(before);
    const newValues = JSON.parse(after);
    const labels = ['table sequence', 'row count', 'table checksum', 'columns'];
    const different = labels.filter((_, i) => JSON.stringify(oldValues[i]) !== JSON.stringify(newValues[i]));
    throw new Error('Inconsistent export, retry when idle / 备份快照不一致 ' + different.join(', '));
  }
  return { content, evidence: before, history: revisions };
}

async function importSchema(access: Access, schema: string, dump: Dump) {
  await scoped(access, schema, 'import', run => run(dump.content));
  if (await evidence(access, schema) !== dump.evidence) throw new Error('Restored table definitions, counts or checksums differ');
}

function definition(step: Migration) {
  const value = migration(step);
  return `ALTER TABLE ${quoted(value.table)} ADD COLUMN ${quoted(value.column)} ${value.type} NULL DEFAULT NULL;`;
}

async function columnState(access: Access, name: string, step: Migration) {
  const { table, column, type } = migration(step);
  const value = (await admin(access, `SELECT LOWER(COLUMN_TYPE), IS_NULLABLE, COLUMN_DEFAULT IS NULL, LENGTH(EXTRA)
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='${databaseName(name)}' AND TABLE_NAME='${table}' AND COLUMN_NAME='${column}';`)).trim();
  if (!value) return 'absent';
  if (value !== type.toLowerCase() + '\tYES\t1\t0') throw new Error('Column definition conflicts with the signed migration');
  return 'present';
}

// The disposable name is generated here, never read from a user file. No existing DB is reused.
export async function rehearse(access: Access, dump: Dump, change?: Migration) {
  const schema = 'odk_trial_' + nonce();
  await admin(access, 'CREATE DATABASE ' + quoted(schema) + ' CHARACTER SET utf8mb4;');
  try {
    await importSchema(access, schema, dump);
    if (change) {
      if (await columnState(access, schema, change) !== 'absent') throw new Error('Column already exists before migration');
      await scoped(access, schema, 'extend', run => run(definition(change)));
      if (await columnState(access, schema, change) !== 'present') throw new Error('Migration rehearsal failed');
    }
  } finally {
    if (!/^odk_trial_[a-f0-9]{16}$/.test(schema)) throw new Error('Unsafe trial identity');
    await admin(access, 'DROP DATABASE ' + quoted(schema) + ';');
  }
}

export function userFor(name: string) {
  const schema = databaseName(name);
  if (schema === 'onsite_app') return 'odk_app';
  if (!schema.startsWith('odk_restore_')) throw new Error('Only a restored database can become active');
  return 'odk_user_' + schema.slice(-16);
}

export async function restoreNew(access: Access, dump: Dump, applicationPassword: string) {
  const schema = 'odk_restore_' + nonce();
  const user = userFor(schema);
  await admin(access, 'CREATE DATABASE ' + quoted(schema) + ' CHARACTER SET utf8mb4;');
  await importSchema(access, schema, dump);
  for (const [index, row] of dump.history.entries()) {
    const valid = parseRow([row.revision, row.checksum, row.phase].join('\t'), index);
    if (valid.phase !== 'applied') throw new Error('Unresolved restore history');
    await admin(access, `INSERT INTO odk_control.migrations VALUES ('${schema}',${valid.revision},'${valid.checksum}','applied');`);
  }
  if (!hashPattern.test(applicationPassword)) throw new Error('Invalid application credentials');
  await admin(access, `CREATE USER '${user}'@'127.0.0.1' IDENTIFIED BY '${applicationPassword}' REQUIRE SSL;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ${quoted(schema)}.* TO '${user}'@'127.0.0.1';`);
  return schema;
}

export async function extendSchema(access: Access, name: string, step: Migration) {
  const schema = databaseName(name);
  const { revision } = migration(step);
  const checksum = changeHash(step);
  const rows = await history(access, schema);
  const existing = rows[revision - 2];
  if (rows.length + 1 > revision || rows.length + 2 < revision || rows.slice(0, revision - 2).some(row => row.phase !== 'applied') ||
      (existing && existing.checksum !== checksum)) throw new Error('Unexpected migration history or checksum');
  const state = await columnState(access, schema, step);
  if (existing?.phase === 'applied') {
    if (state !== 'present') throw new Error('Recorded migration missing in schema');
    return;
  }
  if (!existing) {
    if (state !== 'absent') throw new Error('Untracked schema change. Manual review required');
    await admin(access, `INSERT INTO odk_control.migrations VALUES ('${schema}',${revision},'${checksum}','intent');`);
  }
  // Reconcile MySQL DDL with the durable intent before deciding to retry.
  if (state === 'absent') await scoped(access, schema, 'extend', run => run(definition(step)));
  if (await columnState(access, schema, step) !== 'present') throw new Error('Column verification failed');
  await admin(access, `UPDATE odk_control.migrations SET phase='applied'
    WHERE db_name='${schema}' AND revision=${revision} AND checksum='${checksum}';`);
  await checkRevision(access, schema, revision);
}
