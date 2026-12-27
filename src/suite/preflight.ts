import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { assess } from '../assess.ts';
import { root } from '../deploy/project.ts';
import { windows } from '../host/windows.ts';
import { portsOf } from './config.ts';
import type { Suite } from './config.ts';
import { owned, state } from './control.ts';
import { devices } from './printing.ts';
import { trust } from './runtime.ts';

export async function preflight(suite: Suite) {
  const {policy:p,site} = suite;
  const ports = portsOf(site);
  const requirements = {minBuild:p.build,minLogicalCpu:p.cpu,minAvailableGiB:p.freeGiB,
    minFreeGiB:p.diskGiB,targetDrive:root.slice(0,2).toUpperCase(),freeTcpPorts:ports};
  const snapshot = await windows.collect({requirements,output:root});
  const mine = owned(suite,state());
  if (snapshot.occupiedPorts) snapshot.occupiedPorts = snapshot.occupiedPorts.filter(port=>!mine.includes(port));
  const {findings} = assess(snapshot,requirements);
  const critical = ['ROLE','BUILD','CPU','RAM','DISK','TCP'];
  const blockers = findings.filter(f=>f.level === 'block' || (critical.includes(f.id) && f.level !== 'pass')).map(f=>f.id);
  const volume = snapshot.volumes.find(v=>v.drive.toUpperCase() === requirements.targetDrive);
  if (volume?.format !== 'NTFS') blockers.push('NTFS');
  const system = join(process.env.SystemRoot!,'System32');
  const native = ['vcruntime140.dll','vcruntime140_1.dll','msvcp140.dll'];
  if (site.mysqlPort && native.some(f=>!existsSync(join(system,f)) &&
    !existsSync(join(root,'runtime','stack','mysql','bin',f)))) blockers.push('VC_RUNTIME');
  if (p.print) devices();
  trust(suite);
  return {findings,blockers,ports};
}
