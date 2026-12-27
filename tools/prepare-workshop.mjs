// Materialize the exact example classpaths without resolving, downloading or executing dependencies.
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import libraries from '../examples/workshop/libraries.json' with { type: 'json' };
import { directory, safeRelative } from '../src/core/files.ts';
import { hashPattern } from '../src/deploy/contracts.ts';
import { digestFile } from '../src/deploy/integrity.ts';

const [cache,destination]=process.argv.slice(2);
if (process.argv.length!==4 || !cache || !destination) throw new Error('Use prepare-workshop.mjs LOCAL_MAVEN_REPOSITORY NEW_PRIVATE_DIRECTORY');
const root=resolve(cache), output=resolve(destination);
if (process.platform==='win32' && ![root,output].every(f=>/^[A-Za-z]:\\/.test(f))) throw new Error('Expected local paths');
directory(root);
directory(dirname(output));
if (existsSync(output)) throw new Error('Choose a new local output folder');
const copies=new Map();
for (const {artifact,sha256,targets} of libraries) {
  if (!hashPattern.test(sha256) || !safeRelative(artifact).endsWith('.jar') || !targets.length) throw new Error('Invalid artifact');
  const source=join(root,artifact);
  directory(dirname(source));
  if (!lstatSync(source).isFile() || digestFile(source)!==sha256) throw new Error('Check local artifact ' + artifact);
  for (const target of targets) {
    if (!['spring','flyway'].includes(target)) throw new Error('Invalid classpath');
    const path=join(output,target,basename(artifact));
    if (copies.has(path)) throw new Error('Repeated library');
    copies.set(path,{source,sha256});
  }
}
mkdirSync(output);
for (const [path,{source,sha256}] of copies) {
  mkdirSync(dirname(path),{recursive:true});
  copyFileSync(source,path,constants.COPYFILE_EXCL);
  if (digestFile(path)!==sha256) throw new Error('Artifact changed during copy');
}
console.log('Verified ' + libraries.length + ' distinct offline artifacts / 离线依赖核验完成');
