// InstanceHost holds a local NTFS lease and a kill-on-close Job Object for this tree only.
import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { writeJson } from '../core/files.ts';
import { backupWindow } from '../core/schedule.ts';
import { pointPattern } from '../deploy/contracts.ts';
import { running, shutdown } from '../deploy/database.ts';
import { home, readJson } from '../deploy/project.ts';
import { locked, stopFile } from '../deploy/session.ts';
import { enroll } from '../deploy/transfer.ts';
import { commit, first, precheck, prepare, reconcile, validateState } from './change.ts';
import { boot, drain, health } from './components.ts';
import type { Child } from './components.ts';
import { check, loadSuite, suiteJournal, suiteSession } from './config.ts';
import type { Suite } from './config.ts';
import { mailbox, message, operationOf, reply } from './control.ts';
import type { Answer, Operation, Status } from './control.ts';
import { openDatabase } from './mysql.ts';
import type { Connection } from './mysql.ts';
import { broker } from './printing.ts';
import { active } from './release.ts';
import type { Active } from './release.ts';
import { checkDependencies } from './runtime.ts';
import { exportPackage, importPackage } from './transfer.ts';
import { capture, checkPoint } from './vault.ts';

const schedule = join(home,'suite-schedule.json');
const success = (result: string,point?: string,sha256?: string): Answer => ({ok:true,result,point,sha256});
const failure = (error: unknown): Answer => ({ok:false,result:message(error)});

async function supervise(suite: Suite,token: string,request: Operation) {
  let c: Connection | undefined, printer: Awaited<ReturnType<typeof broker>>;
  let children: Child[] = [], current = active(suite);
  let last: string = existsSync(schedule) ? readJson(schedule).last : new Date().toISOString();
  let scheduled = existsSync(schedule) && readJson(schedule).checked !== false;
  let failures: number[] = [];
  let result: Answer | undefined;
  let runningSession = false;
  const stop = stopFile(token);
  const inbox = mailbox(token);
  function publish(phase: Status['phase'], note?: string) {
    const processes: Record<string,number> = {};
    if (c?.db.server.pid && running(c.db.server)) processes.mysql = c.db.server.pid;
    if (printer) processes.print = process.pid;
    for (const app of children) if (running(app.child)) processes[app.name] = app.child.pid!;
    const status: Status = {token,key:suite.key,phase,changed:new Date().toISOString(),version:current?.release,
      sequence:current?.sequence,lastBackup:scheduled ? last : undefined,
      restarts:failures.length,result:note,processes};
    writeJson(suiteSession,status);
  }
  function checked() {
    last = new Date().toISOString();
    scheduled=true;
    writeJson(schedule,{last,checked:true});
  }
  async function startGraph(state: Active) {
    if (!printer) printer = await broker(suite);
    children = await boot(suite,c,state,printer?.token);
  }
  async function stopGraph(clean = true) {
    printer?.enable(false);
    await drain(suite,children,clean);
  }
  async function perform(op: Operation, keep: boolean): Promise<Answer> {
    check(current,'Deploy a suite first');
    const act = op.action;
    precheck(suite,current,op);
    if (act === 'receiver-init') return success('Receiver public key / 接收端公钥',undefined,enroll());
    if (act === 'export-point') return success('Encrypted transfer / 已定向加密',op.point!,exportPackage(suite,op.point!,op.expect!));
    if (act === 'import-point') {
      const point = importPackage(suite,op.point!,op.expect!);
      return success('Imported only. Run restore-check / 已导入，尚未切换，请先进行恢复校验',point.id);
    }
    if (act === 'restore-check') {
      await checkPoint(suite,c,op.point!);
      return success('Rehearsal passed / 试恢复校验通过',op.point!);
    }
    check(['upgrade','rollback','seed','restore','backup'].includes(act),'Unexpected operation');
    await stopGraph();
    if (act === 'backup') {
      const point = await capture(suite,c,current);
      checked();
      if (keep) await startGraph(current);
      return success('Verified checkpoint / 恢复点已校验',point.id);
    }
    const {candidate,guard} = await prepare(suite,c,current,op);
    checked();
    await startGraph(candidate);
    if (!keep) await stopGraph();
    check(!existsSync(stop),'Activation cancelled by a stop request');
    commit(candidate);
    current = candidate;
    return success('Activated after readiness / 已通过就绪检查并切换。切换前恢复点',guard);
  }
  async function closeDb() {
    if (c) await shutdown(c.db,c.admin);
    c = undefined;
  }
  async function recoverGraph() {
    await stopGraph(false);
    current = active(suite);
    check(current,'No committed application');
    if (c && !running(c.db.server)) c = await openDatabase(suite,false);
    await validateState(suite,c,current);
    await startGraph(current);
    reconcile(suite);
  }
  async function maintain(op: Operation) {
    const automatic = op.id === token;
    let answer: Answer;
    publish('maintenance',op.action);
    try {
      answer = await perform(op,true);
    } catch (error) {
      answer = failure(error);
      // Reopen only the last committed pointer, never repeat an uncertain DDL step.
      if (!children.length || existsSync(suiteJournal)) await recoverGraph();
    }
    printer?.enable(true);
    publish('ready',answer.result);
    if (!automatic) {
      unlinkSync(inbox);
      writeJson(reply(op),answer);
    }
    return answer;
  }
  async function watch() {
    if (!existsSync(schedule)) writeJson(schedule,{last,checked:false});
    runningSession = true;
    printer?.enable(true);
    publish('ready',result?.result);
    writeJson(reply(request),result);
    let next = Date.now() + 15000, retry = 0, unhealthy = 0;
    let recent = result?.result;
    while (!existsSync(stop)) {
      if (existsSync(inbox)) {
        const op = operationOf(readJson(inbox));
        check(op.id !== token,'Unexpected request');
        recent = (await maintain(op)).result;
        next = Date.now()+15000;
      }
      const now = Date.now();
      if (now >= next || children.some(child => !running(child.child)) || (c && !running(c.db.server))) {
        const good = await health(children,c,suite.site.mysqlPort);
        unhealthy = good ? 0 : unhealthy+1;
        if (!good && (unhealthy >= 2 || children.some(child => !running(child.child)) || c && !running(c.db.server))) {
          failures = failures.filter(t => now-t < 10 * 60000);
          check(failures.length < 3,'Repeated service loss / 十分钟内多次失效，已停止自动重启');
          failures.push(now);
          publish('recovering');
          await delay(1000 * failures.length);
          await recoverGraph();
          printer?.enable(true);
          recent = 'Service restored / 子服务已恢复';
          unhealthy = 0;
        }
        next = Date.now() + (unhealthy ? 3000 : 15000);
        publish(unhealthy ? 'checking' : 'ready',recent);
      }
      if (!unhealthy && now > retry && backupWindow(suite.site.backupMinutes,last).due) {
        const answer = await maintain({id:token,action:'backup',point:null,expect:null});
        recent = answer.result;
        retry = Date.now()+5*60000;
      }
      await delay(500);
    }
  }
  publish('starting');
  try {
    const {action} = request;
    const keep = ['deploy','start','resume'].includes(action);
    check(!existsSync(suiteJournal) || action === 'resume','Interrupted activation. Run suite resume / 切换中断，请核查后恢复');
    if (action === 'resume') reconcile(suite);
    check(current || action === 'deploy' || action === 'resume','Use suite deploy for first install');
    if (action === 'deploy') check(!current,'Already installed. Use suite start');
    publish('checking');
    await checkDependencies(suite);
    delete process.env.ODK_REQUEST;
    c = await openDatabase(suite,!current);
    if (!current) {
      const initial = await first(suite,c);
      await startGraph(initial);
      check(!existsSync(stop),'Installation interrupted');
      commit(initial);
      current = initial;
    } else {
      await validateState(suite,c,current);
      if (keep) await startGraph(current);
    }
    result = keep ? success('Ready / 全部组件就绪') : await perform(request,false);
    if (keep) await watch();
  } catch (error) {
    result = failure(error);
    if (!runningSession && current && existsSync(suiteJournal)) {
      // Stopped maintenance failed. Verify the untouched committed deployment before clearing intent.
      try {
        await stopGraph(false);
        const stable = active(suite)!;
        await validateState(suite,c,stable);
        await startGraph(stable);
        await stopGraph();
        current = stable;
        reconcile(suite);
      } catch { result = failure(new Error('Activation held. Review and resume / 切换暂停，请核查后恢复')); }
    }
  } finally {
    publish('stopping');
    try { await stopGraph(); } catch (error) { result = failure(error); }
    try { await printer?.close(); printer = undefined; } catch (error) { result = failure(error); }
    try { await closeDb(); } catch (error) { result = failure(error); }
    if (existsSync(stop)) unlinkSync(stop);
    publish(result?.ok ? 'stopped' : 'failed',runningSession && result?.ok ? 'Stopped / 已停止' : result?.result);
    if (!runningSession) writeJson(reply(request),result);
    if (!result?.ok) process.exitCode = 1;
  }
}

try {
  const [token,binding] = process.argv.slice(2);
  check(token && pointPattern.test(token) && locked(),'Start through InstanceHost');
  const suite = loadSuite();
  check(binding === suite.key,'Runtime or site changed');
  await supervise(suite,token,operationOf(JSON.parse(Buffer.from(process.env.ODK_REQUEST ?? '','base64').toString('utf8'))));
} catch { process.exitCode = 1; }
