// Build on a trusted Windows x64 workstation. All inputs are explicit local distributions.
import { assertLocalDirectory, parseProject, readJson } from '../src/deploy/project.ts';
import { inventory } from '../src/deploy/integrity.ts';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = join(root, 'runtime');
const stack = join(runtime, 'stack');
const build = join(runtime, 'building');
const output = join(build, 'stack');
const app = join(output, 'app');
const mysql = join(output, 'mysql');
const project = process.argv[2] ? resolve(process.argv[2]) : null;
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 required');
if (existsSync(stack) || existsSync(build) || ['.onsite', '.onsite-node', 'COMPONENTS.json'].some(f => existsSync(join(root, f)))) throw new Error('Use a clean build directory. Existing artifacts are protected.');

function source(key) {
  const value = process.env[key];
  if (!value || !isAbsolute(value) || !/^[A-Za-z]:[\\/]/.test(value)) throw new Error('Local path required: ' + key);
  return value;
}
if (process.argv.length > 3) throw new Error('Expected at most one project directory');
const jdk = source('ODK_JDK_HOME');
const server = source('ODK_MYSQL_HOME');
const vue = project ? null : source('ODK_VUE_HOME');
const driver = project ? null : source('ODK_JDBC_JAR');
const publicKey = source('ODK_PUBLIC_KEY');

if (project) {
  assertLocalDirectory(project);
  parseProject(readJson(join(project, 'project.json')));
}
for (const directory of [jdk, server, vue]) if (directory) assertLocalDirectory(directory);

function copy(from, to) {
  const stat = lstatSync(from);
  if (stat.isDirectory()) {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) {
      if (name.startsWith('.') || /\.(?:key|pem|pfx|cnf|env|log|map|ini|bak|zip|sql|ts)$/i.test(name)) {
        throw new Error('Remove private files and source maps from distribution inputs: ' + name);
      }
      copy(join(from, name), join(to, name));
    }
  } else if (stat.isFile()) copyFileSync(from, to);
  else throw new Error('Links are not supported: ' + from);
}

for (const dir of [app, join(app, 'web'), join(mysql, 'bin'), join(mysql, 'share'), join(mysql, 'lib', 'plugin')]) {
  mkdirSync(dir, { recursive: true });
}

function javaTool(name, args) {
  execFileSync(join(jdk, 'bin', name + '.exe'), [
    '-J-Xmx256m', '-J-XX:ActiveProcessorCount=1', '-J-XX:+UseSerialGC', ...args
  ], { cwd: build, windowsHide: true, stdio: 'inherit', env: {
    SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32'),
    TMP: build, TEMP: build, JAVA_HOME: jdk
  } });
}

copy(publicKey, join(output, 'release.pub'));
if (project) {
  for (const file of ['web', 'project.json', 'app.jar', 'schema.sql']) copy(join(project, file), join(app, file));
} else {
  const demo = join(root, 'examples', 'field-desk');
  parseProject(readJson(join(demo, 'project.json')));
  for (const file of ['project.json', 'web', 'schema.sql']) copy(join(demo, file), join(app, file));
  copy(join(vue, 'dist', 'vue.runtime.global.prod.js'), join(app, 'web', 'vue.js'));
  copy(join(vue, 'LICENSE'), join(app, 'VUE-LICENSE.txt'));
  copy(driver, join(app, 'mysql-connector-j.jar'));
  mkdirSync(join(build, 'classes'));
  javaTool('javac', ['--release', '21', '-encoding', 'UTF-8', '-d', 'classes', join(demo, 'FieldDesk.java')]);
  writeFileSync(join(build, 'MANIFEST.MF'), 'Manifest-Version: 1.0\r\nMain-Class: FieldDesk\r\nClass-Path: mysql-connector-j.jar\r\n\r\n');
  javaTool('jar', ['--create', '--file', join(app, 'app.jar'), '--manifest', 'MANIFEST.MF', '-C', 'classes', '.']);
}
javaTool('jlink', ['--add-modules', 'java.se,jdk.httpserver,jdk.crypto.ec,jdk.charsets,jdk.unsupported,jdk.management,jdk.zipfs',
  '--strip-debug', '--no-header-files', '--no-man-pages', '--output', join(output, 'java')]);

for (const file of ['LICENSE', 'README', 'share/english', 'share/charsets', 'lib/private', 'lib/plugin/component_reference_cache.dll']) copy(join(server, file), join(mysql, file));
for (const file of readdirSync(join(server, 'bin'))) {
  if (/^(mysql|mysqld|mysqldump)\.exe$/i.test(file) || (/\.dll$/i.test(file) && !file.includes('debug'))) {
    copy(join(server, 'bin', file), join(mysql, 'bin', file));
  }
}
renameSync(output, stack);
copy(process.execPath, join(runtime, 'node.exe'));
copy(join(process.execPath, '..', 'LICENSE'), join(runtime, 'NODE-LICENSE.txt'));
writeFileSync(join(runtime, 'payload.sha256'), inventory(runtime), { flag: 'wx' });
console.log('Offline runtime built. Review runtime/stack before packaging.');
