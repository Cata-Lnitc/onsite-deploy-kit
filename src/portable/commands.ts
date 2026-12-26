import { spawn } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { assess } from '../assess.ts';
import { directory } from '../core/files.ts';
import { confirm } from '../deploy/commands.ts';
import { root } from '../deploy/project.ts';
import { waitUntil } from '../deploy/session.ts';
import { servicePlan } from '../host/service.ts';
import { unixAdapter } from '../host/unix.ts';
import { windows } from '../host/windows.ts';
import { baseline } from '../options.ts';
import { backups, base, ensurePrivate, fileId, meta, profile, readInstance, recent, sessionPath } from './profile.ts';
import type { NodeProfile } from './profile.ts';
import { moduleFor, serve } from './server.ts';
import { backupNode, exclusive, held, latestNodePoint, newId, open, restoreNode, verifyNodePoint } from './storage.ts';

const commands = ['plan', 'deploy', 'start', 'stop', 'status', 'serve', 'points', 'backup', 'restore-check', 'restore', 'service-plan'];

function url(plan: NodeProfile) { return 'http://127.0.0.1:' + plan.site.port + '/'; }

function running() {
  const state = recent();
  if (!state || state.phase !== 'ready' || !held()) return false;
  try { process.kill(state.pid, 0); return true; } catch { return false; }
}

async function resources(plan: NodeProfile) {
  const ports = [plan.site.port];
  const cpu = 1;
  const memory = 0.5;
  const disk = 1;
  if (process.platform === 'win32') {
    const requirements = {
      ...baseline, minLogicalCpu: cpu, minAvailableGiB: memory, minFreeGiB: disk,
      targetDrive: root.slice(0, 2).toUpperCase(), freeTcpPorts: ports
    };
    const snapshot = await windows.collect({ requirements, output: root });
    const { findings } = assess(snapshot, requirements);
    const problems = findings.filter(item => item.level === 'block' ||
      (item.level === 'review' && ['ROLE', 'BUILD', 'CPU', 'RAM', 'DISK', 'TCP'].includes(item.id)));
    for (const item of problems) console.error(item.evidence.zh + ' / ' + item.evidence.en);
    const target = snapshot.volumes.find(volume => volume.drive === requirements.targetDrive);
    if (target?.format !== 'NTFS') throw new Error('Local NTFS volume required');
    return !problems.length;
  }
  if (process.platform !== 'linux' && process.platform !== 'darwin') throw new Error('Unsupported host');
  const host = await unixAdapter(process.platform).collect({ output: root, ports });
  return host.cpus >= cpu && host.available >= memory * 2 ** 30 && host.free >= disk * 2 ** 30 &&
    host.listening?.length === 0;
}

async function start(plan: NodeProfile, command: string) {
  const token = newId();
  const system = process.env.SystemRoot;
  const env: NodeJS.ProcessEnv = {
    TMP: base, TEMP: base, TMPDIR: base, NODE_DISABLE_COMPILE_CACHE: '1',
    PATH: '/usr/bin:/bin', LANG: 'C.UTF-8'
  };
  if (process.platform === 'win32' && system) {
    Object.assign(env, { SystemRoot: system, WINDIR: system, PATH: join(system, 'System32'), SystemDrive: system.slice(0, 2) });
  }
  const child = spawn(process.execPath, ['--no-addons', join(root, 'src', 'portable', 'worker.ts'), command, plan.key, token], {
    cwd: root, env, windowsHide: true, detached: true, stdio: 'ignore'
  });
  child.on('error', () => { /* startup is bounded below */ });
  child.unref();
  await waitUntil(() => {
    const last = recent();
    if (last?.token === token && last.phase === 'ready' && running()) return true;
    if (!child.pid || child.exitCode !== null || child.signalCode !== null || last?.token === token && last.phase === 'failed') {
      throw new Error('Startup failed. Check the app contract, data permissions and free port / 启动失败，请核对入口、权限和端口');
    }
    return false;
  }, 90000, 'Node application', 250);
  console.log('READY / 已就绪  ' + url(plan));
  return 0;
}

async function stop() {
  if (!existsSync(base)) { console.log('STOPPED'); return 0; }
  ensurePrivate();
  if (!held()) { console.log('STOPPED'); return 0; }
  const state = recent();
  if (!state || !['starting', 'ready'].includes(state.phase)) throw new Error('Maintenance in progress / 维护中');
  const signal = join(base, 'stop-' + fileId(state.token));
  if (!existsSync(signal)) writeFileSync(signal, '', { flag: 'wx', mode: 0o600 });
  await waitUntil(() => !held(), 90000, 'Node shutdown', 300);
  const final = recent();
  if (final?.token !== state.token || final.phase !== 'stopped') throw new Error('Review Node shutdown state');
  console.log('STOPPED / 已停止，保留数据库');
  return 0;
}

export async function nodeCommand(args: string[]) {
  const command = args[0];
  if (!command || !commands.includes(command)) throw new Error('Use node-app ' + commands.join(' | '));
  const { values, tokens } = parseArgs({ args: args.slice(1), strict: true, tokens: true, options: {
    yes: { type: 'boolean' }, point: { type: 'string' }, confirm: { type: 'string' }
  } });
  const names = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (new Set(names).size !== names.length ||
      (values.yes && !['deploy', 'backup'].includes(command)) ||
      (values.point !== undefined && !['restore-check', 'restore'].includes(command)) ||
      (values.confirm !== undefined && command !== 'restore')) throw new Error('Unexpected Node option');
  if (command === 'stop') return stop();
  const plan = profile();
  if (command === 'service-plan') {
    console.log(servicePlan(process.platform, plan.site.siteId, 'node', root, process.execPath));
    return 0;
  }
  if (existsSync(base)) {
    directory(base);
    if (!existsSync(meta) && !existsSync(sessionPath) && readdirSync(base).length) {
      throw new Error('Unknown instance folder. Existing files preserved / 已保护来源不明的目录');
    }
    ensurePrivate();
  }
  const known = readInstance(plan);
  const busy = existsSync(base) && held();
  const ready = busy && running();
  console.log(`${plan.id} v${plan.version} · ${plan.site.siteId} · SQLite · ${url(plan)}`);
  if (command === 'status') {
    const last = recent();
    const point = known && latestNodePoint();
    console.log(ready ? 'READY' : busy ? 'BUSY' : last?.phase === 'failed' ? 'FAILED' : known ? 'STOPPED' : 'NOT INSTALLED');
    if (known) console.log('Slot / 数据库 ' + known.id);
    if (point) console.log('Verified point / 最近恢复点 ' + point.id + ' ' + point.at);
    if (last?.warning) console.warn(last.warning);
    return ready ? 0 : 2;
  }
  if (command === 'points') {
    if (!known) throw new Error('Deploy first');
    for (const name of readdirSync(backups).sort()) {
      if (/^[0-9a-f]{32}\.json$/.test(name)) console.log(name.slice(0, -5));
    }
    return 0;
  }
  if (!known && !['deploy', 'plan'].includes(command)) throw new Error('Deploy first / 请先部署');
  if (ready && ['start', 'deploy', 'plan'].includes(command)) {
    if (process.env.ODK_SERVICE_START === '1') throw new Error('Instance is already managed');
    console.log('ALREADY READY / 已运行，无变更');
    return 0;
  }
  if (busy) throw new Error('Stop this instance before manual maintenance / 手动维护前先停止此实例');
  if (['plan', 'deploy', 'start', 'serve'].includes(command)) {
    console.log('Loopback only / 仅监听本机 · ' + plan.site.backupMinutes + ' min · ' + base);
    console.log('Local project fingerprint / 项目与站点摘要 ' + plan.key);
    if (!await resources(plan)) {
      console.error('BLOCKED / 核对端口、主机角色或资源下限');
      return 3;
    }
    if (command === 'plan') { console.log('PASS'); return 0; }
    if (command === 'serve') { await serve(false, plan.key); return 0; }
    if (command === 'deploy' && !values.yes && !await confirm()) return 2;
    return start(plan, command);
  }
  const instance = readInstance(plan)!;
  const id = values.point !== undefined ? fileId(values.point) : latestNodePoint()?.id;
  if (command === 'backup' && !values.yes && !await confirm()) return 2;
  if (command === 'restore') {
    if (!id) throw new Error('Missing point ID');
    if (values.confirm !== undefined) {
      if (!values.point || values.confirm !== id) throw new Error('Recovery point confirmation mismatch');
    } else if (!await confirm(id)) return 2;
  }
  const lease = exclusive();
  try {
    if (readInstance(plan)?.id !== instance.id || profile().key !== plan.key) throw new Error('Plan changed');
    if (command === 'backup') {
      const db = open(instance.file, true);
      try { console.log('Backed up / 备份已验证 ' + await backupNode(plan, db)); }
      finally { db.close(); }
    } else {
      if (!id) throw new Error('Missing point ID');
      const app = await moduleFor(plan);
      const db = open(verifyNodePoint(plan, id), true);
      try { app.check(db); } finally { db.close(); }
      if (command === 'restore') {
        await restoreNode(plan, id, app.check);
        console.log('Restored to a new slot / 新库已就绪，原库已保留。执行 node-app start');
      } else console.log('Restore verified / 恢复验证通过 ' + id);
    }
    return 0;
  } finally { lease.close(); }
}
