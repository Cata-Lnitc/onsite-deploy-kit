import { spawn } from 'node:child_process';
import { existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import metadata from '../../package.json' with {type:'json'};
import { backupWindow } from '../core/schedule.ts';
import { directory } from '../core/files.ts';
import { helper, home, readJson, root } from '../deploy/project.ts';
import { localEnv, locked, stopFile, waitUntil } from '../deploy/session.ts';
import { servicePlan } from '../host/service.ts';
import { runAgent } from './agent.ts';
import { seedInfo } from './change.ts';
import { randomId } from './chunks.ts';
import { check, loadSuite, portsOf, suiteJournal } from './config.ts';
import type { Suite } from './config.ts';
import { operationOf, owned, post, reply, state } from './control.ts';
import type { Answer, Operation } from './control.ts';
import { networkPlan } from './gateway.ts';
import { preflight } from './preflight.ts';
import { active, edition, upgradeTarget } from './release.ts';
import { listPoints } from './vault.ts';

export function statusOf(suite: Suite) {
  const s = state();
  const held = locked();
  const a = active(suite);
  const ready = held && s?.phase === 'ready' && Date.now()-Date.parse(s.changed)<60000 &&
    owned(suite,s).length === portsOf(suite.site).length;
  return {
    project:suite.policy.id,site:suite.site.siteId,
    phase:ready ? 'ready' : held ? (s?.phase === 'ready' ? 'checking' : s?.phase ?? 'starting') :
      existsSync(suiteJournal) ? 'interrupted' : s?.phase === 'failed' ? 'failed' : a ? 'stopped' : 'new',
    version:edition(suite,a?.release).version,
    generation:a?.sequence ?? 0,schema:edition(suite,a?.schemaRelease).schema,
    rollback:!!a?.previous,updated:s?.changed ?? null,checkpoints:s?.lastBackup ?? null,
    ports:portsOf(suite.site),restarts:s?.restarts ?? 0,
    note:s?.result ?? '',components:suite.policy.components,ready
  };
}
async function stop() {
  if (!locked()) { console.log('Stopped / 已停止'); return 0; }
  const s = state();
  check(s,'Instance is starting. Retry shortly');
  const file = stopFile(s.token);
  if (!existsSync(file)) writeFileSync(file,'',{flag:'wx'});
  await waitUntil(()=>!locked(),345000,'shutdown',500);
  const final = state();
  check(final?.token === s.token && final.phase === 'stopped',final?.result ?? 'Verify shutdown');
  console.log('Stopped / 所有托管组件已停止');
  return 0;
}
export async function dispatch(suite: Suite,op: Operation) {
  const running = locked();
  const s = state();
  if (running) {
    check(s?.key === suite.key && s.phase === 'ready','Instance is busy / 实例正在维护或启动');
    check(!['start','deploy','resume'].includes(op.action),'Already running / 实例已在运行');
    post(s.token,op);
  } else {
    if (existsSync(home) && !s) check(readdirSync(home).length === 0,'Foreign instance data. Review before installation');
    check(!s || s.key === suite.key,'Restore matching site configuration first');
    const token = randomId();
    const child = spawn(helper,['suite',token,suite.key],{cwd:root,windowsHide:true,detached:true,stdio:'ignore',
      env:{...localEnv(),ODK_REQUEST:Buffer.from(JSON.stringify(op)).toString('base64'),
        ...(suite.policy.tlsCa ? {ODK_TLS_PASSPHRASE:process.env.ODK_TLS_PASSPHRASE} : {})}});
    child.on('error',()=>{});
    child.unref();
    const deadline = Date.now()+150000;
    while (state()?.token !== token && !existsSync(reply(op))) {
      check(child.pid && child.exitCode === null && Date.now()<deadline,'Supervisor unavailable. Check NTFS, media and the instance lease');
      await delay(300);
    }
  }
  const answer = reply(op);
  const end = Date.now()+4*3600000;
  while (!existsSync(answer)) {
    if (!locked()) {
      if (existsSync(answer)) break;
      throw new Error(state()?.result ?? 'Supervisor exited. Review before restarting');
    }
    check(Date.now()<end,'Operation still pending. Check status before retry');
    await delay(500);
  }
  const result: Answer = readJson(answer);
  unlinkSync(answer);
  if (!running && (!result.ok || !['start','resume','deploy'].includes(op.action))) {
    await waitUntil(()=>!locked(),65000,'maintenance exit');
  }
  return result;
}
async function prompt(question: string) {
  check(process.stdin.isTTY,'Pass explicit operation flags from a terminal');
  const reader = createInterface({input:process.stdin,output:process.stdout});
  try { return (await reader.question(question)).trim(); }
  finally { reader.close(); }
}
export async function suiteCommand(args: string[]) {
  const [action,...rest] = args;
  if (existsSync(home)) directory(home);
  if (action === 'stop' && !rest.length) return stop();
  const suite = loadSuite();
  const current = active(suite);
  if (action === 'diagnostics' && !rest.length) {
    const summary = statusOf(suite);
    const points = listPoints(suite);
    console.log(JSON.stringify({tool:metadata.version,profile:'suite',phase:summary.phase,version:summary.version,
      components:summary.components,ready:summary.ready,restarts:summary.restarts,
      schema:summary.schema,generation:summary.generation,checkpoints:points.length,
      intervalMinutes:suite.site.backupMinutes,
      schedule:backupWindow(suite.site.backupMinutes,summary.checkpoints ?? undefined),
      ocr:suite.policy.ocr,print:suite.policy.print,tls:!!suite.policy.tlsCa},null,2));
    return 0;
  }
  if (action === 'network-plan') return networkPlan(suite,rest);
  if (action === 'agent') { console.log(JSON.stringify(await runAgent(suite,rest))); return 0; }
  if (action === 'status' && !rest.length) {
    const result = statusOf(suite);
    console.log(JSON.stringify(result));
    return result.ready || ['new','stopped'].includes(result.phase) ? 0 : 2;
  }
  if (action === 'service-plan' && !rest.length) {
    console.log(servicePlan('win32',suite.site.siteId,'suite',root,process.execPath));
    return 0;
  }
  if (action === 'points' && !rest.length) { console.log(JSON.stringify(listPoints(suite),null,2)); return 0; }
  if (action === 'seed-info' && !rest.length) { console.log(JSON.stringify(seedInfo(suite))); return 0; }
  const {values} = parseArgs({args:rest,strict:true,options:{
    point:{type:'string'},expect:{type:'string'},yes:{type:'boolean'}
  }});
  if (action === 'plan') {
    check(!rest.length,'Unexpected plan arguments');
    const {findings,blockers} = await preflight(suite);
    console.log(suite.policy.id + ' · ' + edition(suite,current?.release).version + ' · ' + suite.policy.components.join(' + '));
    for (const f of findings) console.log('[' + f.level + '] ' + f.evidence.zh + ' / ' + f.evidence.en);
    if (blockers.length) console.error('Blocked / 未通过 ' + blockers.join(', '));
    return blockers.length ? 3 : 0;
  }
  if (!values.point && ['restore','restore-check'].includes(action ?? '') && process.stdin.isTTY) {
    console.table(listPoints(suite));
    values.point = await prompt('Recovery point ID / 恢复点编号 > ');
  }
  const op = operationOf({id:randomId(),action,point:values.point ?? null,expect:values.expect ?? null});
  if (op.action === 'upgrade') { check(current,'Deploy first'); upgradeTarget(suite,current); }
  if (['upgrade','restore','rollback','seed','resume','receiver-init','import-point'].includes(op.action) && !values.yes) {
    check(await prompt('Confirm ' + op.action + ' / 确认请输入 ' + suite.site.siteId + ' > ') === suite.site.siteId,'Cancelled');
  }
  if (['deploy','start','resume','upgrade','rollback','restore','seed'].includes(op.action) || !locked()) {
    const {blockers} = await preflight(suite);
    check(!blockers.length,'Blocked / 主机检查未通过 ' + blockers.join(', '));
  }
  const result = await dispatch(suite,op);
  console.log(result.result);
  if (result.point) console.log('Point ' + result.point);
  if (result.sha256) console.log('SHA-256 ' + result.sha256);
  return result.ok ? 0 : 1;
}
