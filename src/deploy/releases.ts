import { existsSync, lstatSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { directory, duplicateTree, files, treeHashList } from '../core/files.ts';
import { authenticate, bounded } from '../core/signature.ts';
import { hashPattern, migration, newer, validateActive } from './contracts.ts';
import type { Active, Migration } from './contracts.ts';
import { digest } from './integrity.ts';
import { application, home, parseProject, payload, readJson, record, root } from './project.ts';
import type { Plan, Project } from './project.ts';
import { data, writeJson } from './session.ts';

export const incoming = join(root, 'updates', 'next');
export const releases = join(home, 'releases');
export const activeFile = join(data, 'active.json');
const journal = join(home, 'upgrade.json');

export interface Release {
  id: string;
  path: string;
  project: Project;
  from: string;
  revision: number;
  change: Migration | null;
}

export function active(): Active {
  directory(data);
  return validateActive(readJson(activeFile));
}

export function current(plan: Plan, id: string): Release {
  if (id === 'base') return { id, path: application, project: plan.project, from: '', revision: 1, change: null };
  if (!hashPattern.test(id)) throw new Error('Invalid release ID');
  const release = signedRelease(plan, join(releases, id));
  if (release.id !== id) throw new Error('Release digest changed');
  return release;
}

export function forRestore(plan: Plan, id: string): Release {
  if (id === 'base' || (hashPattern.test(id) && existsSync(join(releases, id)))) return current(plan, id);
  const media = signedRelease(plan);
  if (media.id !== id) throw new Error('Provide the original signed application for this recovery point');
  return media;
}

export function signedRelease(plan: Plan, folder = incoming): Release {
  directory(folder);
  const bytes = bounded(join(folder, 'manifest.json'), 32768);
  authenticate(bounded(join(payload, 'release.pub'), 1024), bytes, bounded(join(folder, 'manifest.sig'), 64));
  const manifest = record(JSON.parse(bytes.toString('utf8')),
    ['format', 'from', 'fromRevision', 'previousCompatible', 'change', 'tree', 'target']);
  const path = join(folder, 'app');
  const entries = files(folder);
  if (entries.some(name => !['manifest.json', 'manifest.sig'].includes(name) && !name.startsWith('app/')) ||
      !entries.includes('app/app.jar') || !entries.includes('app/web/index.html') ||
      digest(treeHashList(path)) !== manifest.tree) throw new Error('Signed application content mismatch / 更新包已改变');
  const project = parseProject(readJson(join(path, 'project.json')));
  const fromRevision = manifest.fromRevision;
  const change = manifest.change === null ? null : migration(manifest.change);
  if (manifest.format !== 1 || manifest.target !== project.version || project.id !== plan.project.id ||
      typeof manifest.from !== 'string' || !newer(project.version, manifest.from) ||
      manifest.previousCompatible !== true || typeof fromRevision !== 'number' ||
      !Number.isInteger(fromRevision) || fromRevision < 1 || fromRevision > 10000 ||
      (change && change.revision !== fromRevision + 1)) {
    throw new Error('Unsupported upgrade path or missing previous-version compatibility declaration');
  }
  return { id: digest(bytes), path, project, from: manifest.from, revision: fromRevision, change };
}

export function prepareRelease(plan: Plan, id: string) {
  if (!hashPattern.test(id)) throw new Error('Invalid update reference');
  if (!existsSync(releases)) mkdirSync(releases);
  directory(releases);
  const destination = join(releases, id);
  if (!existsSync(destination)) {
    if (signedRelease(plan).id !== id) throw new Error('Update changed after approval');
    const staged = destination + '.partial';
    if (!existsSync(staged)) duplicateTree(incoming, staged);
    if (signedRelease(plan, staged).id !== id) throw new Error('Staged update differs from approved manifest');
    renameSync(staged, destination);
  }
  return current(plan, id);
}

export function canApply(candidate: Release, running: Release, state: Active) {
  const atTarget = !!candidate.change && state.revision === candidate.change.revision;
  if (candidate.from !== running.project.version || candidate.project.id !== running.project.id ||
      (candidate.revision !== state.revision && !atTarget)) {
    throw new Error('Release version or schema does not match / 当前版本或结构不在允许升级范围');
  }
}

export interface Intent {
  before: Active;
  candidate: string;
  point: string;
  stage: 'prepared' | 'schema' | 'failed' | 'completed';
}
export function intent(): Intent | undefined {
  if (!existsSync(journal)) return;
  const item = readJson(journal);
  if (!hashPattern.test(item.candidate) || !/^[a-f0-9]{32}$/.test(item.point) ||
      !['prepared', 'schema', 'failed', 'completed'].includes(item.stage)) throw new Error('Review interrupted upgrade');
  validateActive(item.before);
  return item;
}
export function saveIntent(item: Intent) {
  writeJson(journal, item);
}
export function previous(plan: Plan, state: Active) {
  if (!state.previous) throw new Error('No verified previous release / 尚无上一版本');
  const target = current(plan, state.previous);
  const running = current(plan, state.release);
  if (running.from !== target.project.version || state.revision !== (running.change?.revision ?? running.revision) ||
      !lstatSync(join(target.path, 'app.jar')).isFile()) throw new Error('Previous version does not accept this schema');
  return target;
}
