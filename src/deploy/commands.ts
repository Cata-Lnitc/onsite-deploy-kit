import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { servicePlan } from '../host/service.ts';
import { assess } from '../assess.ts';
import { windows } from '../host/windows.ts';
import { isReady } from './readiness.ts';
import { pendingInitialization } from './database.ts';
import { getPlan, helper, home, root } from './project.ts';
import type { Plan } from './project.ts';
import { actions, describe, issue } from './actions.ts';
import type { Action, Request } from './actions.ts';
import { active as readActive, current, intent } from './releases.ts';
import { latest, pointList } from './points.ts';
import { hashPattern, pointPattern } from './contracts.ts';
import { installed, localEnv, locked, session, stopFile, waitUntil } from './session.ts';
import type { Session } from './session.ts';

export const commands = [...actions, 'plan', 'apply', 'stop', 'status', 'points', 'service-plan'];
const url = (plan: Plan) => 'http://127.0.0.1:' + plan.site.httpPort + '/';

function checkHome() {
  const last = session();
  if (!last && existsSync(home) && readdirSync(home).length > 0) {
    throw new Error('Foreign instance folder / 实例目录归属不明，已停止');
  }
  return last;
}

async function stop(last?: Session) {
  if (!locked()) {
    console.log('STOPPED / 当前没有运行中的实例');
    return 0;
  }
  if (!last) throw new Error('Starting. Try again in a moment / 正在启动，请稍后重试');
  const signal = stopFile(last.token);
  if (!existsSync(signal)) writeFileSync(signal, '', { flag: 'wx' });
  await waitUntil(() => !locked(), 360_000, 'stop', 1000);
  const result = session();
  if (result?.token !== last.token || result.phase !== 'stopped') {
    throw new Error(result?.reason ?? 'Shutdown requires review / 请核对停机结果');
  }
  console.log('STOPPED / 应用与私有 MySQL 已停止，数据已保留');
  return 0;
}

async function checkResources(plan: Plan, owned = false) {
  const { id, version, healthPath, maxHeapMiB = 128, ...minimum } = plan.project;
  const { httpPort, mysqlPort } = plan.site;
  const requirements = {
    ...minimum, targetDrive: root.slice(0, 2).toUpperCase(), freeTcpPorts: [httpPort, mysqlPort]
  };
  const snapshot = await windows.collect({ requirements, output: root });
  if (owned && snapshot.occupiedPorts) {
    snapshot.occupiedPorts = snapshot.occupiedPorts.filter(port => !requirements.freeTcpPorts.includes(port));
  }
  const { findings } = assess(snapshot, requirements);
  console.log(`${id} v${version} | ${url(plan)} | MySQL 127.0.0.1:${mysqlPort} | ${healthPath}`);
  console.log(`Instance / 实例: ${home} | Java heap ≤ ${maxHeapMiB} MiB`);
  console.log('Local only / 仅本机使用。独立数据库，不注册服务，不修改防火墙。');
  const required = ['ROLE', 'BUILD', 'CPU', 'RAM', 'DISK', 'TCP'];
  for (const item of findings) {
    if (item.id === 'TCP' && owned && item.level === 'pass') {
      console.log('[pass] Ports held by this instance / 本实例占用的端口将在维护时释放');
    } else console.log(`[${item.level}] ${item.evidence.zh} / ${item.evidence.en}`);
    if (item.action && (item.level === 'block' || required.includes(item.id))) {
      console.log('  ' + item.action.zh + ' / ' + item.action.en);
    }
  }
  if (findings.some(item => item.level === 'block' || (item.level === 'review' && required.includes(item.id)))) {
    console.error('BLOCKED / 主机、端口或资源检查未通过，未启动实例');
    return false;
  }
  return true;
}

async function launch(plan: Plan, request: Request) {
  const token = randomBytes(16).toString('hex');
  const child = spawn(helper, ['run', token, plan.key], {
    cwd: root, windowsHide: true, detached: true, stdio: 'ignore',
    env: { ...localEnv(), ODK_REQUEST: Buffer.from(JSON.stringify(request)).toString('base64') }
  });
  child.on('error', () => { /* bounded by readiness */ });
  child.unref();
  let shown: string | undefined;
  let result: Session | undefined;
  await waitUntil(() => {
    const state = session();
    if (state?.token === token) {
      if (state.phase !== shown) {
        shown = state.phase;
        console.log('  ' + shown);
      }
      if ((state.phase === 'ready' && locked()) || (state.phase === 'stopped' && !request.serve)) {
        result = state;
        return true;
      }
      if (state.phase === 'failed') throw new Error(state.reason ?? 'Start failed');
    }
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
      throw new Error('Host exited. Check NTFS permissions and status. / 进程已退出，请检查目录权限和状态');
    }
    return false;
  }, 780_000, 'deployment');
  if (!request.serve) await waitUntil(() => !locked(), 30_000, 'lease');
  if (result?.outcome) console.log(result.outcome);
  if (request.serve) console.log('READY / 已就绪  ' + url(plan));
  return result?.outcome?.startsWith('REVERTED') ? 1 : 0;
}

export async function confirm(restoreId?: string) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const prompt = restoreId
      ? 'Type the full point ID / 输入完整恢复点编号以切换至新库 ' + restoreId + ' > '
      : 'Run this local plan? / 确认执行此本机计划？ [y/N] ';
    const answer = (await rl.question(prompt)).trim();
    return restoreId ? answer === restoreId : /^y(es)?$/i.test(answer);
  } finally { rl.close(); }
}

function printState(plan: Plan, last: Session | undefined, busy: boolean, known: boolean, ready: boolean) {
  const state = busy ? last?.phase === 'ready' && !ready ? 'unhealthy' : last?.phase ?? 'starting'
    : last?.phase === 'failed' ? 'failed' : known ? 'stopped' : 'not installed';
  console.log(`${plan.project.id}: ${state}  ${url(plan)}`);
  if (known) {
    const selected = readActive();
    const latestPoint = latest();
    const journal = intent();
    console.log('Version / 版本 ' + current(plan, selected.release).project.version + ' · schema ' + selected.revision +
      ' · ' + selected.database + ' · ' + (plan.site.siteId ?? 'local'));
    if (selected.previous) console.log('Previous / 上一版 ' + current(plan, selected.previous).project.version);
    if (latestPoint) console.log('Verified point / 最近恢复点 ' + latestPoint.id + ' ' + latestPoint.checked);
    if (journal && journal.stage !== 'completed') console.log('Upgrade / 升级 ' + journal.stage + ' · resume');
  }
  if (last?.outcome) console.log(last.outcome);
  if (last?.reason) console.log(last.reason);
  return state === 'ready' ? 0 : 2;
}

export async function deployment(command: string, args: string[]) {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 required for the Java profile');
  const parsed = parseArgs({ args, strict: true, tokens: true, options: {
    yes: { type: 'boolean' }, point: { type: 'string' }, confirm: { type: 'string' },
    for: { type: 'string' }, expect: { type: 'string' }
  } });
  const names = parsed.tokens.filter(t => t.kind === 'option').map(t => t.name);
  const flags = parsed.values;
  const preview = command === 'plan';
  if (new Set(names).size !== names.length || (names.length && ['stop', 'status', 'points', 'service-plan'].includes(command)) ||
      (flags.for && !preview && command !== 'apply') || (preview && (flags.yes || flags.confirm || flags.expect))) {
    throw new Error('Unexpected option / 选项无效');
  }
  const last = checkHome();
  if (command === 'stop') return stop(last);
  const plan = getPlan();
  if (command === 'service-plan') {
    console.log(servicePlan(process.platform, plan.site.siteId ?? plan.project.id, 'java', root, process.execPath));
    return 0;
  }
  const busy = locked();
  const known = installed(plan);
  if (command === 'points') {
    console.log('Local verified recovery files / 本机恢复点');
    for (const id of pointList()) console.log(id);
    return 0;
  }
  const activeProject = known ? current(plan, readActive().release).project : plan.project;
  const ready = busy && known && last?.key === plan.key && last.phase === 'ready'
    && await isReady({ ...plan, project: activeProject }, last.appPid, last.mysqlPid);
  if (command === 'status') return printState(plan, last, busy, known, ready);
  if (busy && !ready) throw new Error('Instance busy / 实例忙，请稍后重试');
  const action = (preview || command === 'apply' ? flags.for ?? 'deploy' : command) as Action;
  if (!actions.includes(action) || (flags.point !== undefined && (!pointPattern.test(flags.point) ||
      !['restore', 'restore-check'].includes(action))) || (flags.confirm !== undefined && action !== 'restore') ||
      (action === 'restore' && flags.yes)) throw new Error('Invalid operation arguments / 操作参数错误');
  if (command === 'apply' && !flags.expect) throw new Error('Apply requires --expect PLAN_DIGEST');
  if (!known && existsSync(home)) pendingInitialization(plan);
  const details = describe(plan, action, flags.point);
  if (flags.expect !== undefined && (!hashPattern.test(flags.expect) || flags.expect !== details.expected)) {
    throw new Error('Approved plan no longer matches / 现场或计划已变化');
  }
  if (ready && (action === 'deploy' || action === 'start')) {
    if (process.env.ODK_SERVICE_START === '1') throw new Error('Instance is already managed');
    console.log('ALREADY READY / 已运行，无变更  ' + url(plan));
    return 0;
  }
  const { target, running } = details;
  console.log('Plan / 计划  ' + action + ' · ' + (known ? running.project.version : 'new') + ' → ' + target.project.version);
  console.log('Approval / 核对码 ' + details.expected);
  if (ready) console.log('Maintenance window / 将暂停本实例，操作完成后重新启动');
  if (action === 'upgrade' || action === 'resume') {
    console.log('Verified snapshot before DDL / 先验证恢复点，再处理迁移');
    if (target.change) console.log('ADD NULLABLE COLUMN ' + target.change.table + '.' + target.change.column + ' ' + target.change.type);
  }
  if (action === 'rollback') console.log('Application only / 回切应用，保留数据库及附件');
  if (action === 'restore') console.log('New database, original retained / 新建恢复库及附件目录，保留原库 ' + details.point);
  if (details.point) console.log('Point / 恢复点 ' + details.point);
  if (!known) console.log('First use / 在 .onsite 内创建私有数据库、账号、附件目录和恢复点');
  if (!await checkResources({ ...plan, project: target.project }, ready)) return 3;
  if (preview) return 0;
  if (action === 'restore') {
    if (flags.confirm !== undefined) {
      if (!flags.point || flags.confirm !== details.point) throw new Error('Recovery point confirmation mismatch');
    } else if (!await confirm(details.point)) return 2;
  } else if (action !== 'start' && !flags.yes && !await confirm()) return 2;
  const serve = ready || !['backup', 'restore-check'].includes(action);
  const request = issue(plan, action, details.point, serve);
  if (request.expected !== details.expected) throw new Error('Plan changed / 计划已过期');
  if (ready) {
    if (!last || session()?.token !== last.token) throw new Error('Session changed / 实例已变化');
    await stop(last);
  }
  if (locked()) throw new Error('Instance busy / 实例忙');
  return launch(plan, request);
}
