import { resolve } from 'node:path';
import { sources, nodeProject, writeBundle } from './release-files.mjs';

const args = process.argv.slice(2);
if (!['linux', 'darwin'].includes(process.platform) || !['arm64', 'x64'].includes(process.arch) ||
    Number(process.versions.node.split('.')[0]) !== 24 || !process.env.ODK_NODE_LICENSE || args.length > 1) {
  throw new Error('Use Node 24 on Linux/macOS, set ODK_NODE_LICENSE and optionally supply a local Node app directory');
}
const inputs = sources(false, false);
inputs.set('runtime/node', process.execPath);
inputs.set('runtime/NODE-LICENSE.txt', resolve(process.env.ODK_NODE_LICENSE));
if (args[0]) nodeProject(inputs, resolve(args[0]));
const suffix = process.platform + '-' + process.arch + (args[0] ? '-private' : '-tools');
console.log('Native build host. Review runtime linkage and licenses before distributing the signed result.');
writeBundle(inputs, suffix, { java: false, sqlite: process.versions.sqlite, customNode: !!args[0] }, false);
