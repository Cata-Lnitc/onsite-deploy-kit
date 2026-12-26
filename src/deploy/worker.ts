// Private entry point. InstanceHost holds the exclusive lease and a Windows job for these children.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, unlinkSync, writeFileSync } from 'node:fs';
import { isReady } from './readiness.ts';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { connectPrivateDatabase, initialize, running, shutdown } from './database.ts';
import type { Database } from './database.ts';
import { resolveRequest } from './actions.ts';
import { userFor } from './mysql-ops.ts';
import { assetRoot, checkpoint, due } from './points.ts';
import { activeFile, current, saveIntent } from './releases.ts';
import { prepare } from './maintenance.ts';
import type { Active } from './contracts.ts';
import { getPlan, home, payload } from './project.ts';
import type { Plan } from './project.ts';
import { data, installed, localEnv, locked, recover, stateFile, stopFile, waitUntil, writeJson } from './session.ts';
import type { Phase, Session } from './session.ts';

function java(plan: Plan, password: string, state: Active, signal: string) {
  const release = current(plan, state.release);
  const application = release.path;
  plan = { ...plan, project: release.project };
  const log = openSync(join(home, 'application.log'), 'a');
  const url = `jdbc:mysql://127.0.0.1:${plan.site.mysqlPort}/${state.database}` +
    '?sslMode=REQUIRED&connectTimeout=3000&socketTimeout=5000&characterEncoding=UTF-8';
  const web = join(application, 'web');
  try {
    const app = spawn(join(payload, 'java', 'bin', 'java.exe'), [
      '-Xms16m', '-Xmx' + (plan.project.maxHeapMiB ?? 128) + 'm', '-XX:ActiveProcessorCount=1', '-XX:+UseSerialGC',
      '-XX:-UsePerfData', '-Djava.net.preferIPv4Stack=true', '-Djava.io.tmpdir=' + home,
      '-Duser.home=' + home, '-jar', join(application, 'app.jar')
    ], {
      cwd: home, stdio: ['ignore', log, log], windowsHide: true,
      env: {
        ...localEnv(), SERVER_ADDRESS: '127.0.0.1', SERVER_PORT: String(plan.site.httpPort),
        SPRING_DATASOURCE_URL: url, SPRING_DATASOURCE_USERNAME: userFor(state.database),
        SPRING_DATASOURCE_PASSWORD: password, SPRING_FLYWAY_ENABLED: 'false', SPRING_LIQUIBASE_ENABLED: 'false',
        SPRING_SQL_INIT_MODE: 'never', SPRING_JPA_HIBERNATE_DDL_AUTO: 'none',
        SPRING_WEB_RESOURCES_STATIC_LOCATIONS: pathToFileURL(web).href + '/', ODK_WEB_ROOT: web,
        ODK_APP_VERSION: plan.project.version, ODK_SHUTDOWN_FILE: signal, ODK_UPLOADS: assetRoot(state)
      }
    });
    app.on('error', () => { /* availability is checked by the supervisor */ });
    return app;
  } finally { closeSync(log); }
}

async function verify(plan: Plan, app: ChildProcess, db: Database) {
  const deadline = Date.now() + 75_000;
  while (running(app) && running(db.server) && Date.now() < deadline) {
    if (await isReady(plan, app.pid, db.server.pid)) return;
    await delay(900);
  }
  throw new Error('Readiness failed / 就绪检查未通过，请核对 application.log 和 mysql.log');
}

async function closeApplication(app: ChildProcess | undefined, signal: string) {
  if (!app || !running(app)) return;
  if (!existsSync(signal)) writeFileSync(signal, '', { flag: 'wx' });
  try {
    const deadline = Date.now() + 10_000;
    while (running(app) && Date.now() < deadline) await delay(200);
    if (running(app)) {
      app.kill();
      await waitUntil(() => app.exitCode !== null || app.signalCode !== null, 8_000, 'Java shutdown');
    }
  } finally {
    if (existsSync(signal)) unlinkSync(signal);
  }
}

async function run(token: string, key: string) {
  if (!/^[a-f0-9]{32}$/.test(token) || !/^[a-f0-9]{64}$/.test(key) || !locked()) throw new Error('Start through the supervisor');
  const stop = stopFile(token);
  const signal = join(home, 'drain-' + token);
  let db: Database | undefined;
  let app: ChildProcess | undefined;
  let admin: string | undefined;
  let failure: unknown;
  let operation: string | undefined;
  let outcome: string | undefined;

  function mark(phase: Phase, reason?: string) {
    const state: Session = { token, key, phase, changed: new Date().toISOString(), reason, operation, outcome };
    if (phase === 'ready') {
      state.appPid = app?.pid;
      state.mysqlPid = db?.server.pid;
    }
    writeJson(stateFile, state);
    appendFileSync(join(home, 'operations.jsonl'), JSON.stringify({
      at: state.changed, action: operation, phase, result: outcome
    }) + '\n');
  }

  try {
    const plan = getPlan();
    if (plan.key !== key) throw new Error('Plan changed / 计划发生变化');
    const request = resolveRequest(plan);
    operation = request.action;
    mark('preparing');
    if (!installed(plan)) {
      if (operation !== 'deploy' || existsSync(data)) throw new Error('Unrecognized data / 数据目录不明');
      mark('initializing');
      await initialize(plan, () => mark('schema'));
    }
    if (!existsSync(stop)) {
      const passwords = recover();
      admin = passwords.admin;
      mark('database');
      db = await connectPrivateDatabase(plan, admin);
      const access = { db, admin };
      const transition = await prepare(plan, access, request, passwords.app, mark);
      let selected = transition.state;
      outcome = transition.outcome;
      if (request.serve && !existsSync(stop)) {
        const boot = async (state: Active, database: Database) => {
          mark('application');
          const build = current(plan, state.release);
          app = java(plan, passwords.app, state, signal);
          await verify({ ...plan, project: build.project }, app, database);
        };
        try {
          await boot(selected, db);
        } catch (error) {
          if (!transition.fallback) throw error;
          await closeApplication(app, signal);
          selected = transition.fallback;
          outcome = 'REVERTED / 候选未通过，原应用已恢复，数据未回退';
          await boot(selected, db);
        }
        if (transition.fallback) {
          writeJson(activeFile, selected);
          if (transition.journal) saveIntent({ ...transition.journal, stage: selected === transition.fallback ? 'failed' : 'completed' });
        }
        mark('ready');
        let nextCheck = Date.now() + 60_000;
        let retries = 0;
        while (!existsSync(stop)) {
          if (!app || !running(app) || !running(db.server)) throw new Error('A managed process exited / 子进程意外退出');
          if (Date.now() >= nextCheck) {
            nextCheck = Date.now() + 60_000;
            try {
              if (due(plan)) {
                const { meta } = await checkpoint(plan, access, selected, 'scheduled');
                outcome = 'Scheduled backup verified / 周期备份通过 ' + meta.id;
                mark('ready');
              }
              retries = 0;
            } catch {
              nextCheck = Date.now() + Math.min(60, 2 ** Math.min(++retries, 6)) * 60_000;
              mark('ready', 'Scheduled backup failed. Check the last verified recovery point / 周期备份失败');
            }
          }
          await delay(600);
        }
      }
    }
  } catch (e) {
    failure = e;
  }
  try { mark('stopping'); } catch (e) { failure ??= e; }
  try { await closeApplication(app, signal); } catch (e) { failure ??= e; }
  try { if (db && admin) await shutdown(db, admin); } catch (e) { failure ??= e; }
  if (existsSync(stop)) unlinkSync(stop);
  if (failure) {
    mark('failed', failure instanceof Error ? failure.message.slice(0, 280) : 'Unexpected failure');
    process.exit(1);
  }
  mark('stopped');
}

await run(process.argv[2] ?? '', process.argv[3] ?? '');
