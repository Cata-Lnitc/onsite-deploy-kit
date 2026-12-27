// Build-time only. The customer package already contains the compiled helper.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Use an x64 Windows build host');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const destination = join(root, 'runtime');
if (['.onsite', '.onsite-node', 'COMPONENTS.json', 'runtime/payload.sha256'].some(file => existsSync(join(root, file)))) {
  throw new Error('Build in a clean source checkout. Existing installations and sealed stacks are protected.');
}
const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
mkdirSync(destination, { recursive: true });
const names = ['WindowsInventory', 'InstanceHost', 'ServiceHost', 'PrintHost'];
const selected = process.argv[2];
if (selected && !names.includes(selected)) throw new Error('Unknown helper');
for (const helper of selected ? [selected] : names) {
  execFileSync(compiler, [
    '/noconfig', '/utf8output', '/nologo', '/optimize+', '/warnaserror+', '/platform:x64',
    '/target:exe', '/reference:System.dll', '/reference:System.Core.dll',
    '/reference:System.Drawing.dll', '/reference:System.ServiceProcess.dll', '/reference:System.Security.dll', '/reference:System.Management.dll', '/reference:System.Web.Extensions.dll',
    '/out:' + join(destination, helper + '.exe'), join(root, 'src', 'host', helper + '.cs')
  ], {
    cwd: root, stdio: 'inherit', windowsHide: true,
    env: { ...process.env, TEMP: destination, TMP: destination }
  });
}
