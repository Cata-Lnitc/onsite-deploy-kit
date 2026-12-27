import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { root, runtime } from '../deploy/project.ts';
import { localEnv, owns } from '../deploy/session.ts';
import { check } from './config.ts';
import type { Suite } from './config.ts';
import { state } from './control.ts';
import { agentKey, devices, jobId, jobOf } from './printing.ts';

export async function runAgent(suite: Suite,args: string[]) {
  const [action,...rest] = args;
  const {values} = parseArgs({args:rest,strict:true,options:{
    device:{type:'string'}, job:{type:'string'}, decision:{type:'string'}, 'confirm-paper':{type:'string'}
  }});
  const device = devices().find(d => d.id === values.device);
  const port = suite.site.printPort;
  check(device && port,'Specify an enrolled --device ID');
  const key = agentKey(device.id);
  async function call(path: string,extra: object = {}) {
    const s = state();
    check(s?.key === suite.key && s.phase === 'ready' && s.processes.print && owns(s.processes.print,port!),
      'Local broker ownership check failed');
    const res = await fetch('http://127.0.0.1:' + port + '/' + path,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
      headers:{authorization:'Bearer ' + key,'content-type':'application/json'},
      body:JSON.stringify({device:device!.id,...extra})
    });
    check(res.ok,'Print request refused. Check device, job state and receipt');
    return await res.json() as Record<string,unknown>;
  }
  if (action === 'list') return call('list');
  const id = jobId(values.job);
  if (action === 'resolve') return call('resolve',{id,decision:values.decision});
  check(action === 'once','Use list, once or resolve');
  check(device.printer ? !process.env.ODK_SERVICE_START && values['confirm-paper'] === id :
    !values['confirm-paper'],'Paper output requires an interactive, separately confirmed job');
  const {ticket,job} = await call('claim',{id});
  const data = jobOf(job,device);
  check(data.id === id,'Unexpected print claim');
  let result = 'proof';
  if (device.printer) {
    const attempt = spawnSync(join(runtime,'PrintHost.exe'),['confirmed'],{
      cwd:root,env:localEnv(),input:JSON.stringify({...device,id,text:data.text}) + '\n',
      timeout:45000,windowsHide:true,encoding:'utf8'
    });
    result = attempt.status === 0 ? 'submitted' : 'uncertain';
  }
  const ack = await call('receipt',{id,ticket,state:result});
  check(result !== 'uncertain','Review the paper tray manually. No automatic retry');
  return ack;
}
