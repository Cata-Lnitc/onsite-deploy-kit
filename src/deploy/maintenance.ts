import { activated } from './actions.ts';
import type { resolveRequest } from './actions.ts';
import type { Active } from './contracts.ts';
import { checkRevision, extendSchema, rehearse, restoreNew } from './mysql-ops.ts';
import type { Access } from './mysql-ops.ts';
import { checkpoint, openPoint, restoreAssets, due } from './points.ts';
import type { Plan } from './project.ts';
import { active, current, intent, prepareRelease, saveIntent } from './releases.ts';
import type { Intent } from './releases.ts';
import type { Phase } from './session.ts';

export interface Transition {
  state: Active;
  fallback?: Active;
  journal?: Intent;
  outcome: string;
}

export async function prepare(plan: Plan, access: Access, request: ReturnType<typeof resolveRequest>,
                              password: string, mark: (phase: Phase) => void): Promise<Transition> {
  const state = active();
  const { action, target } = request;
  if (action !== 'resume') await checkRevision(access, state.database, state.revision);
  if (action === 'backup' || action === 'deploy' || action === 'start') {
    if (action === 'backup' || due(plan)) {
      mark('backup');
      const reason = action === 'backup' ? 'manual' : request.state ? 'scheduled' : 'initial';
      const { meta } = await checkpoint(plan, access, state, reason);
      return { state, outcome: 'Verified backup / 备份恢复验证通过 ' + meta.id };
    }
    return { state, outcome: 'Data reused / 已复用数据' };
  }
  if (action === 'restore-check' || action === 'restore') {
    mark('checking');
    const point = openPoint(plan, request.point!);
    await rehearse(access, point.dump);
    if (action === 'restore-check') return { state, outcome: 'Restore verified / 隔离恢复通过 ' + point.id };
    mark('backup');
    if (target.id !== 'base') prepareRelease(plan, target.id);
    await checkpoint(plan, access, state, 'restore');
    mark('switching');
    const database = await restoreNew(access, point.dump, password);
    const files = restoreAssets(point);
    await checkRevision(access, database, point.active.revision);
    return {
      state: activated(state, { release: target.id, previous: null, database, files, revision: point.active.revision }),
      fallback: state, outcome: 'New database activated, original retained / 已切换至恢复库，原库已保留'
    };
  }
  if (action === 'rollback') {
    mark('backup');
    await checkpoint(plan, access, state, 'rollback');
    return {
      state: activated(state, { release: target.id, previous: null }), fallback: state,
      outcome: 'Previous application, current data / 已回切应用，保留当前数据'
    };
  }
  if (action !== 'upgrade' && action !== 'resume') throw new Error('Unexpected maintenance request');

  const candidate = prepareRelease(plan, target.id);
  let change: Intent;
  if (action === 'upgrade') {
    mark('backup');
    const { meta, point } = await checkpoint(plan, access, state, 'upgrade');
    mark('checking');
    if (candidate.change && state.revision < candidate.change.revision) await rehearse(access, point.dump, candidate.change);
    change = { before: state, candidate: candidate.id, point: meta.id, stage: 'prepared' };
    saveIntent(change);
  } else {
    change = intent()!;
    if (change.candidate !== candidate.id) throw new Error('Interrupted update changed');
    mark('checking');
    const proof = openPoint(plan, change.point);
    await rehearse(access, proof.dump, candidate.change && proof.active.revision < candidate.change.revision ? candidate.change : undefined);
  }
  mark('migrating');
  if (candidate.change) await extendSchema(access, state.database, candidate.change);
  const revision = candidate.change?.revision ?? candidate.revision;
  await checkRevision(access, state.database, revision);
  const journal: Intent = { ...change, stage: 'schema' };
  saveIntent(journal);
  const next = state.release === candidate.id ? state : activated(state, { release: candidate.id, previous: state.release, revision });
  return {
    state: next, fallback: activated(change.before, { revision }), journal,
    outcome: 'Application verified / 已验证应用 v' + current(plan, candidate.id).project.version + ' · schema ' + revision
  };
}
