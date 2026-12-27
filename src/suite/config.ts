// The sealed runtime policy and the *local* site have distinct lifetimes.
// No executable, shell, database host, share, service identity or password in site JSON.
import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { directory } from '../core/files.ts';
import { digest, verifyPayload } from '../deploy/integrity.ts';
import { root, runtime, payload, readJson, record, home } from '../deploy/project.ts';
import type { Plan } from '../deploy/project.ts';

export interface Policy {
  id: string;
  components: ('java' | 'python')[];
  cpu: number;
  freeGiB: number;
  diskGiB: number;
  build: number;
  initialMiB: number;
  heapMiB: number;
  processors: number;
  pool: number;
  prefix: string;
  tlsCa: string | null;
  ocr: boolean;
  pwsh: boolean;
  bufferMiB: number;
  connections: number;
  readySeconds: number;
  drainSeconds: number;
  maxGiB: number;
  maxFiles: number;
  maxTables: number;
  print: boolean;
}
export interface Station {
  siteId: string;
  javaPort: number | null;
  mysqlPort: number | null;
  pythonPort: number | null;
  printPort: number | null;
  backupMinutes: number;
  javaName: string | null;
  pythonName: string | null;
}
export interface Suite {
  policy: Policy;
  site: Station;
  plan: Plan;
  key: string;
}
export function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export function boundedInt(n: unknown, low: number, high: number, label: string) {
  check(typeof n === 'number' && Number.isSafeInteger(n) && n >= low && n <= high, 'Invalid ' + label);
  return n;
}
export function slug(id: unknown) {
  check(typeof id === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(id), 'Invalid project or site ID');
  return id;
}
export function policyOf(raw: unknown): Policy {
  const p = record(raw, ['id', 'components', 'cpu', 'freeGiB', 'diskGiB', 'build', 'initialMiB', 'heapMiB',
    'processors','pool','prefix','tlsCa','ocr','pwsh',
    'bufferMiB', 'connections', 'readySeconds', 'drainSeconds', 'maxGiB', 'maxFiles', 'maxTables', 'print']);
  slug(p.id);
  check(Array.isArray(p.components) && ['["java"]','["python"]','["java","python"]'].includes(JSON.stringify(p.components)),
    'Select java, python or java followed by python');
  check(typeof p.print === 'boolean', 'Expected print policy');
  boundedInt(p.cpu, 1, 256, 'CPU budget');
  const ram = boundedInt(p.freeGiB, 1, 4096, 'free memory');
  boundedInt(p.diskGiB, 1, 65536, 'free disk');
  boundedInt(p.build, 17763, 99999, 'Windows floor');
  const heap = boundedInt(p.heapMiB, 128, 16384, 'heap');
  boundedInt(p.initialMiB,16,heap,'initial JVM size');
  boundedInt(p.processors,1,Number(p.cpu),'processor limit');
  check(typeof p.prefix === 'string' && /^[A-Z][A-Z0-9]{1,15}$/.test(p.prefix) &&
    !['NODE','JAVA','PYTHON','MYSQL','SPRING','SERVER','SYSTEM','PATH'].includes(p.prefix),'Invalid application namespace');
  check(p.tlsCa === null || (p.components.includes('java') && typeof p.tlsCa === 'string' &&
    /^[a-f0-9]{64}$/.test(p.tlsCa)), 'Invalid TLS CA digest');
  check(typeof p.ocr === 'boolean' && typeof p.pwsh === 'boolean','Expected dependency switches');
  const pool = boundedInt(p.bufferMiB, 32, 32768, 'buffer pool');
  boundedInt(p.connections, 10, 500, 'connection count');
  boundedInt(p.pool,1,Math.min(100,Number(p.connections) - 5),'connection pool');
  boundedInt(p.readySeconds, 15, 600, 'startup budget');
  boundedInt(p.drainSeconds, 10, 180, 'shutdown budget');
  boundedInt(p.maxGiB, 1, 1024, 'backup size');
  boundedInt(p.maxFiles, 512, 200000, 'asset count');
  boundedInt(p.maxTables, 1, 2048, 'table count');
  check(!p.components.includes('java') || ram * 1024 >= heap + pool + 384, 'Insufficient native memory allowance');
  return p as unknown as Policy;
}

export function hostName(name: unknown) {
  check(typeof name === 'string' && name.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(name),
    'Use a bare approved DNS name / 只允许已核准的域名');
  return name;
}
export function stationOf(raw: unknown, policy: Policy): Station {
  const site = record(raw, ['siteId', 'javaPort', 'mysqlPort', 'pythonPort', 'printPort',
    'backupMinutes', 'javaName', 'pythonName']);
  slug(site.siteId);
  const java = policy.components.includes('java'), python = policy.components.includes('python');
  const ports = new Set<number>();
  for (const [key, enabled] of Object.entries({ javaPort: java, mysqlPort: java, pythonPort: python, printPort: policy.print })) {
    if (!enabled) { check(site[key] === null, 'Unused ports must be null'); continue; }
    const port = boundedInt(site[key], 1024, 65535, key);
    check(!ports.has(port), 'Duplicate component ports / 端口重复');
    ports.add(port);
  }
  boundedInt(site.backupMinutes, 15, 10080, 'backup interval');
  if (site.javaName !== null) check(java && hostName(site.javaName), 'Unexpected Java gateway');
  if (site.pythonName !== null) check(python && hostName(site.pythonName), 'Unexpected Python gateway');
  check(site.javaName === null || site.javaName !== site.pythonName, 'Use different gateway host names');
  return site as unknown as Station;
}
export function portsOf(site: Station) {
  return [site.javaPort, site.mysqlPort, site.pythonPort, site.printPort].filter((x): x is number => x !== null);
}
export const policyPath = join(payload, 'suite.json');
export const isSuite = () => existsSync(policyPath);
export const suiteActive = join(home, 'suite-active.json');
export const suiteJournal = join(home, 'suite-step.json');
export const suiteSession = join(home, 'suite-session.json');
export const slotsRoot = join(home, 'slots');
export function loadSuite(): Suite {
  check(process.platform === 'win32' && process.arch === 'x64', 'Windows x64 suite required');
  check(isSuite(), 'A signed private suite is required / 请使用已签名的离线项目包');
  directory(runtime);
  directory(payload);
  if (existsSync(home)) directory(home);
  const checksum = verifyPayload(runtime);
  const p = policyOf(readJson(policyPath));
  const site = stationOf(readJson(existsSync(join(root,'suite.site.json')) ?
    join(root,'suite.site.json') : join(payload,'site.example.json')), p);
  const key = digest(JSON.stringify([checksum, site]));
  const java = p.components.includes('java');
  const required = ['release.pub', ...(java ? ['java/bin/java.exe','mysql/bin/mysql.exe','mysql/bin/mysqld.exe',
    'mysql/bin/mysqldump.exe','flyway/SchemaTask.class'] : []),
    ...(p.components.includes('python') ? ['python/python.exe'] : []),
    ...(p.ocr ? ['ocr/python.exe'] : []), ...(p.pwsh ? ['pwsh/pwsh.exe'] : [])];
  for (const f of required) check(lstatSync(join(payload, f)).isFile(), 'Missing suite runtime: ' + f);
  const plan: Plan = {
    key, site: { httpPort: site.javaPort ?? site.pythonPort!, mysqlPort: site.mysqlPort ?? 0, siteId: site.siteId,
      backupMinutes: site.backupMinutes },
    project: { id: p.id, version: '0.0.0', healthPath: '/api/v1/ops/ready', minLogicalCpu: p.cpu,
      minAvailableGiB: p.freeGiB, minFreeGiB: p.diskGiB, minBuild: p.build, maxHeapMiB: p.heapMiB },
    databaseTuning: { bufferMiB: p.bufferMiB, connections: p.connections }
  };
  return { policy: p, site, key, plan };
}
