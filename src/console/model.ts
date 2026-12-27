import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import metadata from '../../package.json' with {type:'json'};
import { directory } from '../core/files.ts';
import { pointPattern } from '../deploy/contracts.ts';
import { digest } from '../deploy/integrity.ts';
import { latest, pointList } from '../deploy/points.ts';
import { getPlan, payload, readJson } from '../deploy/project.ts';
import { active as legacyActive, current } from '../deploy/releases.ts';
import { installed, locked, owns, session } from '../deploy/session.ts';
import { backups, base, ensurePrivate, profile, readInstance, recent } from '../portable/profile.ts';
import { held } from '../portable/storage.ts';
import { statusOf } from '../suite/commands.ts';
import { check, isSuite, loadSuite } from '../suite/config.ts';
import { listPoints } from '../suite/vault.ts';

export type Kind = 'suite'|'node'|'java';
export interface PointView {id:string;created:string|null;size?:number;reused?:number;files?:number}
export interface Component {name:string;detail:string;port?:number;web?:boolean}
export interface View {
  kind:Kind;title:string;site:string;version:string;phase:string;interval:number;
  schema?:number;generation?:number;rollback?:boolean;restarts?:number;
  points: PointView[];components:Component[];stamp:string;
}
export interface Evidence {action:string;ok:boolean;time:string;point:string|null;note:string}
export const version = metadata.version;
export const actions = ['plan','deploy','start','stop','backup','restore-check','restore','upgrade','rollback','resume'] as const;
export type Action = typeof actions[number];
export function order(action: string, point: string|null, view: View) {
  check(actions.some(a=>a===action),'Unknown action');
  check(['restore-check','restore'].includes(action) ?
    typeof point === 'string' && pointPattern.test(point) && view.points.some(p=>p.id===point) : point === null,
    'Choose an existing checkpoint');
  check(!['upgrade','rollback','resume'].includes(action) || view.kind !== 'node','Unsupported operation');
  const prefix = view.kind === 'node' ? ['node-app'] : view.kind === 'suite' ? ['suite'] : [];
  const args = [...prefix,action];
  if (point) args.push('--point',point);
  if (action === 'restore' && view.kind !== 'suite') args.push('--confirm',point!);
  else if (['deploy','backup','restore','upgrade','rollback','resume'].includes(action)) args.push('--yes');
  return args;
}
export function stamp(key:string,phase:string,identity:unknown) {
  return digest(JSON.stringify([key,phase,identity]));
}
export function viewer() : () => View {
  if (isSuite()) {
    const suite = loadSuite();
    const {site,policy} = suite;
    const components: Component[] = [];
    if (site.mysqlPort) components.push({name:'MySQL',detail:'InnoDB · Flyway',port:site.mysqlPort});
    if (site.javaPort) components.push({name:'Java',detail:policy.tlsCa?'HTTPS':'HTTP',port:site.javaPort,web:true});
    if (site.pythonPort) components.push({name:'Python',detail:'Waitress · SQLite',port:site.pythonPort,web:true});
    if (policy.ocr) components.push({name:'OCR',detail:'ONNX'});
    if (site.printPort) components.push({name:'Print',detail:'Queue',port:site.printPort});
    return () => {
      const s = statusOf(suite);
      return {kind:'suite',title:s.project,site:s.site,version:s.version,phase:s.phase,interval:site.backupMinutes,
        schema:s.schema,generation:s.generation,rollback:s.rollback,restarts:s.restarts,components,
        points:listPoints(suite).map(p=>({id:p.id,created:p.created,size:p.added+p.reused,reused:p.reused,files:p.files})),
        stamp:stamp(suite.key,s.phase,[s.generation,s.version])};
    };
  }
  if (existsSync(join(payload,'app','project.json'))) {
    const plan = getPlan();
    return () => {
      const known = installed(plan);
      const a = known ? legacyActive() : null;
      const s = session();
      const busy = locked();
      const project = a ? current(plan,a.release).project : plan.project;
      const phase = !busy ? s?.phase==='failed'?'failed':a?'stopped':'new' :
        s?.phase === 'ready' && owns(s.mysqlPid!,plan.site.mysqlPort) && owns(s.appPid!,plan.site.httpPort)?'ready':'maintenance';
      const last = a && latest();
      return {kind:'java',title:project.id,site:plan.site.siteId ?? 'local',version:project.version,phase,
        interval:plan.site.backupMinutes ?? 0,schema:a?.revision,generation:a?.sequence,rollback:!!a?.previous,
        points:a?pointList().map(id=>({id,created:last?.id === id?last.created:null})).sort((x,y)=>Number(!!y.created)-Number(!!x.created)):[],
        components:[{name:'MySQL',detail:'InnoDB',port:plan.site.mysqlPort},{name:'Java',detail:'HTTP',port:plan.site.httpPort,web:true}],
        stamp:stamp(plan.key,phase,[a?.sequence,s?.token])};
    };
  }
  return () => {
    const p = profile();
    if (existsSync(base)) ensurePrivate();
    const instance = readInstance(p);
    const state = recent();
    let ready = held() && state?.phase==='ready';
    if (ready) {
      try { process.kill(state!.pid,0); }
      catch { ready = false; }
    }
    const phase = ready?'ready':held()?'maintenance':state?.phase==='failed'?'failed':instance?'stopped':'new';
    const points: PointView[] = [];
    if (instance && existsSync(backups)) {
      directory(backups);
      for (const file of readdirSync(backups).filter(n=>/^[a-f0-9]{32}\.json$/.test(n))) {
        const row = readJson(join(backups,file));
        check(row.key===p.key && row.id===file.slice(0,32),'Checkpoint mismatch');
        const info=lstatSync(join(backups,row.id + '.sqlite'));
        check(info.isFile() && info.nlink===1,'Invalid checkpoint');
        points.push({id:row.id,created:new Date(row.at).toISOString(),size:info.size});
      }
    }
    return {kind:'node',title:p.id,site:p.site.siteId,version:p.version,phase,interval:p.site.backupMinutes,
      components:[{name:'Node.js',detail:process.version,port:p.site.port,web:true},{name:'SQLite',detail:process.versions.sqlite!}],
      points:points.sort((a,b)=>b.created!.localeCompare(a.created!)),stamp:stamp(p.key,phase,[instance?.id,state?.token])};
  };
}

// The downloadable receipt is intentionally independent of site names, paths,
// endpoints, exception messages, database content and operation credentials.
export function acceptance(view: View, events: Evidence[]) {
  const checked = events.filter(e=>e.ok && e.action==='restore-check' && view.points.some(p=>p.id===e.point));
  return ['Onsite Deploy Kit ' + version + ' | 本机验收记录 / Local acceptance record',
    new Date().toISOString(),'',
    '部署类型 / Profile   ' + view.kind, '应用版本 / Version   ' + view.version,
    '当前状态 / State   ' + view.phase,'组件 / Components   ' + view.components.map(c=>c.name).join(' + '),
    '恢复点数量 / Checkpoints   ' + view.points.length,
    '会话内试恢复成功 / Recovery checks in this session   ' + checked.length,'',
    ...events.map(e=>[e.time,e.action,e.ok?'通过 / PASS':'失败 / FAIL',e.point?.slice(0,12) ?? ''].join('   ')),
    '','仅记录本机操作，外部网络、真实设备、重启及业务验收另行确认。',
    'Local evidence only. Confirm network access, physical devices, reboots and business acceptance separately.',''].join('\r\n');
}
