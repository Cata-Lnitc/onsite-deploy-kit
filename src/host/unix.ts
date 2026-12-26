import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, statfsSync, writeFileSync } from 'node:fs';
import { arch, availableParallelism, freemem, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import metadata from '../../package.json' with { type: 'json' };
import { directory } from '../core/files.ts';
import { baseline, positive, UsageError } from '../options.ts';
import type { Capture, HostAdapter } from '../model.ts';

type Unix = 'linux' | 'darwin';
interface ProbeOptions {
  output: string;
  ports: number[];
}
interface Summary extends Capture {
  platform: Unix;
  kernel: string;
  arch: string;
  cpus: number;
  total: number;
  available: number;
  free: number;
  listening: number[] | null;
}

export function parseLinuxListeners(text: string) {
  const ports = new Set<number>();
  if (!text.includes('local_address')) throw new Error('Unexpected kernel listener table');
  for (const line of text.trim().split('\n').slice(1)) {
    const columns = line.trim().split(/\s+/);
    if (columns[3] !== '0A') continue;
    const hex = columns[1]?.split(':')[1];
    if (!hex || !/^[a-fA-F0-9]{4}$/.test(hex)) throw new Error('Unexpected kernel port');
    ports.add(parseInt(hex, 16));
  }
  return ports;
}

export function parseDarwinListeners(text: string) {
  if (!/Active Internet|Proto\s+Recv-Q/.test(text)) throw new Error('Unexpected netstat format');
  const ports = new Set<number>();
  for (const line of text.split('\n')) {
    if (!/^tcp\S*\s/.test(line.trim()) || !line.includes('LISTEN')) continue;
    const port = line.trim().split(/\s+/)[3]?.match(/\.(\d+)$/)?.[1];
    if (!port) throw new Error('Unexpected netstat entry');
    ports.add(Number(port));
  }
  return ports;
}

export function unixListeners(platform: Unix, requested: number[]) {
  if (platform !== process.platform) throw new Error('Target must be the local machine');
  if (platform === 'linux') {
    const found = parseLinuxListeners(readFileSync('/proc/net/tcp', 'utf8'));
    if (existsSync('/proc/net/tcp6')) {
      for (const port of parseLinuxListeners(readFileSync('/proc/net/tcp6', 'utf8'))) found.add(port);
    }
    return requested.filter(port => found.has(port));
  }
  const text = execFileSync('/usr/sbin/netstat', ['-an', '-p', 'tcp'], {
    env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' }, encoding: 'utf8', timeout: 8000, maxBuffer: 4 * 1024 * 1024
  });
  const found = parseDarwinListeners(text);
  return requested.filter(port => found.has(port));
}

export function unixAdapter(platform: Unix): HostAdapter<Unix, ProbeOptions, Summary> {
  return {
    platform,
    async collect({ output, ports }) {
      if (process.platform !== platform) throw new Error('Local host required');
      const startedAt = new Date().toISOString();
      let path = output;
      while (!existsSync(path) && path !== dirname(path)) path = dirname(path);
      directory(path);
      const disk = statfsSync(path);
      const unavailable: string[] = [];
      let available = freemem();
      if (platform === 'linux') {
        const kb = /^MemAvailable:\s+(\d+) kB/m.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1];
        if (kb) available = Number(kb) * 1024;
      }
      let listening: number[] | null = null;
      try { listening = unixListeners(platform, ports); } catch { unavailable.push('listeners'); }
      return {
        platform, kernel: release(), arch: arch(), cpus: availableParallelism(),
        total: totalmem(), available, free: disk.bavail * disk.bsize, listening,
        startedAt, finishedAt: new Date().toISOString(), unavailable
      };
    }
  };
}

export async function inspectUnix(adapter: ReturnType<typeof unixAdapter>, args: string[]) {
  const options = Object.fromEntries(['min-cpu', 'min-memory', 'min-disk', 'ports', 'out'].map(k => [k, { type: 'string' as const }]));
  const { values, tokens } = parseArgs({ args, strict: true, options, tokens: true });
  const names = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (new Set(names).size !== names.length) throw new UsageError('Duplicate option');
  const output = resolve(String(values.out ?? 'reports'));
  const parts = String(values.ports ?? baseline.freeTcpPorts.join(',')).split(',');
  if (parts.length > 32) throw new UsageError('Maximum 32 ports');
  const ports = [...new Set(parts.map(p => positive(p, 'ports', 65535)))];
  const floors = {
    cpu: positive(String(values['min-cpu'] ?? baseline.minLogicalCpu), 'min-cpu'),
    memory: positive(String(values['min-memory'] ?? baseline.minAvailableGiB), 'min-memory', undefined, true),
    disk: positive(String(values['min-disk'] ?? baseline.minFreeGiB), 'min-disk', undefined, true)
  };
  const host = await adapter.collect({ output, ports });
  const blocked = host.cpus < floors.cpu || host.available < floors.memory * 2 ** 30 ||
    host.free < floors.disk * 2 ** 30 || !!host.listening?.length;
  const decision = blocked ? 'BLOCK' : host.unavailable.length ? 'REVIEW' : 'PASS';
  const lines = (zh: boolean) => [
    'Onsite Deploy Kit ' + metadata.version + ' · ' + decision, host.startedAt,
    [host.platform, host.kernel, host.arch].join(' '),
    (zh ? '并行度 ' : 'Parallel CPUs ') + host.cpus + ' / ' + floors.cpu,
    (zh ? '可用内存估计 GiB ' : 'Estimated available memory GiB ') + (host.available / 2 ** 30).toFixed(2) + ' / ' + floors.memory,
    (zh ? '可用磁盘 GiB ' : 'Free storage GiB ') + (host.free / 2 ** 30).toFixed(2) + ' / ' + floors.disk,
    (zh ? '目标端口 ' : 'Requested ports ') + ports.join(', '),
    (zh ? '占用 ' : 'Listening ') + (host.listening === null ? '?' : host.listening.join(', ') || '—'),
    blocked ? (zh ? '保留现有服务，核对资源下限或另选端口。' : 'Preserve services. Review resource floors or choose other ports.') :
      (zh ? '请复核平台依赖、主机角色、监听权限及备份容量。' : 'Review prerequisites, roles, binding permissions and backup capacity.')
  ].join('\n') + '\n';
  mkdirSync(output, { recursive: true, mode: 0o700 });
  directory(output);
  const tmp = mkdtempSync(join(output, '.partial-'));
  const target = join(output, 'inspection-' + host.startedAt.replaceAll(':', '-') + '-' + tmp.slice(-6));
  writeFileSync(join(tmp, 'inspection.json'), JSON.stringify({ toolVersion: metadata.version, host, floors, ports, decision }, null, 2) + '\n');
  writeFileSync(join(tmp, 'report.zh-CN.txt'), lines(true));
  writeFileSync(join(tmp, 'report.en.txt'), lines(false));
  renameSync(tmp, target);
  console.log(decision + ' ' + target);
  return blocked ? 3 : host.unavailable.length ? 2 : 0;
}
