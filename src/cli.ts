import { version } from 'node:process';
import metadata from '../package.json' with { type: 'json' };
import { diagnostics } from './diagnostics.ts';
import { assess, exitCodes } from './assess.ts';
import { verifyMedia } from './core/media.ts';
import { root } from './deploy/project.ts';
import { inspectUnix } from './host/unix.ts';
import { hostAdapter } from './host/index.ts';
import type { Inspection } from './model.ts';
import { help, parseOptions, UsageError } from './options.ts';
import { commands, deployment } from './deploy/commands.ts';
import { transferCommands, transferPoint } from './deploy/transfer.ts';
import { save } from './output.ts';

async function main(args: string[]) {
  if (args.length === 1 && args[0] === '--version') {
    console.log(`Onsite Deploy Kit ${metadata.version} (Node.js ${version})`);
    return 0;
  }
  if (args.length === 0 || args[0] === '--help' || (args[0] === 'inspect' && args[1] === '--help')) {
    console.log(help);
    return 0;
  }
  if (args[0] === 'verify' && (args.length === 1 || (args[1] === '--strict' && args.length === 2))) {
    const result = verifyMedia(root, args[1] ? 'strict' : 'listed')!;
    console.log('Verified files / 文件校验通过 ' + result.count + (result.signed ? ' · signed inventory' : ' · integrity only'));
    return 0;
  }
  const operation = args[0] === 'node-app' || args[0] === 'suite' ? args[1] : args[0];
  if (operation && !['stop', 'status', 'diagnostics', 'points'].includes(operation)) verifyMedia(root, 'launch');
  if (args[0] === 'console') {
    const { consoleCommand } = await import('./console/server.ts');
    return consoleCommand(args.slice(1));
  }
  if (args[0] === 'suite') {
    const { suiteCommand } = await import('./suite/commands.ts');
    return suiteCommand(args.slice(1));
  }
  if (args.length === 1 && args[0] === 'diagnostics') return diagnostics('java');
  if (args.length === 2 && args[0] === 'node-app' && args[1] === 'diagnostics') return diagnostics('node');
  if (args[0] === 'node-app') {
    const { nodeCommand } = await import('./portable/commands.ts');
    return nodeCommand(args.slice(1));
  }
  if (args[0] && transferCommands.includes(args[0])) return transferPoint(args[0], args.slice(1));
  if (args[0] && commands.includes(args[0])) return deployment(args[0], args.slice(1));
  if (args[0] !== 'inspect') throw new UsageError('Unknown command / 命令无效');
  const adapter = hostAdapter(process.platform);
  if (adapter.platform !== 'win32') return inspectUnix(adapter, args.slice(1));
  const options = parseOptions(args.slice(1));
  const snapshot = await adapter.collect(options);
  const report: Inspection = {
    schemaVersion: 1, toolVersion: metadata.version,
    requirements: options.requirements, snapshot,
    ...assess(snapshot, options.requirements)
  };
  const output = save(options.output, report);
  console.log(`${report.verdict.toUpperCase()} | ${metadata.name} ${metadata.version}`);
  console.log(output);
  return exitCodes[report.verdict];
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Command failed / 命令执行失败');
  if (error instanceof UsageError) console.error(help);
  process.exitCode = 1;
}
