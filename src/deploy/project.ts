import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest, verifyPayload } from './integrity.ts';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const runtime = join(root, 'runtime');
export const payload = join(runtime, 'stack');
export const home = join(root, '.onsite');
export const helper = join(runtime, 'InstanceHost.exe');
export const application = join(payload, 'app');

export interface Site {
  httpPort: number;
  mysqlPort: number;
  siteId?: string;
  backupMinutes?: number;
}

export interface Project {
  id: string;
  version: string;
  healthPath: string;
  minLogicalCpu: number;
  minAvailableGiB: number;
  minFreeGiB: number;
  minBuild: number;
  maxHeapMiB?: number;
}

export interface Plan {
  project: Project;
  databaseTuning?: { bufferMiB: number; connections: number };
  site: Site;
  key: string;
}

export function record(input: unknown, keys: string[]): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw new Error('Missing or unexpected settings / 配置字段缺失或多余');
  }
  return input as Record<string, unknown>;
}

export function parseSite(input: unknown): Site {
  const keys = ['httpPort', 'mysqlPort'];
  if (input && typeof input === 'object') {
    for (const key of ['siteId', 'backupMinutes']) if (Object.hasOwn(input, key)) keys.push(key);
  }
  const values = record(input, keys);
  const { httpPort, mysqlPort } = values;
  for (const port of [httpPort, mysqlPort]) {
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error('Expected TCP port 1024–65535 / 端口取值无效');
    }
  }
  if (httpPort === mysqlPort) throw new Error('HTTP and MySQL require different ports / 两个端口不能相同');
  const site: Site = { httpPort: Number(httpPort), mysqlPort: Number(mysqlPort) };
  if (Object.hasOwn(values, 'siteId')) {
    const name = values.siteId;
    if (typeof name !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(name)) throw new Error('Invalid siteId');
    site.siteId = name;
  }
  if (Object.hasOwn(values, 'backupMinutes')) {
    const minutes = values.backupMinutes;
    if (typeof minutes !== 'number' || !Number.isSafeInteger(minutes) || minutes < 15 || minutes > 10080) {
      throw new Error('backupMinutes must be between 15 and 10080');
    }
    site.backupMinutes = minutes;
  }
  return site;
}

export function parseProject(input: unknown): Project {
  const fields = ['id', 'version', 'healthPath', 'minLogicalCpu', 'minAvailableGiB', 'minFreeGiB', 'minBuild'];
  if (input && typeof input === 'object' && Object.hasOwn(input, 'maxHeapMiB')) fields.push('maxHeapMiB');
  const p = record(input, fields);
  if (typeof p.id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(p.id) ||
      typeof p.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(p.version) ||
      typeof p.healthPath !== 'string' || !/^\/[a-zA-Z0-9][a-zA-Z0-9_/-]{0,99}$/.test(p.healthPath)) {
    throw new Error('Invalid project identity or health path / 项目标识或健康检查路径无效');
  }
  for (const key of ['minLogicalCpu', 'minAvailableGiB', 'minFreeGiB', 'minBuild']) {
    const n = p[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) throw new Error('Invalid minimum: ' + key);
  }
  if (!Number.isInteger(p.minLogicalCpu) || !Number.isInteger(p.minBuild)) throw new Error('Expected integer floors');
  const heap = p.maxHeapMiB ?? 128;
  if ((Object.hasOwn(p, 'maxHeapMiB') && typeof p.maxHeapMiB !== 'number') ||
      typeof heap !== 'number' || !Number.isInteger(heap) || heap < 64 || heap > 4096 ||
      heap + 384 > Number(p.minAvailableGiB) * 1024) {
    throw new Error('Java heap requires 64–4096 MiB plus 384 MiB of headroom / 请核对 Java 堆和最低可用内存');
  }
  return p as unknown as Project;
}

export function assertLocalDirectory(path: string) {
  if (!/^[A-Za-z]:\\/.test(path)) throw new Error('Only local Windows paths are accepted');
  for (let current = path; dirname(current) !== current; current = dirname(current)) {
    const stat = lstatSync(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Linked directories are not allowed: ' + current);
  }
}

export function readJson(path: string) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 65536) throw new Error('Invalid configuration or state file');
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error('Invalid JSON / 配置或状态文件无法解析'); }
}

export function getPlan(): Plan {
  if (existsSync(join(payload, 'suite.json'))) throw new Error('Use suite commands for this package / 请使用组合部署命令');
  if (!existsSync(join(runtime, 'payload.sha256')) || !existsSync(payload)) {
    throw new Error('Java bundle required. Build the approved stack or run Node-Deploy.cmd / 需要完整 Java 包，也可使用轻量版 Node-Deploy.cmd');
  }
  assertLocalDirectory(runtime);
  if (existsSync(home)) assertLocalDirectory(home);
  const checksum = verifyPayload(runtime);
  const site = parseSite(readJson(join(root, existsSync(join(root, 'site.json')) ? 'site.json' : 'site.example.json')));
  const project = parseProject(readJson(join(application, 'project.json')));
  for (const file of ['app/app.jar', 'app/web/index.html', 'app/schema.sql', 'java/bin/java.exe',
                      'mysql/bin/mysql.exe', 'mysql/bin/mysqld.exe', 'mysql/bin/mysqldump.exe', 'release.pub']) {
    if (!lstatSync(join(payload, file)).isFile()) throw new Error('Missing offline component: ' + file);
  }
  return { project, site, key: digest(JSON.stringify([checksum, site])) };
}
