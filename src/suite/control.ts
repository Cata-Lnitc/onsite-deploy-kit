import { existsSync, linkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writeJson } from '../core/files.ts';
import { hashPattern, pointPattern } from '../deploy/contracts.ts';
import { home, readJson, record } from '../deploy/project.ts';
import { locked, owns } from '../deploy/session.ts';
import { check, suiteSession } from './config.ts';
import type { Suite } from './config.ts';
import { randomId } from './chunks.ts';

export const actions = ['deploy','start','resume','backup','restore-check','restore','upgrade','rollback',
  'seed','receiver-init','export-point','import-point'] as const;
export type Action = typeof actions[number];
export interface Operation {
  id: string;
  action: Action;
  point: string | null;
  expect: string | null;
}
export interface Status {
  token: string;
  key: string;
  phase: 'starting' | 'ready' | 'checking' | 'maintenance' | 'stopping' | 'stopped' | 'failed' | 'recovering';
  changed: string;
  version?: string;
  sequence?: number;
  lastBackup?: string;
  restarts: number;
  result?: string;
  processes: Record<string,number>;
}
export interface Answer {
  ok: boolean;
  result: string;
  point?: string;
  sha256?: string;
}
export function operationOf(input: unknown) {
  const o = record(input,['id','action','point','expect']);
  check(typeof o.id === 'string' && pointPattern.test(o.id) && actions.some(a => a === o.action),'Invalid operation');
  const action = String(o.action);
  const point = ['restore','restore-check','export-point','import-point'].includes(action);
  const pin = ['seed','export-point','import-point'].includes(action);
  check(point ? typeof o.point === 'string' && pointPattern.test(o.point) : o.point === null,'Provide the exact --point ID');
  check(pin ? typeof o.expect === 'string' && hashPattern.test(o.expect) : o.expect === null,'Provide the independently trusted --expect SHA256');
  return o as unknown as Operation;
}
export function state() {
  if (!existsSync(suiteSession)) return;
  const s: Status = readJson(suiteSession);
  check(s && typeof s.token === 'string' && pointPattern.test(s.token) && typeof s.key === 'string' &&
    hashPattern.test(s.key) && typeof s.phase === 'string' && s.processes &&
    Object.values(s.processes).every(pid => Number.isInteger(pid) && pid > 0),'Invalid supervisor state');
  return s;
}
export function owned(suite: Suite, s?: Status) {
  if (!s || s.key !== suite.key || s.phase !== 'ready' || !locked()) return [];
  const ports: number[] = [];
  for (const [part,port] of Object.entries({java:suite.site.javaPort,python:suite.site.pythonPort,
    mysql:suite.site.mysqlPort,print:suite.site.printPort})) {
    const pid = s.processes[part];
    if (port && pid && owns(pid,port)) ports.push(port);
  }
  return ports;
}
export const mailbox = (token: string) => join(home,'suite-mail-' + token + '.json');
export const reply = (request: Operation) => join(home,'suite-reply-' + request.id + '.json');
export function post(token: string, operation: Operation) {
  check(pointPattern.test(token),'Unknown job');
  const path = mailbox(token);
  const temp = join(home,'suite-send-' + randomId() + '.json');
  writeJson(temp,operation);
  try {
    // A hard link publishes the complete request atomically and never replaces a pending request.
    linkSync(temp,path);
  } catch { throw new Error('Busy. Wait for the current operation / 请等待当前操作结束'); }
  finally { unlinkSync(temp); }
}
export function message(error: unknown) {
  if (!(error instanceof Error) || 'code' in error || /[A-Za-z]:\\|[a-f0-9]{32,}|(?:password|token)=/i.test(error.message)) {
    return 'Operation failed. Check media, permissions and available space / 操作失败，请核对权限、介质与空间';
  }
  return error.message.replace(/[\r\n]/g,' ').slice(0,200);
}
