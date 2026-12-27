// Offline inputs only. Run in a clean source checkout on the publisher workstation.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { directory, duplicateTree, files, treeHashList } from '../src/core/files.ts';
import libraries from '../examples/workshop/libraries.json' with { type:'json' };
import { digest, digestFile, inventory } from '../src/deploy/integrity.ts';
import { readJson, root, runtime } from '../src/deploy/project.ts';
import { check, policyOf, stationOf } from '../src/suite/config.ts';
import { verifyInput } from '../src/suite/release.ts';
import { buildJavaDatabase, compiler, copy } from './windows-runtime.mjs';
import { ocrWheels, pythonTree, webWheels } from './python-runtime.mjs';
import { signBytes } from './signing.mjs';

const [input,option] = process.argv.slice(2);
check(input && process.argv.length <= 4 && (!option || option === '--update'),
  'Use build-suite.mjs workshop|PROJECT_FOLDER [--update]');
check(process.platform === 'win32' && process.arch === 'x64' && process.versions.node.startsWith('24.'),
  'Node.js 24 Windows x64 required');
const demo = input === 'workshop';
const source = demo ? join(root,'examples','workshop') : resolve(input);
directory(source);
const update = option === '--update';
const build = join(runtime,update ? 'update-build' : 'suite-build');
const stack = join(build,'stack');
const target = update ? join(root,'updates','suite') : join(runtime,'stack');
const release = update ? join(build,'signed') : join(stack,'base');
const application = join(release,'application');
const policy = policyOf(readJson(join(source,'suite.json')));
const station = demo ? join(root,'suite.site.example.json') : join(source,'suite.site.example.json');
stationOf(readJson(station),policy);
check(!existsSync(build) && !existsSync(target) && !['.onsite','.onsite-node','COMPONENTS.json'].some(f=>existsSync(join(root,f))),
  'Existing distribution or build directory. Start with a clean checkout');
function local(name) {
  const value = process.env['ODK_' + name];
  check(value && isAbsolute(value) && /^[A-Za-z]:[\\/]/.test(value),'Local ODK_' + name + ' required');
  directory(value);
  return value;
}
function jars(input,output) {
  const list = files(input);
  check(list.length && list.every(n => /^[A-Za-z0-9_.-]+\.jar$/.test(n) && !/-(sources|tests|javadoc)\.jar$/.test(n)),
    'A reviewed flat directory of runtime JARs is required');
  duplicateTree(input,output);
  if (demo) {
    const role = basename(output)==='flyway'?'flyway':'spring';
    const expected = libraries.filter(lib=>lib.targets.includes(role));
    check(list.length===expected.length && expected.every(({artifact,sha256})=>
      list.includes(basename(artifact)) && digestFile(join(output,basename(artifact)))===sha256),
      'Workshop libraries differ from the reviewed local catalog');
  }
  return list;
}
function save(path,obj) {
  writeFileSync(path,JSON.stringify(obj,null,2) + '\n',{flag:'wx'});
}
function workshop() {
  const tool = compiler(local('JDK_HOME'),build);
  const java = join(application,'java');
  mkdirSync(java,{recursive:true});
  const libs = jars(local('DEMO_LIBS'),join(java,'lib'));
  const classes = join(build,'classes');
  mkdirSync(classes);
  tool('javac',['-encoding','UTF-8','-proc:none','-cp',join(java,'lib','*'),'-d',classes,join(source,'Workroom.java')]);
  const manifest = join(build,'MANIFEST.MF');
  const cp = 'Class-Path: ' + libs.map(f=>'lib/' + f).join(' ');
  writeFileSync(manifest,'Manifest-Version: 1.0\r\nMain-Class: lab.Workroom\r\n' +
    cp.match(/.{1,65}/g).join('\r\n ') + '\r\n\r\n');
  tool('jar',['--create','--file',join(java,'app.jar'),'--manifest',manifest,'-C',classes,'.']);
  duplicateTree(join(source,'web'),join(java,'web'));
  const vue = local('VUE_HOME');
  copy(join(vue,'dist','vue.runtime.global.prod.js'),join(java,'web','vue.js'));
  copy(join(vue,'LICENSE'),join(java,'web','VUE-LICENSE.txt'));
  duplicateTree(join(source,'python'),join(application,'python'));
  mkdirSync(join(application,'migrations'));
  for (const name of readdirSync(join(source,'migrations'))) {
    if (update || name.startsWith('V1__')) copyFileSync(join(source,'migrations',name),join(application,'migrations',name));
  }
  save(join(application,'release.json'),{id:policy.id,version:update?'1.1.0':'1.0.0',
    from:update?'1.0.0':null,schema:update?2:1,readsThrough:2});
}
function seal() {
  const v = verifyInput(policy,application);
  check(update === (v.from !== null),'Wrong release direction');
  const manifest = Buffer.from(JSON.stringify({format:3,policy:digest(JSON.stringify(policy)),tree:digest(treeHashList(application))}));
  writeFileSync(join(release,'manifest.json'),manifest,{flag:'wx'});
  writeFileSync(join(release,'manifest.sig'),signBytes(manifest),{flag:'wx'});
}
function components() {
  save(join(stack,'suite.json'),policy);
  if (policy.print && existsSync(join(source,'devices.json'))) copy(join(source,'devices.json'),join(stack,'devices.json'));
  copyFileSync(station,join(stack,'site.example.json'));
  copy(process.env.ODK_PUBLIC_KEY,join(stack,'release.pub'));
  if (policy.components.includes('java')) {
    const jdk = local('JDK_HOME');
    const fw = join(stack,'flyway');
    jars(local('FLYWAY_HOME'),fw);
    compiler(jdk,build)('javac',['-encoding','UTF-8','-proc:none','-cp',join(fw,'*'),'-d',fw,join(root,'src','suite','SchemaTask.java')]);
    buildJavaDatabase(jdk,local('MYSQL_HOME'),build,stack);
  }
  if (policy.components.includes('python')) {
    const list = join(source,'wheels.json');
    pythonTree(local('PYTHON_HOME'),local('PYTHON_PACKAGES'),existsSync(list)?readJson(list):webWheels,join(stack,'python'));
  }
  if (policy.ocr) pythonTree(local('OCR_HOME'),local('OCR_PACKAGES'),ocrWheels,join(stack,'ocr'));
  if (policy.pwsh) copy(local('PWSH_HOME'),join(stack,'pwsh'));
}
mkdirSync(release,{recursive:true});
if (demo) workshop();
else {
  verifyInput(policy,join(source,'application'));
  duplicateTree(join(source,'application'),application);
}
seal();
if (update) {
  mkdirSync(join(root,'updates'),{recursive:true});
  renameSync(release,target);
} else {
  components();
  renameSync(stack,target);
  copy(process.execPath,join(runtime,'node.exe'));
  copy(join(process.execPath,'..','LICENSE'),join(runtime,'NODE-LICENSE.txt'));
  writeFileSync(join(runtime,'payload.sha256'),inventory(runtime),{flag:'wx'});
}
console.log(update ? 'Signed application update ready.' : 'Sealed offline stack ready for review.');
