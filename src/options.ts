import { parseArgs } from 'node:util';
import { win32 } from 'node:path';
import type { InspectionOptions, Requirements } from './model.ts';

// An editable screening baseline. It does not establish a vendor support matrix.
export const baseline: Requirements = {
  minLogicalCpu: 2,
  minAvailableGiB: 2,
  minFreeGiB: 20,
  minBuild: 17763,
  targetDrive: null,
  freeTcpPorts: [8080]
};

export class UsageError extends Error {}

export function positive(raw: string, name: string, max = Number.MAX_SAFE_INTEGER, fractional = false) {
  const pattern = fractional ? /^\d+(?:\.\d{1,3})?$/ : /^\d+$/;
  const value = Number(raw);
  if (!pattern.test(raw) || value <= 0 || value > max) {
    throw new UsageError(`Invalid --${name} / 参数无效`);
  }
  return value;
}

export function parseOptions(args: string[]): InspectionOptions {
  const flags = ['min-cpu', 'min-memory', 'min-disk', 'min-build', 'drive', 'ports', 'out'];
  const options = Object.fromEntries(flags.map(name => [name, { type: 'string' as const }]));
  let parsed;
  try {
    parsed = parseArgs({ args, options, strict: true, tokens: true });
  } catch {
    throw new UsageError('Unknown or incomplete option / 参数未知或缺失');
  }
  const names = parsed.tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (new Set(names).size !== names.length) {
    throw new UsageError('Duplicate option / 参数重复');
  }
  const values = parsed.values as Record<string, string | undefined>;
  const drive = values.drive?.toUpperCase();
  if (drive !== undefined && !/^[A-Z]:?$/.test(drive)) {
    throw new UsageError('Use a drive letter such as D / 请指定本机盘符，例如 D');
  }
  const ports = values.ports?.split(',') ?? baseline.freeTcpPorts.map(String);
  if (ports.length > 32) throw new UsageError('Maximum 32 TCP ports / 最多 32 个 TCP 端口');
  const output = values.out ?? 'reports';
  if (!output || /^[\\/]/.test(output) || /^[a-z]:(?![\\/])/i.test(output)) {
    throw new UsageError('Use a local output folder / 仅允许本地输出目录');
  }
  return {
    output: win32.resolve(output),
    requirements: {
      minLogicalCpu: positive(values['min-cpu'] ?? String(baseline.minLogicalCpu), 'min-cpu'),
      minAvailableGiB: positive(values['min-memory'] ?? String(baseline.minAvailableGiB), 'min-memory', undefined, true),
      minFreeGiB: positive(values['min-disk'] ?? String(baseline.minFreeGiB), 'min-disk', undefined, true),
      minBuild: positive(values['min-build'] ?? String(baseline.minBuild), 'min-build'),
      targetDrive: drive ? drive[0] + ':' : null,
      freeTcpPorts: [...new Set(ports.map(p => positive(p, 'ports', 65535)))]
    }
  };
}

export const help = `Onsite Deploy Kit • Windows x64
  node src/cli.ts console [--no-open]      本机控制台 / local console
  node src/cli.ts suite plan | deploy | start | status | stop | backup | points
  node src/cli.ts suite restore-check --point ID
  node src/cli.ts suite restore --point ID --yes
  node src/cli.ts suite upgrade | rollback | resume [--yes]
  node src/cli.ts suite seed-info | seed --expect HASH --yes
  node src/cli.ts suite receiver-init --yes
  node src/cli.ts suite export-point --point ID --expect RECEIVER_SHA256
  node src/cli.ts suite import-point --point ID --expect PACKAGE_SHA256 --yes
  node src/cli.ts suite network-plan [--format caddy|dns|hosts|rollback] [--bind IP] [--port PORT] [--previous IP]
  node src/cli.ts suite service-plan | diagnostics
  node src/cli.ts suite agent list | once | resolve --device ID [--job ID]

Classic Java / MySQL (Windows x64)

  node src/cli.ts verify [--strict]  介质清单 / verify extracted files
  node src/cli.ts plan            预检 / preview local deployment
  node src/cli.ts deploy [--yes]  首次安装并启动 / install and start
  node src/cli.ts start           启动已有实例 / start existing data
  node src/cli.ts status          查看实例 / show state
  node src/cli.ts stop            停止并保留数据 / stop and preserve data

  node src/cli.ts plan --for upgrade       预览变更 / preview a change
  node src/cli.ts apply --for upgrade --expect HASH --yes
  node src/cli.ts upgrade | rollback | resume | backup | points
  node src/cli.ts restore-check [--point ID]
  node src/cli.ts restore --point ID --confirm ID
  node src/cli.ts receiver-init --yes       创建或核对接收端密钥 / enroll receiver
  node src/cli.ts export-point --point ID --expect RECEIVER_SHA256
  node src/cli.ts import-point --point ID --expect TRANSFER_SHA256
  node src/cli.ts service-plan              生成配置 / print service instructions

Node.js / SQLite (Windows, Linux, macOS)

  node src/cli.ts node-app plan | deploy [--yes] | start | stop | status | serve
  node src/cli.ts node-app backup [--yes] | points | restore-check [--point ID]
  node src/cli.ts node-app restore --point ID --confirm ID
  node src/cli.ts node-app service-plan

  node src/cli.ts [node-app] diagnostics    脱敏状态 JSON / filtered diagnostic JSON

只读检测 / Local read-only inspection

  node src/cli.ts inspect [options]
  --drive D          Windows 卷 / Windows volume (default: system)
  --min-cpu N        逻辑处理器 / logical CPUs (${baseline.minLogicalCpu})
  --min-memory GiB   可用内存 / available RAM (${baseline.minAvailableGiB})
  --min-disk GiB     可用磁盘 / free storage (${baseline.minFreeGiB})
  --min-build N      Windows build 下限 / minimum build (${baseline.minBuild})
  --ports N,N        需要空闲的 TCP 端口 / required free TCP ports (${baseline.freeTcpPorts.join(',')})
  --out FOLDER       本地输出目录 / local output directory (reports)

  0 候选 / candidate   1 错误 / error   2 待核 / review   3 阻断 / blocked`;
