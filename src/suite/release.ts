import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { directory, duplicateTree, files, treeHashList } from '../core/files.ts';
import { authenticate, bounded } from '../core/signature.ts';
import { databaseName, hashPattern, newer, pointPattern } from '../deploy/contracts.ts';
import { digest, digestFile } from '../deploy/integrity.ts';
import { home, payload, root, readJson, record } from '../deploy/project.ts';
import { boundedInt, check, slotsRoot, suiteActive } from './config.ts';
import type { Policy, Suite } from './config.ts';

export interface ReleaseSpec {
  id: string;
  version: string;
  from: string | null;
  schema: number;
  readsThrough: number;
}
export interface Release extends ReleaseSpec { hash: string; path: string }
export interface Active {
  key: string;
  release: string;
  previous: string | null;
  schemaRelease: string;
  database: string | null;
  slot: string;
  sequence: number;
}
export const incoming = join(root, 'updates', 'suite');
export const base = join(payload, 'base');
export const installedReleases = join(home, 'editions');
export function activeOf(raw: unknown, suite: Suite): Active {
  const item = record(raw, ['key','release','previous','schemaRelease','database','slot','sequence']);
  check(item.key === suite.key, 'Runtime or station changed / 请还原匹配的站点配置和程序');
  check(typeof item.slot === 'string' && pointPattern.test(item.slot), 'Unexpected data slot');
  for (const hash of [item.release, item.schemaRelease, ...(item.previous === null ? [] : [item.previous])]) {
    check(typeof hash === 'string' && hashPattern.test(hash), 'Unexpected bundle reference');
  }
  if (suite.site.mysqlPort) check(!databaseName(item.database).startsWith('odk_trial_'), 'Cannot use a trial database');
  else check(item.database === null, 'Unexpected database');
  boundedInt(item.sequence, 1, Number.MAX_SAFE_INTEGER - 1, 'activation sequence');
  return item as unknown as Active;
}
export function active(suite: Suite) {
  return existsSync(suiteActive) ? activeOf(readJson(suiteActive), suite) : undefined;
}
export function slotOf(slot: string) {
  check(pointPattern.test(slot), 'Invalid data slot');
  directory(slotsRoot);
  const path = join(slotsRoot, slot);
  directory(path);
  return path;
}

export function verifyInput(policy: Policy, path: string): ReleaseSpec {
  const names = files(path);
  const version = record(readJson(join(path, 'release.json')), ['id','version','from','schema','readsThrough']);
  check(version.id === policy.id && typeof version.version === 'string' && newer(version.version, '0.0.0'),
    'Invalid application identity or version');
  check(version.from === null || (typeof version.from === 'string' && newer(version.version, version.from)),
    'Only forward application updates are allowed');
  const java = policy.components.includes('java');
  const python = policy.components.includes('python');
  const schema = boundedInt(version.schema, java ? 1 : 0, java ? 10000 : 0, 'schema');
  boundedInt(version.readsThrough, schema, java ? 10000 : 0, 'read compatibility');
  for (const name of names) {
    check(name === 'release.json' || java && /^(java\/(app\.jar|jdbc\.jar|application\.properties)|java\/lib\/[A-Za-z0-9_.-]+\.jar|java\/web\/.+|migrations\/V[1-9]\d*__[A-Za-z0-9_]+\.sql)$/.test(name) ||
      python && name.startsWith('python/'), 'Unexpected project path');
    check(!/(^|\/)(\.|__pycache__|node_modules)|\.(env|log|cnf|key|pem|pfx|db|odk|dpapi|sqlite\d?|pyc|bak|map|ini|psd1)$/i.test(name),
      'Remove local files or credentials before packaging');
  }
  if (java) {
    check(names.includes('java/app.jar') && names.includes('java/web/index.html'), 'Missing Java application');
    const numbers = names.filter(n => n.startsWith('migrations/')).map(n => Number(n.split('__')[0]!.slice(12))).sort((a,b) => a-b);
    check(numbers.length === schema && numbers.every((n,i) => n === i+1), 'Require one contiguous Flyway SQL chain from V1');
  }
  if (python) check(names.includes('python/app.py'), 'Missing Python entry');
  return version as unknown as ReleaseSpec;
}

export function readRelease(suite: Suite, folder: string): Release {
  const listing = files(folder);
  check(listing.every(n => n === 'manifest.json' || n === 'manifest.sig' || n.startsWith('application/')), 'Unexpected release file');
  const bytes = bounded(join(folder, 'manifest.json'), 4096);
  authenticate(bounded(join(payload,'release.pub'),1024), bytes, bounded(join(folder,'manifest.sig'),64));
  const m = record(JSON.parse(bytes.toString('utf8')), ['format','policy','tree']);
  const path = join(folder, 'application');
  check(m.format === 3 && m.policy === digest(JSON.stringify(suite.policy)) && m.tree === digest(treeHashList(path)),
    'Signed update or policy mismatch / 更新内容或策略已改变');
  return { ...verifyInput(suite.policy, path), hash: digest(bytes), path };
}
export function edition(suite: Suite, id?: string, allowIncoming = false): Release {
  const first = readRelease(suite, base);
  check(first.from === null, 'Base release must be self-contained');
  if (id === undefined || id === first.hash) return first;
  check(hashPattern.test(id), 'Invalid edition reference');
  const target = join(installedReleases, id);
  const selected = !existsSync(target) && allowIncoming ? incoming : target;
  const result = readRelease(suite, selected);
  check(result.hash === id, 'Matching signed edition required for recovery');
  return result;
}
export function installEdition(suite: Suite, id: string) {
  const found = edition(suite, id, true);
  if (found.path !== join(incoming, 'application')) return found;
  if (!existsSync(installedReleases)) mkdirSync(installedReleases);
  directory(installedReleases);
  duplicateTree(incoming, join(installedReleases, id));
  return edition(suite, id);
}
export function verifyLineage(schema: Release, next: Release) {
  check(next.schema >= schema.schema, 'Schema downgrade refused');
  if (schema.schema) {
    for (const file of files(join(schema.path, 'migrations'))) {
      check(digestFile(join(next.path,'migrations',file)) === digestFile(join(schema.path,'migrations',file)),
        'Historic migrations changed / 已应用的迁移不可改写');
    }
  }
}
export function canRead(app: Release, schema: Release) {
  check(app.schema <= schema.schema && app.readsThrough >= schema.schema, 'Application cannot read this schema');
}
export function upgradeTarget(suite: Suite, current: Active) {
  const app = edition(suite, current.release);
  const schema = edition(suite, current.schemaRelease);
  const next = readRelease(suite, incoming);
  check(next.from === app.version, 'Update source version mismatch');
  verifyLineage(schema, next);
  canRead(app, next);
  return next;
}
