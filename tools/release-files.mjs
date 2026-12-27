// Deliberately explicit. A new source file never enters an offline release by accident.
import { execFileSync } from 'node:child_process';
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import metadata from '../package.json' with { type: 'json' };
import { directory, files, safeRelative } from '../src/core/files.ts';
import { digestFile } from '../src/deploy/integrity.ts';
import { root } from '../src/deploy/project.ts';
import { signBytes } from './signing.mjs';

export const javaActions = ['Plan', 'Deploy', 'Start', 'Stop', 'Status', 'Points', 'Upgrade', 'Resume', 'Backup', 'Rollback', 'RestoreCheck', 'Restore'];
export const nodeActions = ['Plan', 'Deploy', 'Start', 'Stop', 'Status', 'Points', 'Backup', 'RestoreCheck', 'Restore'];
export const sourceFiles = [
  '.gitattributes', '.gitignore', '.github/ISSUE_TEMPLATE/bug_report.md', '.github/pull_request_template.md',
  'README.md', 'README.zh-CN.md', 'LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md', 'THIRD_PARTY.md',
  'site.example.json', 'node.site.example.json', 'keys/release.pub', 'Inspect.cmd', 'Verify.cmd', 'Console.cmd', 'tools/launch.cmd',
  'suite.site.example.json', 'src/suite/SchemaTask.java', 'src/suite/ocr_check.py',
  ...javaActions.map(name => name + '.cmd'), ...nodeActions.map(name => 'Node-' + name + '.cmd'),
  'onsite.sh', 'Node-Deploy.command', 'package.json', 'package-lock.json', 'tsconfig.json',
  ...['assess', 'cli', 'model', 'options', 'output', 'report', 'diagnostics'].map(file => `src/${file}.ts`),
  ...['InstanceHost', 'ServiceHost', 'PrintHost', 'WindowsInventory'].map(file => `src/host/${file}.cs`),
  ...['index', 'windows', 'service', 'unix'].map(file => `src/host/${file}.ts`),
  ...['envelope', 'files', 'signature', 'schedule', 'media'].map(file => `src/core/${file}.ts`),
  ...['actions', 'commands', 'contracts', 'database', 'integrity', 'maintenance', 'mysql-ops', 'points',
    'project', 'readiness', 'releases', 'session', 'transfer', 'worker'].map(file => `src/deploy/${file}.ts`),
  ...['commands', 'profile', 'server', 'storage', 'worker'].map(file => `src/portable/${file}.ts`),
  ...['agent','assets','change','chunks','commands','components','config','control','gateway','mysql','preflight',
    'printing','release','runtime','supervisor','transfer','vault'].map(file => `src/suite/${file}.ts`),
  ...['model.ts','server.ts','index.html','console.css','console.js','mark.svg'].map(file => 'src/console/' + file),
  ...['Workroom.java','libraries.json','suite.json','web/app.js','web/index.html','migrations/V1__tickets.sql','migrations/V2__notes.sql',
    'python/app.py','python/index.html','python/render.mjs'].map(file => 'examples/workshop/' + file),
  ...['FieldDesk.java', 'change.json', 'project.json', 'schema.sql', 'web/app.js', 'web/index.html', 'web/style.css']
    .map(file => 'examples/field-desk/' + file),
  ...['app.mjs', 'project.json', 'web/app.js', 'web/index.html', 'web/style.css', 'web/box.svg']
    .map(file => 'examples/parcel-board/' + file),
  ...['build-windows', 'build-stack', 'build-update', 'package-windows', 'package-node', 'signing', 'verify-release',
    'sign-archive', 'release-files', 'build-suite','python-runtime','windows-runtime','prepare-workshop'].map(file => 'tools/' + file + '.mjs'),
  ...['assess', 'deploy', 'options', 'recovery', 'portable', 'operations', 'suite','printing','console','chunks'].map(file => 'test/' + file + '.test.ts'),
  ...['en', 'zh-CN'].flatMap(lang =>
    ['architecture', 'deployment', 'recovery', 'roadmap', 'suite'].map(doc => `docs/${lang}/${doc}.md`))
].sort();

export function sources(windows, java) {
  const filtered = sourceFiles.filter(name =>
    (windows || !name.endsWith('.cmd')) && (java || !javaActions.some(action => name === action + '.cmd')));
  return new Map(filtered.map(name => [name, join(root, name)]));
}

export function nodeProject(inputs, path) {
  const list = files(path);
  if (!list.includes('app.mjs') || !list.includes('project.json') || list.some(file =>
      /(?:^|\/)(?:\.|node_modules\/)|\.(?:key|pem|pfx|cnf|env|log|map|ini|bak|zip|sqlite3?|db|dpapi|odk|odkx)$/i.test(file))) {
    throw new Error('Review local project distribution inputs');
  }
  for (const file of list) inputs.set('node-project/' + file, join(path, file));
}

export function writeBundle(inputs, suffix, info, signed, hashes = new Map()) {
  const windows = process.platform === 'win32';
  const name = `${metadata.name}-v${metadata.version}-${suffix}`;
  const output = join(root, 'dist');
  const folder = join(output, name);
  const archive = folder + (windows ? '.zip' : '.tar.gz');
  if (!/^[a-z0-9.-]+$/.test(name) || [folder, archive, archive + '.sha256', archive + '.sha256.sig'].some(p => existsSync(p))) {
    throw new Error('Unsafe name or existing release. Use a clean build workspace');
  }
  const seen = new Set();
  for (const [file, path] of inputs) {
    const key = safeRelative(file).toLowerCase();
    if (seen.has(key) || !lstatSync(path).isFile()) throw new Error('Expected unique regular files');
    seen.add(key);
    directory(dirname(path));
  }
  if (!existsSync(output)) mkdirSync(output);
  directory(output);
  mkdirSync(folder);
  const sums = [];
  for (const [relative, original] of inputs) {
    const file = join(folder, relative);
    mkdirSync(dirname(file), { recursive: true });
    copyFileSync(original, file, constants.COPYFILE_EXCL);
    if (!windows && ['runtime/node', 'onsite.sh', 'Node-Deploy.command'].includes(relative)) chmodSync(file, 0o755);
    const hash = digestFile(file);
    if (hashes.has(relative) && hash !== hashes.get(relative)) throw new Error('Changed input ' + relative);
    sums.push(hash + '  ' + relative);
  }
  const artifacts = { name: metadata.name, version: metadata.version, platform: process.platform,
    architecture: process.arch, node: process.version, nodeBinarySha256: digestFile(join(folder, windows ? 'runtime/node.exe' : 'runtime/node')),
    ...info };
  const entry = info.suite ? 'Console.cmd' : info.java ? 'Deploy.cmd' : windows ? 'Node-Deploy.cmd' : 'sh onsite.sh node-app deploy';
  const notice = [
    name, '', 'After verifying the archive and extracting to a private local folder, run ' + entry,
    '验签后完整解压至本机专用目录，首次部署使用 ' + entry,
    info.java || info.suite || info.customNode ? 'Private build. Keep offline. / 私有完整包，请勿公开。' :
      'Includes Node and SQLite. Java stack excluded. / 包含 Node 和 SQLite，未附 Java 运行栈。',
    ...(windows ? ['Console.cmd · 本机图形控制台 / Local console'] : []),
    'README.md · README.zh-CN.md', ''
  ].join('\n');
  for (const [relative, body] of [['COMPONENTS.json', JSON.stringify(artifacts, null, 2) + '\n'], ['START-HERE.txt', notice]]) {
    const file = join(folder, relative);
    writeFileSync(file, body, { flag: 'wx' });
    sums.push(digestFile(file) + '  ' + relative);
  }
  const inventory = Buffer.from(sums.join('\n') + '\n');
  writeFileSync(join(folder, 'SHA256SUMS.txt'), inventory, { flag: 'wx' });
  if (signed) writeFileSync(join(folder, 'SHA256SUMS.txt.sig'), signBytes(inventory), { flag: 'wx' });
  const tar = windows ? join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar';
  execFileSync(tar, windows ? ['-a', '-cf', archive, name] : ['-czf', archive, name], {
    cwd: output, windowsHide: true, stdio: 'inherit',
    env: windows ? { SystemRoot: process.env.SystemRoot, PATH: dirname(tar) } : { PATH: '/usr/bin:/bin', COPYFILE_DISABLE: '1' }
  });
  const line = Buffer.from(digestFile(archive) + '  ' + basename(archive) + '\n');
  writeFileSync(archive + '.sha256', line, { flag: 'wx' });
  if (signed) writeFileSync(archive + '.sha256.sig', signBytes(line), { flag: 'wx' });
  console.log(line.toString().trim() + (signed ? ' (signed)' : ' (pending signature)'));
}
