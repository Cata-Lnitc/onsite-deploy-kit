import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { request as http } from 'node:http';
import { request as https } from 'node:https';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { running } from '../deploy/database.ts';
import { userFor } from '../deploy/mysql-ops.ts';
import { home } from '../deploy/project.ts';
import { owns, waitUntil } from '../deploy/session.ts';
import { folder } from './chunks.ts';
import { check } from './config.ts';
import type { Suite } from './config.ts';
import { javaExe, jdbc } from './mysql.ts';
import type { Connection } from './mysql.ts';
import { canRead, edition, slotOf } from './release.ts';
import type { Active, Release } from './release.ts';
import { dependencyEnv, isolatedFlags, javaTls, pythonExe, trust } from './runtime.ts';

type Part = 'java' | 'python';
export interface Child {
  name: Part;
  port: number;
  child: ChildProcess;
  token: string;
  instance: string;
  header: string;
  ca?: Buffer;
}
function startChild(suite: Suite, c: Connection | undefined, state: Active, app: Release, name: Part, printToken?: string): Child {
  const {policy:p,site} = suite;
  const isJava = name === 'java';
  const port = isJava ? site.javaPort! : site.pythonPort!;
  const directory = join(app.path,name);
  const assets = folder(join(slotOf(state.slot),name));
  const scratch = folder(join(folder(join(home,'scratch')),name));
  const token = randomBytes(32).toString('hex');
  const instance = site.siteId + '-' + name + '-' + randomBytes(6).toString('hex');
  const ns = isJava ? p.prefix : 'ODK';
  const env: NodeJS.ProcessEnv = {
    ...dependencyEnv(suite), ODK_APP_VERSION:app.version, ODK_BIND:'127.0.0.1', ODK_PORT:String(port),
    ODK_DATA:assets, ODK_OPS_TOKEN:token, ODK_OPS_INSTANCE:instance, ODK_OPS_PROBE:scratch,
    [ns + '_OPS_TOKEN']:token, [ns + '_OPS_INSTANCE']:instance, [ns + '_OPS_PROBE']:scratch,
    ODK_DRAIN_SECONDS:String(p.drainSeconds)
  };
  if (site.printPort && printToken) {
    env.ODK_PRINT_PORT = String(site.printPort);
    env.ODK_PRINT_TOKEN = printToken;
  }
  let command: string, args: string[], ca: Buffer | undefined;
  if (isJava) {
    check(c && state.database,'Java requires a private schema');
    ca = trust(suite);
    const url = jdbc(suite,c,state.database);
    const username = userFor(state.database);
    const config = join(directory,'application.properties');
    if (existsSync(config)) env.SPRING_CONFIG_ADDITIONAL_LOCATION = pathToFileURL(config).href;
    Object.assign(env,javaTls(suite),{
      SERVER_ADDRESS:'127.0.0.1',SERVER_PORT:String(port),SERVER_SHUTDOWN:'graceful',
      SPRING_FLYWAY_ENABLED:'false',SPRING_SQL_INIT_MODE:'never',SPRING_PROFILES_ACTIVE:'production',
      SPRING_DATASOURCE_URL:url,SPRING_DATASOURCE_USERNAME:username,SPRING_DATASOURCE_PASSWORD:c.app,
      SPRING_DATASOURCE_HIKARI_MAXIMUM_POOL_SIZE:String(p.pool),SPRING_DATASOURCE_HIKARI_MINIMUM_IDLE:'1',
      SPRING_LIFECYCLE_TIMEOUT_PER_SHUTDOWN_PHASE:Math.max(5,p.drainSeconds-5) + 's',
      ODK_WEB_ROOT:join(directory,'web'),[ns + '_HTTPS_PORT']:String(port),[ns + '_JDBC_URL']:url,
      [ns + '_DB_RUNTIME_USER']:username,[ns + '_DB_RUNTIME_PASSWORD']:c.app,[ns + '_UPLOAD_TEMP']:scratch
    });
    for (const bucket of ['production','commercial','finance','earnings','earnings_payout','earnings_history','earnings_export']) {
      env[ns + '_FILES_' + bucket.toUpperCase()] = folder(join(assets,bucket));
    }
    command = javaExe;
    args = ['-Xms' + p.initialMiB + 'm','-Xmx' + p.heapMiB + 'm','-XX:ActiveProcessorCount=' + p.processors,
      '-Duser.home=' + scratch,'-Djava.io.tmpdir=' + scratch,'-Djava.net.preferIPv4Stack=true',
      '-Dfile.encoding=UTF-8','-jar',join(directory,'app.jar')];
  } else {
    command = pythonExe;
    // Do not add the writable data directory or any workstation site directory to sys.path.
    args = [...isolatedFlags,'-c',
      'import os,runpy,sys; sys.path.insert(0,os.getcwd()); runpy.run_path("app.py",run_name="__main__")'];
  }
  const child = spawn(command,args,{cwd:directory,env,windowsHide:true,stdio:'ignore'});
  child.on('error',() => {});
  return {name,port,child,token,instance,header:'X-' + ns + '-Ops-Token',ca};
}
export function probe(app: Child, action: 'live' | 'ready' | 'stop' | 'health') {
  if (!running(app.child) || !owns(app.child.pid!,app.port)) return Promise.resolve(false);
  return new Promise<boolean>(resolve => {
    const send = app.ca ? https : http;
    const req = send({
      host:'127.0.0.1',port:app.port,agent:false,signal:AbortSignal.timeout(4000),
      ...(app.ca ? {ca:app.ca,rejectUnauthorized:true,minVersion:'TLSv1.2' as const} : {}),
      method:action === 'stop' ? 'POST' : 'GET',
      path:action === 'health' ? '/health' : '/api/v1/ops/' + action,
      headers:action === 'health' ? {} : {[app.header]:app.token}
    },response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('error',() => resolve(false));
      response.on('data',chunk => {
        body += chunk;
        if (body.length > 65536) { response.destroy(); resolve(false); }
      });
      response.on('end',() => {
        if (action === 'stop') return resolve(response.statusCode === 202);
        if (response.statusCode !== 200) return resolve(false);
        try {
          const status = JSON.parse(body);
          resolve(action === 'health' ? (status.ok === true || status.status === 'UP') :
            status.status === 'UP' && status.instance === app.instance);
        } catch { resolve(false); }
      });
    });
    req.on('error',() => resolve(false));
    req.end();
  });
}
export async function health(children: Child[], c?: Connection, port?: number | null) {
  if (c && (!running(c.db.server) || !port || !owns(c.db.server.pid!,port))) return false;
  return children.length > 0 && (await Promise.all(children.map(child => probe(child,'ready')))).every(Boolean);
}
export async function drain(suite: Suite, children: Child[], requireClean = true) {
  let clean = true;
  for (const app of children.slice().reverse()) {
    if (!running(app.child)) { clean = false; continue; }
    if (!await probe(app,'stop')) clean = false;
    try {
      await waitUntil(() => !running(app.child),suite.policy.drainSeconds * 1000,app.name + ' shutdown',200);
    } catch {
      clean = false;
      if (running(app.child)) app.child.kill();
      await waitUntil(() => app.child.exitCode !== null || app.child.signalCode !== null,10000,'process exit');
    }
    if (app.child.exitCode !== 0) clean = false;
  }
  children.length = 0;
  check(!requireClean || clean,'Unclean application stop / 停机未确认，本次备份或切换已取消');
}
export async function boot(suite: Suite, c: Connection | undefined, state: Active, printToken?: string) {
  const app = edition(suite,state.release);
  canRead(app,edition(suite,state.schemaRelease));
  const children: Child[] = [];
  try {
    for (const name of suite.policy.components) {
      const child = startChild(suite,c,state,app,name,printToken);
      children.push(child);
      const end = Date.now() + suite.policy.readySeconds * 1000;
      while (true) {
        check(running(child.child), name + ' exited before readiness / 应用未通过启动检查');
        if (await probe(child,'live') && await probe(child,'ready') &&
          (name === 'java' || await probe(child,'health'))) break;
        check(Date.now() < end,name + ' readiness timeout / 就绪检查超时');
        await delay(650);
      }
    }
    check(await health(children,c,suite.site.mysqlPort),'A dependency failed during group start');
    return children;
  } catch (error) { await drain(suite,children,false); throw error; }
}
