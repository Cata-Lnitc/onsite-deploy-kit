export { writeJson } from '../core/files.ts';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { assertLocalDirectory, helper, home, readJson, root } from './project.ts';
import type { Plan } from './project.ts';

export type Phase = 'preparing' | 'initializing' | 'schema' | 'database' | 'application' |
  'ready' | 'backup' | 'checking' | 'migrating' | 'switching' | 'stopping' | 'stopped' | 'failed';

export interface Session {
  token: string;
  key: string;
  phase: Phase;
  changed: string;
  reason?: string;
  operation?: string;
  outcome?: string;
  appPid?: number;
  mysqlPid?: number;
}

export const stateFile = join(home, 'state.json');
export const data = join(home, 'data');
export const readyFile = join(data, 'installed.json');
export const stopFile = (token: string) => join(home, 'stop-' + token);

export function localEnv(): NodeJS.ProcessEnv {
  const win = process.env.SystemRoot!;
  return {
    SystemRoot: win, WINDIR: win, SystemDrive: win.slice(0, 2),
    PATH: join(win, 'System32'), TEMP: home, TMP: home, NODE_DISABLE_COMPILE_CACHE: '1'
  };
}

export function session(): Session | undefined {
  if (!existsSync(home)) return;
  assertLocalDirectory(home);
  if (!existsSync(stateFile)) return;
  const value = readJson(stateFile);
  if (!value || typeof value.token !== 'string' || typeof value.key !== 'string' ||
      !['preparing', 'initializing', 'schema', 'database', 'application', 'ready', 'backup', 'checking', 'migrating', 'switching', 'stopping', 'failed', 'stopped'].includes(value.phase) ||
      (value.reason !== undefined && typeof value.reason !== 'string') ||
      (value.phase === 'ready' && ![value.appPid, value.mysqlPid].every(pid => Number.isSafeInteger(pid) && pid > 0)) ||
      !/^[0-9a-f]{32}$/.test(value.token) || !/^[0-9a-f]{64}$/.test(value.key)) {
    throw new Error('Unexpected instance state / 实例状态异常');
  }
  return value;
}

export function invoke(args: string[], input?: string) {
  return spawnSync(helper, args, {
    cwd: root, env: localEnv(), encoding: 'utf8', windowsHide: true, timeout: 12_000,
    input: input ? input + '\n' : undefined
  });
}

export function locked() {
  const result = invoke(['locked']);
  if (result.status === 0) return false;
  if (result.status === 2) return true;
  throw new Error('Cannot confirm instance ownership / 无法确认实例归属');
}

export function owns(pid: number, port: number) {
  return invoke(['owns', String(pid), String(port)]).status === 0;
}

export function unwrap(envelope: string): Buffer {
  if (!/^[A-Za-z0-9+/=]{8,8192}$/.test(envelope)) throw new Error('Invalid protected key');
  const result = invoke(['unseal'], envelope);
  if (result.status !== 0) throw new Error('Use the same Windows account / 请使用原 Windows 账号');
  return Buffer.from(result.stdout, 'base64');
}

export function protect(passwords: object): string {
  const result = invoke(['seal'], Buffer.from(JSON.stringify(passwords)).toString('base64'));
  if (result.status !== 0 || !result.stdout) throw new Error('Credential protection failed');
  return result.stdout;
}

export function recover(directory = data): { admin: string; app: string } {
  const file = join(directory, 'access.dpapi');
  if (!lstatSync(file).isFile()) throw new Error('Credentials unavailable');
  const credentials = JSON.parse(unwrap(readFileSync(file, 'utf8')).toString('utf8'));
  for (const field of ['admin', 'app']) {
    if (typeof credentials[field] !== 'string' || !/^[a-f0-9]{64}$/.test(credentials[field])) {
      throw new Error('Invalid instance credentials');
    }
  }
  return credentials;
}

export function installed(plan: Plan) {
  if (!existsSync(readyFile)) return false;
  assertLocalDirectory(data);
  assertLocalDirectory(join(data, 'mysql'));
  if (readJson(readyFile).key !== plan.key) throw new Error('Payload or ports changed. Preserve the existing instance. / 请还原原包和端口，现有数据已保留。');
  return true;
}

export async function waitUntil(check: () => boolean, timeout: number, label: string, interval = 500) {
  const deadline = Date.now() + timeout;
  do {
    if (check()) return;
    await delay(interval);
  } while (Date.now() < deadline);
  throw new Error('Timeout / 等待超时: ' + label);
}
