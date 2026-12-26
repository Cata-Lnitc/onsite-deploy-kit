import { execFile } from 'node:child_process';
import { cpus, freemem, machine, totalmem } from 'node:os';
import { win32 } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { WindowsAdapter, InspectionOptions, Snapshot } from '../model.ts';

const run = promisify(execFile);
const collector = fileURLToPath(new URL('../../runtime/WindowsInventory.exe', import.meta.url));

interface Inventory extends Pick<Snapshot, 'volumes' | 'disks' | 'controllers' | 'network' |
  'services' | 'diskShares' | 'occupiedPorts' | 'runtimeHints' | 'activeFamilies' | 'unavailable'> {
  host: Omit<Snapshot['host'], 'architecture'>;
  cpu: Pick<Snapshot['cpu'], 'sockets' | 'cores' | 'virtualizationFirmware'>;
  modules: Snapshot['memory']['modules'];
}

async function inventory(options: InspectionOptions): Promise<Inventory> {
  const windowsRoot = process.env.SystemRoot;
  if (!windowsRoot || !/^[a-z]:\\/i.test(windowsRoot) || !/^[a-z]:\\/i.test(options.output)) {
    throw new Error('A local Windows path is required / 请使用本地 Windows 路径');
  }
  const system = win32.join(windowsRoot, 'System32');
  const args = [options.output.slice(0, 2).toUpperCase(), options.requirements.freeTcpPorts.join(','), String(process.pid)];
  try {
    const { stdout } = await run(collector, args, {
      cwd: system,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60_000,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        SystemRoot: windowsRoot, windir: windowsRoot, SystemDrive: windowsRoot.slice(0, 2),
        PATH: system
      }
    });
    const data: Inventory = JSON.parse(stdout);
    if (!Array.isArray(data.unavailable) || !Array.isArray(data.volumes) ||
        !(data.occupiedPorts === null || Array.isArray(data.occupiedPorts))) {
      throw new Error('Unexpected result');
    }
    return data;
  } catch (error) {
    const failure = error as { code?: number; killed?: boolean };
    if (failure.code === 12) {
      throw new Error('Select a local fixed or removable drive / 请将报告写入本地固定盘或移动盘');
    }
    if (failure.killed) throw new Error('Inventory timed out / 本机采集超时');
    throw new Error('Local collection failed. Check runtime/WindowsInventory.exe and .NET Framework 4.x. / 请核对本地采集器与 .NET Framework 4.x。');
  }
}

function ticks() {
  const items = cpus();
  const idle = items.reduce((sum, item) => sum + item.times.idle, 0);
  const total = items.reduce((sum, item) =>
    sum + item.times.user + item.times.nice + item.times.sys + item.times.idle + item.times.irq, 0);
  return { total, idle, count: items.length };
}

async function sampleCpu() {
  const start = performance.now();
  const samples: number[] = [];
  let before = ticks();
  for (let i = 0; i < 3; i++) {
    await delay(1000);
    const after = ticks();
    const elapsed = after.total - before.total;
    const idle = after.idle - before.idle;
    if (before.count === after.count && elapsed > 0 && idle >= 0 && idle <= elapsed) {
      samples.push(Math.round(1000 * (1 - idle / elapsed)) / 10);
    }
    before = after;
  }
  return { samples, intervalMs: Math.round(performance.now() - start) };
}

export const windows: WindowsAdapter = {
  platform: 'win32',
  async collect(options) {
    const startedAt = new Date().toISOString();
    const hardware = await inventory(options);
    // Sampling after the WMI process exits avoids measuring its startup cost.
    const load = await sampleCpu();
    const { host, cpu, modules, ...rest } = hardware;
    const processors = cpus();
    return {
      startedAt, finishedAt: new Date().toISOString(),
      host: { ...host, architecture: machine() },
      cpu: {
        ...cpu, ...load, logical: processors.length,
        models: [...new Set(processors.map(p => p.model.trim()))]
      },
      memory: { totalBytes: totalmem(), availableBytes: freemem(), modules },
      ...rest
    };
  }
};
