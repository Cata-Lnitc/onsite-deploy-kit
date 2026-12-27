// Assemble from already approved local interpreters and installed wheels. We never
// invoke pip, import a development environment or copy its .pth / user settings.
import { createHash } from 'node:crypto';
import { constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { directory, safeRelative } from '../src/core/files.ts';

export const webWheels = ['flask','werkzeug','jinja2','markupsafe','itsdangerous','blinker','click','waitress'];
export const ocrWheels = ['rapidocr_onnxruntime','opencv_python','onnxruntime','numpy','shapely','pyclipper',
  'pillow','protobuf','flatbuffers','packaging','pyyaml','six','tqdm','colorama'];

function copyFile(source, output) {
  if (!lstatSync(source).isFile()) throw new Error('A dependency is not a regular file');
  mkdirSync(dirname(output),{recursive:true});
  copyFileSync(source,output,constants.COPYFILE_EXCL);
}
function library(source, output) {
  if (!lstatSync(source).isDirectory()) throw new Error('Unsupported Python distribution link');
  for (const name of readdirSync(source).sort()) {
    if (/^(?:\.|__pycache__$|site-packages$|test$|tests$|idlelib$|turtledemo$|tkinter$|ensurepip$|venv$|sitecustomize|usercustomize)|\.(?:pyc|pyo|pth|chm|pdb)$/i.test(name)) continue;
    const src = join(source,name), dst = join(output,name);
    if (lstatSync(src).isDirectory()) library(src,dst);
    else copyFile(src,dst);
  }
}
export function pythonTree(base,installed,wheels,output) {
  directory(base);
  directory(installed);
  if (!Array.isArray(wheels) || !wheels.length || new Set(wheels).size !== wheels.length) throw new Error('Select explicit wheels');
  const tags = readdirSync(base).filter(f => /^python3\d{2}\.dll$/i.test(f));
  if (tags.length !== 1) throw new Error('Select one supported CPython distribution');
  for (const file of ['python.exe','python3.dll',tags[0],'vcruntime140.dll','vcruntime140_1.dll','LICENSE.txt']) {
    copyFile(join(base,file),join(output,file));
  }
  for (const part of ['Lib','DLLs']) library(join(base,part),join(output,part));
  const packages = join(output,'Lib','site-packages');
  const dirs = readdirSync(installed);
  for (const name of wheels) {
    if (typeof name !== 'string' || !/^[a-z0-9_]+$/.test(name)) throw new Error('Invalid wheel distribution');
    const matches = dirs.filter(f => f.toLowerCase().startsWith(name + '-') && f.endsWith('.dist-info'));
    if (matches.length !== 1) throw new Error('Expected one installed distribution for ' + name);
    const metadata = join(installed,matches[0]);
    directory(metadata);
    const record = join(metadata,'RECORD');
    if (!lstatSync(record).isFile()) throw new Error('A wheel RECORD is required');
    const rows = readFileSync(record,'utf8').split(/\r?\n/).filter(Boolean);
    let checked = 0;
    for (const row of rows) {
      if (/^(?:\.\.\/|.*\/__pycache__\/)|\.(?:pyc|pyo),|\.dist-info\/(?:RECORD|INSTALLER|REQUESTED|direct_url\.json),/.test(row)) continue;
      const match = /^([^,]+),sha256=([A-Za-z0-9_-]{43}),([0-9]+)$/.exec(row);
      if (!match) throw new Error('Missing trusted wheel hash for ' + name);
      const relative = safeRelative(match[1]);
      if (/(?:^|\/)(?:sitecustomize|usercustomize)\.py$|\.(?:pth|exe|key|pfx|dpapi|env|sqlite|db|cmd|bat)$/i.test(relative)) {
        throw new Error('Unsupported wheel hook or local data for ' + name);
      }
      const src = join(installed,relative), dst = join(packages,relative);
      directory(dirname(src));
      copyFile(src,dst);
      if (lstatSync(dst).size !== Number(match[3]) ||
          createHash('sha256').update(readFileSync(dst)).digest('base64url') !== match[2]) {
        throw new Error('Installed wheel content differs from RECORD for ' + name + '/' + relative);
      }
      checked++;
    }
    if (!checked) throw new Error('No wheel files selected for ' + name);
  }
}
