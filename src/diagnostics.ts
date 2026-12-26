import metadata from '../package.json' with { type: 'json' };
import { backupWindow } from './core/schedule.ts';
import { digestFile } from './deploy/integrity.ts';
import { getPlan } from './deploy/project.ts';
import { active, current } from './deploy/releases.ts';
import { latest, pointIntact } from './deploy/points.ts';
import { installed, locked, session } from './deploy/session.ts';
import { isReady } from './deploy/readiness.ts';
import { backups, ensurePrivate, profile, readInstance, recent } from './portable/profile.ts';
import { join } from 'node:path';

interface Status {
  appVersion: string;
  revision?: number;
  running: boolean;
  warning: boolean;
  intact: boolean;
  checked?: string;
  minutes: number;
}

// Never stringify a config, inventory, application record, exception or log here.
export function summary(kind: 'java' | 'node', status: Status, now = Date.now()) {
  const schedule = backupWindow(status.minutes, status.intact ? status.checked : undefined, now);
  return {
    tool: metadata.version, platform: process.platform, architecture: process.arch, runtime: process.versions.node,
    profile: kind === 'node' ? 'node-sqlite' : 'java-mysql',
    version: /^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(status.appVersion) ? status.appVersion : 'unknown',
    revision: Number.isSafeInteger(status.revision) ? status.revision : undefined,
    running: status.running === true, warning: status.warning === true,
    backup: { intact: status.intact === true, intervalMinutes: status.minutes, ...schedule }
  };
}

export async function diagnostics(kind: 'java' | 'node') {
  let status: Status;
  if (kind === 'java') {
    if (process.platform !== 'win32') throw new Error('Windows required');
    const plan = getPlan();
    if (!installed(plan)) throw new Error('Deploy first');
    const state = active();
    const project = current(plan, state.release).project;
    const last = session();
    const point = latest();
    status = {
      appVersion: project.version, revision: state.revision,
      running: locked() && last?.phase === 'ready' && await isReady({ ...plan, project }, last.appPid, last.mysqlPid),
      warning: !!last?.reason || last?.outcome?.startsWith('REVERTED') === true,
      intact: !!point && pointIntact(point), checked: point?.created, minutes: plan.site.backupMinutes ?? 1440
    };
  } else {
    const plan = profile();
    ensurePrivate();
    if (!readInstance(plan)) throw new Error('Deploy first');
    const { held, latestNodePoint, ordinary } = await import('./portable/storage.ts');
    const last = recent();
    const point = latestNodePoint();
    let intact = false;
    if (point && point.key === plan.key) {
      const path = join(backups, point.id + '.sqlite');
      try { ordinary(path); intact = digestFile(path) === point.hash; } catch { /* report a missing copy */ }
    }
    status = {
      appVersion: plan.version, running: held() && last?.phase === 'ready', warning: !!last?.warning || last?.phase === 'failed',
      intact, checked: point?.at, minutes: plan.site.backupMinutes
    };
  }
  const report = summary(kind, status);
  console.log(JSON.stringify(report, null, 2));
  return report.warning || report.backup.due ? 2 : 0;
}
