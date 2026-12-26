import { existsSync } from 'node:fs';
import { digest } from './integrity.ts';
import { hashPattern, pointPattern } from './contracts.ts';
import type { Active } from './contracts.ts';
import { current, forRestore, signedRelease, canApply, intent, previous, active } from './releases.ts';
import type { Release } from './releases.ts';
import { latest, openPoint } from './points.ts';
import type { Plan } from './project.ts';
import { data, installed } from './session.ts';

export const actions = ['deploy', 'start', 'backup', 'restore-check', 'upgrade', 'rollback', 'restore', 'resume'] as const;
export type Action = typeof actions[number];

export interface Request {
  action: Action;
  point?: string;
  expected: string;
  issued: number;
  serve: boolean;
}

export function describe(plan: Plan, action: Action, point?: string) {
  if (!actions.includes(action)) throw new Error('Unknown action');
  const known = installed(plan);
  if (!known && existsSync(data)) throw new Error('Unknown data. Existing files are protected / 保护已有数据');
  if (!known && action !== 'deploy') throw new Error('Deploy first / 请先完成首次部署');
  const state = known ? active() : undefined;
  const running = current(plan, state?.release ?? 'base');
  const pending = known ? intent() : undefined;
  if (pending && ['prepared', 'schema'].includes(pending.stage) && action !== 'resume') {
    throw new Error('Upgrade interrupted / 存在升级意图，请先核对后执行 resume');
  }
  let target: Release = running;
  let evidence = '';
  if (action === 'upgrade' && state) {
    target = signedRelease(plan);
    canApply(target, running, state);
  } else if (action === 'resume' && state) {
    if (!pending || pending.stage === 'completed') throw new Error('No interrupted upgrade / 没有中断的升级');
    target = current(plan, pending.candidate);
    if (state.release !== target.id) {
      if (state.database !== pending.before.database || state.files !== pending.before.files ||
          state.release !== pending.before.release) throw new Error('Instance changed since the interrupted upgrade');
      canApply(target, running, state);
    }
    point = pending.point;
    const proof = openPoint(plan, point);
    if (proof.active.release !== pending.before.release || proof.active.database !== pending.before.database) {
      throw new Error('Pre-upgrade backup identity mismatch');
    }
    evidence = digest(JSON.stringify(pending));
  } else if (action === 'rollback' && state) {
    target = previous(plan, state);
  } else if (action === 'restore-check' || action === 'restore') {
    point ??= latest()?.id;
    if (!point || !pointPattern.test(point)) throw new Error('No verified point / 未找到可用恢复点');
    const proof = openPoint(plan, point);
    evidence = digest(JSON.stringify(proof));
    if (action === 'restore') target = forRestore(plan, proof.active.release);
  } else if (point) throw new Error('Unexpected recovery point');
  const expected = digest(JSON.stringify([plan.key, action, state, target.id, point, evidence]));
  return { action, state, running, target, expected, point };
}

export function issue(plan: Plan, action: Action, point: string | undefined, serve: boolean): Request {
  const details = describe(plan, action, point);
  return { action, point: details.point, expected: details.expected, issued: Date.now(), serve };
}

export function resolveRequest(plan: Plan) {
  const raw = process.env.ODK_REQUEST;
  delete process.env.ODK_REQUEST;
  if (!raw || raw.length > 1024) throw new Error('Launch through the deployment CLI');
  const request: Request = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  if (!Number.isSafeInteger(request.issued) || Date.now() < request.issued || Date.now() - request.issued > 300_000 ||
      typeof request.serve !== 'boolean' || !hashPattern.test(request.expected) ||
      request.point !== undefined && !pointPattern.test(request.point)) throw new Error('Invalid or expired request');
  const details = describe(plan, request.action, request.point);
  if (details.expected !== request.expected) throw new Error('State, media or recovery point changed since approval');
  return { ...details, serve: request.serve };
}

export function activated(state: Active, patch: Partial<Active>): Active {
  return { ...state, ...patch, sequence: state.sequence + 1 };
}
