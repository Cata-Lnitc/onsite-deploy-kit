import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { directory } from '../core/files.ts';
import { bounded } from '../core/signature.ts';
import { digest } from '../deploy/integrity.ts';
import { home, payload, root, runtime } from '../deploy/project.ts';
import { localEnv, protect, unwrap } from '../deploy/session.ts';
import { folder, put } from './chunks.ts';
import { check } from './config.ts';
import type { Suite } from './config.ts';

const exec = promisify(execFile);
export const pythonExe = join(payload,'python','python.exe');
export const isolatedFlags = ['-I','-B','-X','utf8'];
const ocrExe = join(payload,'ocr','python.exe');
const pwshExe = join(payload,'pwsh','pwsh.exe');
const tls = join(root,'suite-tls');
const pfx = join(tls,'identity.p12');
const protectedPassword = join(home,'tls.dpapi');

export function trust(suite: Suite) {
  if (!suite.policy.tlsCa) return;
  directory(tls);
  const ca = bounded(join(tls,'ca.pem'),64 * 1024);
  check(digest(ca) === suite.policy.tlsCa,'TLS trust anchor does not match policy');
  return ca;
}
export function javaTls(suite: Suite): NodeJS.ProcessEnv {
  if (!trust(suite)) return { SERVER_SSL_ENABLED:'false' };
  bounded(pfx,1024 * 1024);
  if (!existsSync(protectedPassword)) {
    const password = process.env.ODK_TLS_PASSPHRASE;
    check(password && password.length >= 12 && password.length <= 256, 'Provision the local PKCS12 password before first start');
    put(protectedPassword,protect({password}));
  }
  const password = JSON.parse(unwrap(bounded(protectedPassword,8192).toString('utf8')).toString('utf8')).password;
  check(typeof password === 'string','TLS provisioning unavailable');
  return { SERVER_SSL_ENABLED:'true',SERVER_SSL_KEY_STORE_TYPE:'PKCS12',
    SERVER_SSL_KEY_STORE:pathToFileURL(pfx).href,SERVER_SSL_KEY_STORE_PASSWORD:password,
    [suite.policy.prefix + '_TLS_KEYSTORE']:pfx,[suite.policy.prefix + '_TLS_KEYSTORE_PASSWORD']:password };
}
export function dependencyEnv(suite: Suite): NodeJS.ProcessEnv {
  const scratch = folder(join(home,'scratch'));
  const env: NodeJS.ProcessEnv = {
    ...localEnv(),USERPROFILE:scratch,HOME:scratch,LOCALAPPDATA:scratch,APPDATA:scratch,TEMP:scratch,TMP:scratch,
    PYTHONDONTWRITEBYTECODE:'1',PYTHONNOUSERSITE:'1',OMP_NUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',
    POWERSHELL_TELEMETRY_OPTOUT:'1',POWERSHELL_UPDATECHECK:'Off',DOTNET_CLI_TELEMETRY_OPTOUT:'1',
    POWERSHELL_DISABLE_TELEMETRY:'1',ODK_NODE:join(runtime,'node.exe'),
    ODK_ISOLATED:'1',ODK_PHYSICAL_PRINT:'0',ODK_NETWORK_WRITES:'0'
  };
  if (suite.policy.ocr) env.ODK_OCR_PYTHON = ocrExe;
  if (suite.policy.pwsh) env.ODK_PWSH = pwshExe;
  if (suite.site.pythonPort) env.ODK_PYTHON = pythonExe;
  return env;
}

export async function checkDependencies(suite: Suite) {
  const env = dependencyEnv(suite);
  async function probe(name: string, file: string, args: string[], success: RegExp) {
    const output = await exec(file,args,{cwd:home,env,windowsHide:true,timeout:90000,maxBuffer:128 * 1024})
      .then(r => r.stdout).catch(() => '');
    check(success.test(output),name + ' offline runtime check failed / 离线依赖自检失败');
  }
  if (suite.site.mysqlPort) {
    await probe('MySQL',join(payload,'mysql','bin','mysqld.exe'),['--no-defaults','--version'],/\bVer 8\.4\.\d+/);
    trust(suite);
  }
  if (suite.site.pythonPort) await probe('Python',pythonExe,[...isolatedFlags,'-c',
    "import sqlite3,flask,waitress; print('WEB_READY')"],/^WEB_READY$/m);
  if (suite.policy.ocr) await probe('OCR',ocrExe,[...isolatedFlags,join(root,'src','suite','ocr_check.py')],/^OCR_READY$/m);
  if (suite.policy.pwsh) await probe('PowerShell',pwshExe,['-NoProfile','-NonInteractive','-NoLogo','-Command',
    "if ($PSVersionTable.PSVersion.Major -ge 7) { 'PWSH_READY' }"],/^PWSH_READY$/m);
}
