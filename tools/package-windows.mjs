import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { files } from '../src/core/files.ts';
import { bounded, fingerprint } from '../src/core/signature.ts';
import { digestFile, verifyPayload } from '../src/deploy/integrity.ts';
import { getPlan, runtime } from '../src/deploy/project.ts';
import { loadSuite } from '../src/suite/config.ts';
import { edition, incoming as suiteUpdates, readRelease, verifyLineage, canRead } from '../src/suite/release.ts';
import { incoming, signedRelease } from '../src/deploy/releases.ts';
import { sources, nodeProject, writeBundle } from './release-files.mjs';

const args = process.argv.slice(2);
const tools = args[0] === '--tools';
const suite = args[0] === '--suite';
if (process.platform !== 'win32' || process.arch !== 'x64' || Number(process.versions.node.split('.')[0]) !== 24 ||
    !(args.length === 0 || (tools || suite) && args.length === 1 || args.length === 2 && args[0] === '--node-project' && args[1])) {
  throw new Error('Node.js 24 Windows x64. Use no arguments for Java, --suite for a sealed private stack, --tools for generic tools or --node-project DIR for a private Node build.');
}
const java = args.length === 0;
const inputs = sources(true, java || suite);
const pins = new Map();
const pub = bounded(process.env.ODK_PUBLIC_KEY, 1024);
const identity = fingerprint(pub);
inputs.set('keys/release.pub', process.env.ODK_PUBLIC_KEY);
pins.set('keys/release.pub', digestFile(process.env.ODK_PUBLIC_KEY));
const info = { java, suite, sqlite: process.versions.sqlite, publisherSpki: identity, customNode: !!args[1] };
for (const helper of ['WindowsInventory', 'InstanceHost', 'ServiceHost', 'PrintHost']) {
  inputs.set('runtime/' + helper + '.exe', join(runtime, helper + '.exe'));
}
if (java || suite) {
  const selected = suite ? loadSuite() : null;
  const plan = selected?.plan ?? getPlan();
  if (fingerprint(bounded(join(runtime, 'stack', 'release.pub'), 1024)) !== identity) throw new Error('Unexpected stack publisher');
  const checksum = verifyPayload(runtime);
  if (digestFile(join(runtime, 'node.exe')) !== digestFile(process.execPath)) throw new Error('Run the packager with the original Node distribution');
  inputs.set('runtime/payload.sha256', join(runtime, 'payload.sha256'));
  inputs.set('runtime/NODE-LICENSE.txt', join(runtime, 'NODE-LICENSE.txt'));
  pins.set('runtime/payload.sha256', checksum);
  for (const row of readFileSync(join(runtime, 'payload.sha256'), 'utf8').trimEnd().split('\n')) {
    const file = row.slice(66);
    if (!/^(?:stack\/|(?:node|InstanceHost|WindowsInventory)\.exe$)/.test(file)) throw new Error('Unexpected payload path');
    inputs.set('runtime/' + file, join(runtime, file));
    pins.set('runtime/' + file, row.slice(0, 64));
  }
  info.app = plan.project.id;
  info.appVersion = plan.project.version;
  info.payloadSha256 = checksum;
  if (selected) {
    const base = edition(selected);
    info.appVersion = base.version;
    info.components = selected.policy.components;
    info.java = selected.policy.components.includes('java');
    const station = join(runtime,'stack','site.example.json');
    inputs.set('suite.site.example.json',station);
    pins.set('suite.site.example.json',digestFile(station));
    if (existsSync(suiteUpdates)) {
      const update = readRelease(selected,suiteUpdates);
      if (update.from !== base.version) throw new Error('The example update must directly follow the base version');
      verifyLineage(base,update);
      canRead(base,update);
      info.update = update.hash;
      for (const name of files(suiteUpdates)) {
        inputs.set('updates/suite/' + name,join(suiteUpdates,name));
        pins.set('updates/suite/' + name,digestFile(join(suiteUpdates,name)));
      }
    }
  } else if (existsSync(incoming)) {
    info.update = signedRelease(plan).id;
    for (const name of files(incoming)) {
      inputs.set('updates/next/' + name, join(incoming, name));
      pins.set('updates/next/' + name, digestFile(join(incoming, name)));
    }
  }
} else {
  inputs.set('runtime/node.exe', process.execPath);
  inputs.set('runtime/NODE-LICENSE.txt', process.env.ODK_NODE_LICENSE ?? join(dirname(process.execPath), 'LICENSE'));
  if (args[1]) nodeProject(inputs, resolve(args[1]));
}
writeBundle(inputs, tools ? 'windows-tools' : suite ? 'windows-suite' : java ? 'win-x64' : 'win-x64-private', info, true, pins);
