import { pipeline } from 'node:stream/promises';
import type { Readable, Writable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { application, assertLocalDirectory, home, payload, readJson } from './project.ts';
import type { Plan } from './project.ts';
import { databaseName, initial } from './contracts.ts';
import { data, localEnv, owns, protect, recover, waitUntil, writeJson } from './session.ts';

const mysql = join(payload, 'mysql');
const logPath = join(home, 'mysql.log');
export const freshPassword = () => randomBytes(32).toString('hex');

export interface Database {
  server: ChildProcess;
  channel: string;
}

export function running(child: ChildProcess) {
  return !!child.pid && child.exitCode === null && child.signalCode === null && !child.killed;
}

function startServer(directory: string, mode: 'init' | 'seed' | 'run', port: number, tuning?: Plan['databaseTuning']): Database {
  const channel = 'ODK_' + randomBytes(16).toString('hex');
  const args = [
    // Avoid the Windows monitor re-parsing a Unicode command line and changing the server PID.
    '--no-defaults', '--no-monitor', '--persisted-globals-load=OFF', '--console',
    '--basedir=' + mysql, '--datadir=' + join(directory, 'mysql'), '--tmpdir=' + home,
    '--lc-messages-dir=' + join(mysql, 'share'), '--secure-file-priv=NULL',
    '--mysqlx=OFF', '--skip-log-bin', '--skip-name-resolve', '--local-infile=OFF',
    '--event-scheduler=OFF', '--performance-schema=OFF', '--max-connections=' + (tuning?.connections ?? 12),
    '--innodb-buffer-pool-size=' + (tuning?.bufferMiB ?? 32) + 'M', '--innodb-redo-log-capacity=32M',
    '--innodb-log-buffer-size=4M', '--table-open-cache=128', '--key-buffer-size=2M',
    '--innodb-read-io-threads=2', '--innodb-write-io-threads=2'
  ];
  if (mode === 'init') {
    args.push('--initialize-insecure', '--skip-networking');
  } else {
    args.push('--shared-memory', '--shared-memory-base-name=' + channel);
    if (mode === 'seed') args.push('--skip-networking');
    else args.push('--bind-address=127.0.0.1', '--port=' + port);
  }
  const log = openSync(logPath, 'a');
  try {
    const server = spawn(join(mysql, 'bin', 'mysqld.exe'), args, {
      cwd: directory, env: localEnv(), windowsHide: true, stdio: ['ignore', log, log]
    });
    server.on('error', () => { /* start failures are handled by the readiness check */ });
    return { server, channel };
  } finally { closeSync(log); }
}

// Administration is always via this process's random shared-memory channel.
// Never use a system client, the default host, a saved login path or the TCP port.
function client(db: Database, user: string, password: string | null, schema: string | undefined, dump: boolean) {
  if (!/^(?:root|odk_setup|odk_tmp_[a-f0-9]{16})$/.test(user)) throw new Error('Invalid MySQL session identity');
  if (schema) databaseName(schema);
  if (dump && (!schema || !user.startsWith('odk_tmp_'))) throw new Error('Expected a scoped dump session');
  if (!running(db.server)) throw new Error('Private MySQL exited / 私有 MySQL 已退出，请检查 mysql.log');
  // mysql.exe treats an absolute Unicode --defaults-file inconsistently on Windows.
  // The working directory is the ACL-restricted instance root, never the launcher's cwd.
  const filename = 'client-' + db.channel + '-' + randomBytes(6).toString('hex') + '.cnf';
  const settings = join(home, filename);
  const args = [
    password ? '--defaults-file=' + filename : '--no-defaults',
    '--no-login-paths', '--protocol=MEMORY', '--shared-memory-base-name=' + db.channel,
    '--user=' + user, '--default-character-set=utf8mb4'
  ];
  if (!password) args.push('--skip-password');
  if (dump) {
    args.push('--single-transaction', '--no-tablespaces', '--set-gtid-purged=OFF',
      '--skip-dump-date', '--skip-comments', '--skip-lock-tables', '--skip-add-locks',
      '--skip-add-drop-table', '--skip-triggers', '--skip-column-statistics', '--hex-blob',
      '--order-by-primary', schema!);
  } else {
    args.push('--connect-timeout=3', '--binary-mode', '--skip-system-command',
      '--local-infile=0', '--batch', '--silent', '--skip-column-names');
    if (schema) args.push('--database=' + schema);
  }
  if (password) writeFileSync(settings, '[client]\npassword=' + password + '\n', { flag: 'wx' });
  return { args, settings, file: join(mysql, 'bin', dump ? 'mysqldump.exe' : 'mysql.exe') };
}

// Large backups travel between the restricted client and a bounded encrypted chunk stream.
// Keep credentials off argv, ordinary logs and inherited process environments.
export async function sqlStream(db: Database, user: string, password: string, schema: string,
                                stream: { exportTo: Writable } | { importFrom: Readable }) {
  const dumping = 'exportTo' in stream;
  if (!/^odk_tmp_[a-f0-9]{16}$/.test(user)) throw new Error('Expected a scoped stream identity');
  const { args, file, settings } = client(db, user, password, schema, dumping);
  try {
    const child = spawn(file, args, { cwd: home, env: localEnv(), windowsHide: true, timeout: 3600000,
      stdio: ['pipe', 'pipe', 'ignore'] });
    const exit = new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (dumping) child.stdin.end();
    else child.stdout.resume();
    try {
      const transfer = 'exportTo' in stream ? pipeline(child.stdout, stream.exportTo) :
        pipeline(stream.importFrom, child.stdin);
      const [result] = await Promise.all([exit, transfer]);
      if (result !== 0) throw new Error('Isolated MySQL stream failed: ' + result);
    } catch (error) {
      if (running(child)) child.kill();
      await exit.catch(() => null);
      throw error;
    }
  } finally { unlinkSync(settings); }
}

export async function sql(db: Database, user: string, password: string | null, statement: string, schema?: string, dump = false) {
  const { args, settings, file } = client(db, user, password, schema, dump);
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = execFile(file, args, {
        cwd: home, env: localEnv(), windowsHide: true, timeout: dump || statement.length > 65536 ? 120_000 : 45_000, maxBuffer: dump ? 32 * 1024 * 1024 : 16 * 1024 * 1024
      }, (error, _stdout, stderr) => {
        if (!error) return resolve(_stdout.replaceAll('\r\n', '\n'));
        const id = /(?:ERROR |error: |Error: )(\d+)/.exec(stderr)?.[1] ??
          (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 'size limit' : dump ? 'export' : 'client');
        reject(new Error('Isolated MySQL command failed / 私有库操作失败: ' + id));
      });
      child.stdin?.on('error', () => { /* completion is reported by execFile */ });
      child.stdin?.end(statement + '\n', 'utf8');
    });
  } finally {
    if (password) unlinkSync(settings);
  }
}

async function awaitClient(db: Database, password: string | null) {
  const deadline = Date.now() + 70_000;
  while (true) {
    try {
      await sql(db, 'root', password, 'SELECT 1;');
      return;
    } catch (e) {
      if (!running(db.server) || Date.now() > deadline || (e instanceof Error && /: (1045|client)$/.test(e.message))) throw e;
      await delay(700);
    }
  }
}

export async function shutdown(db: Database, password: string | null) {
  if (!running(db.server)) return;
  await sql(db, 'root', password, 'SHUTDOWN;');
  await waitUntil(() => !running(db.server), 45_000, 'MySQL shutdown');
  if (db.server.exitCode !== 0) throw new Error('MySQL shutdown failed');
}

const stage = join(home, 'bootstrap');
const pending = join(stage, 'pending.json');

export function pendingInitialization(plan: Plan) {
  if (!existsSync(stage)) return false;
  assertLocalDirectory(stage);
  assertLocalDirectory(join(stage, 'mysql'));
  const marker = existsSync(pending) ? readJson(pending) : null;
  if (marker?.key !== plan.key || typeof marker.secured !== 'boolean' || existsSync(join(stage, 'installed.json'))) {
    throw new Error('Partial installation preserved / 检测到未完成的初始化，已保留现场，请先核查');
  }
  return true;
}

export async function initialize(plan: Plan, onSchema: () => void) {
  if (!pendingInitialization(plan)) {
    mkdirSync(stage);
    const initial = startServer(stage, 'init', plan.site.mysqlPort);
    await waitUntil(() => !running(initial.server), 120_000, 'MySQL initialization');
    if (initial.server.exitCode !== 0) throw new Error('MySQL initialization failed / 初始化失败，请检查 mysql.log');
    writeFileSync(join(stage, 'access.dpapi'), protect({ admin: freshPassword(), app: freshPassword() }), { flag: 'wx' });
    writeJson(pending, { key: plan.key, secured: false });
  }
  onSchema();
  const { admin, app } = recover(stage);
  const setup = freshPassword();
  const db = startServer(stage, 'seed', plan.site.mysqlPort);
  let adminPassword: string | null = readJson(pending).secured ? admin : null;
  try {
    await awaitClient(db, adminPassword);
    if (adminPassword === null) {
      await sql(db, 'root', null, `ALTER USER 'root'@'localhost' IDENTIFIED BY '${admin}';`);
      adminPassword = admin;
      writeJson(pending, { key: plan.key, secured: true });
      await sql(db, 'root', admin, 'SELECT 1;');
    }
    // A retry is safe only until the first DDL or application account change.
    unlinkSync(pending);
    await sql(db, 'root', admin, `
      CREATE DATABASE onsite_app CHARACTER SET utf8mb4;
      CREATE DATABASE odk_control CHARACTER SET ascii;
      CREATE TABLE odk_control.migrations(
        db_name VARCHAR(64) NOT NULL,
        revision INT UNSIGNED NOT NULL,
        checksum CHAR(64) NOT NULL,
        phase ENUM('intent','applied') NOT NULL,
        PRIMARY KEY(db_name, revision)
      ) ENGINE=InnoDB;
      CREATE USER 'odk_setup'@'localhost' IDENTIFIED BY '${setup}';
      GRANT CREATE, ALTER, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE ON onsite_app.* TO 'odk_setup'@'localhost';
      CREATE USER 'odk_app'@'127.0.0.1' IDENTIFIED BY '${app}' REQUIRE SSL;
      GRANT SELECT, INSERT, UPDATE, DELETE ON onsite_app.* TO 'odk_app'@'127.0.0.1';`);
    if (!plan.databaseTuning) {
      const schema = readFileSync(join(application, 'schema.sql'), 'utf8');
      await sql(db, 'odk_setup', setup, schema, 'onsite_app');
    }
    await sql(db, 'root', admin, "DROP USER 'odk_setup'@'localhost';");
  } finally {
    await shutdown(db, adminPassword);
  }
  writeJson(join(stage, 'active.json'), initial());
  writeJson(join(stage, 'installed.json'), { key: plan.key, project: plan.project.id, version: plan.project.version });
  renameSync(stage, data);
}

export async function connectPrivateDatabase(plan: Plan, password: string): Promise<Database> {
  const db = startServer(data, 'run', plan.site.mysqlPort, plan.databaseTuning);
  try {
    await awaitClient(db, password);
    if (!db.server.pid || !owns(db.server.pid, plan.site.mysqlPort)) {
      throw new Error('MySQL port ownership mismatch / 私有数据库端口归属不符');
    }
    return db;
  } catch (e) {
    if (running(db.server)) await shutdown(db, password);
    throw e;
  }
}
