import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { duplicateTree, treeHashList, files } from '../src/core/files.ts';
import { digest } from '../src/deploy/integrity.ts';
import { application, assertLocalDirectory, getPlan, parseProject, readJson, record, root } from '../src/deploy/project.ts';
import { signedRelease } from '../src/deploy/releases.ts';
import { signBytes } from './signing.mjs';

const plan = getPlan();
const external = process.argv.length > 2;
if (external && process.argv.length !== 4) throw new Error('Supply a compiled app directory and a change descriptor');
if (!external && plan.project.id !== 'field-desk') throw new Error('Only the sample has a built-in update recipe');
const dir = external ? resolve(process.argv[2]) : application;
assertLocalDirectory(dir);
const allowed = ['app.jar', 'project.json', 'mysql-connector-j.jar', 'VUE-LICENSE.txt', 'schema.sql'];
if (files(dir).some(f => !allowed.includes(f) && !f.startsWith('web/') ||
    /(?:^|\/)\.|[.](?:env|ini|pem|key|cnf|pfx|log|zip|map|bak|ts)$/i.test(f))) throw new Error('Review all application distribution inputs');
const recipe = external ? readJson(resolve(process.argv[3])) : readJson(join(root, 'examples', 'field-desk', 'change.json'));
record(recipe, ['from', 'fromRevision', 'previousCompatible', 'change']);
const output = join(root, 'updates', 'next');
if (existsSync(output)) throw new Error('An update already exists. Use a clean build workspace');
mkdirSync(output, { recursive: true });
const target = join(output, 'app');
duplicateTree(dir, target);
const settings = join(target, 'project.json');
if (!external) {
  writeFileSync(settings, JSON.stringify({ ...plan.project, version: '1.1.0' }, null, 2) + '\n');
  writeFileSync(join(target, 'web', 'priority.enabled'), '1\n', { flag: 'wx' });
}
const project = parseProject(readJson(settings));
const manifest = { format: 1, ...recipe, tree: digest(treeHashList(target)), target: project.version };
const raw = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(join(output, 'manifest.json'), raw, { flag: 'wx' });
writeFileSync(join(output, 'manifest.sig'), signBytes(raw), { flag: 'wx' });
const checked = signedRelease(plan, output);
console.log('Verified application update ' + checked.from + ' -> ' + checked.project.version + ' ' + checked.id);
