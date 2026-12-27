import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, lstatSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { Readable } from 'node:stream';
import type { Writable } from 'node:stream';
import { directory } from '../core/files.ts';
import { databaseName, hashPattern, quoted } from '../deploy/contracts.ts';
import { connectPrivateDatabase, freshPassword, initialize, running, sql, sqlStream } from '../deploy/database.ts';
import { digest, digestFile } from '../deploy/integrity.ts';
import { evidence, scoped, userFor } from '../deploy/mysql-ops.ts';
import type { Access } from '../deploy/mysql-ops.ts';
import { home, payload, root } from '../deploy/project.ts';
import { installed, localEnv, owns, recover } from '../deploy/session.ts';
import { check } from './config.ts';
import type { Suite } from './config.ts';
import type { Release } from './release.ts';

export type Connection = Access & { app: string };
export const javaExe = join(payload,'java','bin','java.exe');
export const sqlInbox = join(root,'suite-inbox');
const schemaId = () => randomBytes(8).toString('hex');
const manager = (access: Access, command: string) => sql(access.db,'root',access.admin,command);

export async function openDatabase(suite: Suite, first: boolean) {
  if (!suite.site.mysqlPort) return;
  if (!installed(suite.plan)) {
    check(first, 'Private database is missing. Restore from verified media');
    await initialize(suite.plan, () => {});
  }
  const credentials = recover();
  const db = await connectPrivateDatabase(suite.plan, credentials.admin);
  return { db, ...credentials };
}

export function jdbc(suite: Suite, c: Access, name: string) {
  const port = suite.site.mysqlPort;
  check(port && running(c.db.server) && owns(c.db.server.pid!,port), 'Database ownership changed');
  return 'jdbc:mysql://127.0.0.1:' + port + '/' + databaseName(name) +
    '?sslMode=REQUIRED&allowLoadLocalInfile=false&allowUrlInLocalInfile=false&allowMultiQueries=false&connectionTimeZone=UTC&connectTimeout=4000';
}

// Flyway sees only a short-lived identity scoped to one private schema.
// DDL is used on initial install or a new copy. An active schema is only ever validated.
export async function flyway(suite: Suite, c: Access, name: string, release: Release, action: 'validate' | 'migrate') {
  const url = jdbc(suite,c,name);
  const identity = "'odk_fly_" + schemaId() + "'@'127.0.0.1'";
  const password = freshPassword();
  const folder = join(payload, 'flyway');
  const grants = action === 'validate' ? 'SELECT' :
    'SELECT, CREATE, ALTER, DROP, INSERT, UPDATE, DELETE, INDEX, REFERENCES';
  await manager(c, `CREATE USER ${identity} IDENTIFIED BY '${password}' REQUIRE SSL;`);
  try {
    await manager(c, `GRANT ${grants} ON ${quoted(name)}.* TO ${identity};`);
    const args = ['-Xms16m','-Xmx128m','-XX:ActiveProcessorCount=1','-Djava.io.tmpdir=' + home,
      '-Duser.home=' + home,'-cp',folder + delimiter + join(folder,'*'),'SchemaTask',action,
      String(release.schema), join(release.path,'migrations'),name];
    await new Promise<void>((resolve, reject) => {
      execFile(javaExe, args, { cwd:home, windowsHide:true, timeout: 15 * 60_000, maxBuffer:1024 * 1024,
        env:{ ...localEnv(), ODK_MIGRATION_URL:url, ODK_MIGRATION_USER:identity.split("'")[1],
          ODK_MIGRATION_PASSWORD:password } }, (error, stdout, stderr) => {
        const errorType = /Flyway error ([A-Za-z0-9_]+)/.exec(stderr)?.[1] ?? 'runner';
        if (error || !stdout.split(/\r?\n/).includes('SCHEMA_VERIFIED ' + release.schema)) {
          reject(new Error('Flyway ' + action + ' failed / 迁移或版本校验失败 (' + errorType + ')'));
        } else resolve();
      });
    });
  } finally { await manager(c, `DROP USER ${identity};`); }
}

export async function exportSql(suite: Suite, c: Access, schema: string, target: Writable) {
  const before = digest(await evidence(c,schema,suite.policy.maxTables));
  await scoped(c,schema,'export',(_,user,pass) => sqlStream(c.db,user,pass,schema,{exportTo:target}));
  check(before === digest(await evidence(c,schema,suite.policy.maxTables)), 'Database changed during capture');
  return before;
}

export async function importSql(suite: Suite, c: Access, schema: string, source: Readable, expected?: string) {
  await scoped(c,schema,'import',(_,user,pass) => sqlStream(c.db,user,pass,schema,{importFrom:source}));
  const proof = digest(await evidence(c,schema,suite.policy.maxTables));
  check(!expected || proof === expected,'Restored schema, row totals or checksums differ');
  return proof;
}

export function inspectSeed(suite: Suite, expected?: string) {
  check(suite.site.mysqlPort && (expected === undefined || hashPattern.test(expected)), 'Provide the reviewed SQL fingerprint');
  directory(sqlInbox);
  const path = join(sqlInbox,'source.sql');
  const info = lstatSync(path);
  check(info.isFile() && info.nlink === 1 && info.size > 0 && info.size <= suite.policy.maxGiB * 2 ** 30, 'SQL input type or size mismatch');
  const hash = digestFile(path);
  check(expected === undefined || hash === expected,'SQL fingerprint mismatch');
  return {path,hash};
}

export function reviewedSeed(suite: Suite, expected: string) {
  const {path} = inspectSeed(suite,expected);
  return Readable.from((async function* () {
    let size = 0;
    const hash = createHash('sha256');
    for await (const bytes of createReadStream(path)) {
      size += bytes.length;
      check(size <= suite.policy.maxGiB * 2 ** 30,'SQL size changed');
      hash.update(bytes);
      yield bytes;
    }
    check(hash.digest('hex') === expected,'SQL changed while importing');
  })());
}

// Trial names never come from a manifest. Persistent candidates remain separate for recovery.
export async function newSchema(c: Connection, trial: boolean, populate: (name: string) => Promise<void>) {
  const name = (trial ? 'odk_trial_' : 'odk_restore_') + schemaId();
  await manager(c,'CREATE DATABASE ' + quoted(name) + ' CHARACTER SET utf8mb4;');
  try {
    await populate(name);
    if (!trial) {
      const user = "'" + userFor(name) + "'@'127.0.0.1'";
      check(hashPattern.test(c.app), 'Invalid app identity');
      await manager(c, `CREATE USER ${user} IDENTIFIED BY '${c.app}' REQUIRE SSL;
        GRANT SELECT, INSERT, UPDATE, DELETE ON ${quoted(name)}.* TO ${user};`);
    }
    return name;
  } finally {
    if (trial && /^odk_trial_[a-f0-9]{16}$/.test(name)) await manager(c,'DROP DATABASE ' + quoted(name) + ';');
  }
}
