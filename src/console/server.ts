import { spawn, execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { bounded } from '../core/signature.ts';
import { root, record } from '../deploy/project.ts';
import { check } from '../suite/config.ts';
import { acceptance, order, version, viewer } from './model.ts';
import type { Evidence } from './model.ts';

const mime = new Map([['/','text/html'],['/console.css','text/css'],['/console.js','text/javascript'],['/mark.svg','image/svg+xml']]);
interface Pending {action:string; point:string|null; stamp:string; nonce:string; until:number}
const fresh = () => randomBytes(32).toString('hex');

export function validBrowser(host: string, origin: string | undefined, target: string, bearer: string | undefined,token: string) {
  if (host !== target || origin !== 'http://' + target) return false;
  const got = Buffer.from(bearer ?? '');
  const expected = Buffer.from('Bearer ' + token);
  return got.length === expected.length && timingSafeEqual(got,expected);
}
function run(args: string[]) {
  const system = process.env.SystemRoot!;
  return new Promise<{ok:boolean;note:string}>(resolve=>{
    execFile(process.execPath,['--no-addons',join(root,'src','cli.ts'),...args],{
      cwd:root,env:{SystemRoot:system,WINDIR:system,SystemDrive:system.slice(0,2),PATH:join(system,'System32'),
        TEMP:root,TMP:root,NODE_DISABLE_COMPILE_CACHE:'1'},windowsHide:true,maxBuffer:256*1024
    },(error,out,err)=>{
      const note = (error ? err || out : out).trim().replace(/[a-f0-9]{32,}/gi,'…')
        .replace(/^[^\n]*[a-z]:\\[^\n]*$/gim,'').slice(0,3000);
      resolve({ok:!error,note});
    });
  });
}
export async function consoleCommand(args: string[]) {
  check(process.platform === 'win32','Windows console required');
  const {values} = parseArgs({args,strict:true,options:{'no-open':{type:'boolean'}}});
  const read = viewer();
  const token = fresh();
  const events: Evidence[] = [];
  let target = '', pending: Pending|undefined, active = '', last = Date.now();
  let snapshot = read();
  function refresh() { snapshot = read(); return snapshot; }
  async function handle(req: IncomingMessage,res: ServerResponse) {
    res.setHeader('Content-Security-Policy',"default-src 'none'; base-uri 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    const json = (value:unknown,status=200) => res.writeHead(status,{'content-type':'application/json; charset=utf-8'}).end(JSON.stringify(value));
    try {
      check(req.socket.remoteAddress === '127.0.0.1' && req.headers.host === target,'Unsupported host');
      const path = req.url ?? '';
      if (req.method === 'GET' && mime.has(path)) {
        const file = join(root,'src','console',path==='/'?'index.html':path.slice(1));
        return res.writeHead(200,{'content-type':mime.get(path)!+'; charset=utf-8'}).end(bounded(file,512*1024));
      }
      if (req.method !== 'POST' || !validBrowser(req.headers.host,req.headers.origin,target,req.headers.authorization,token) ||
          req.headers['content-type'] !== 'application/json') return json({error:'auth'},403);
      let text = '';
      req.setEncoding('utf8');
      for await (const chunk of req) { text+=chunk; check(text.length <= 2048,'Request too large'); }
      const body = JSON.parse(text);
      last = Date.now();
      if (path === '/state') return json({view:active?snapshot:refresh(),version,events,active});
      if (path === '/report') return json({report:acceptance(active?snapshot:refresh(),events)});
      if (active) return json({error:'busy'},409);
      if (path === '/close') { server.close(); return json({ok:true}); }
      if (path === '/prepare') {
        const data = record(body,['action','point','stamp']);
        const {action,point,stamp} = data;
        check(typeof action==='string' && (point===null || typeof point==='string') && stamp===refresh().stamp,'Stale command');
        order(action,point,snapshot);
        pending={action,point,stamp:snapshot.stamp,nonce:fresh(),until:Date.now()+120000};
        return json({nonce:pending.nonce});
      }
      if (path === '/confirm') {
        const {nonce,confirm} = record(body,['nonce','confirm']);
        const op = pending;
        pending=undefined;
        check(op && nonce===op.nonce && op.until>Date.now() && op.stamp===refresh().stamp,'Expired confirmation');
        check(confirm === (op.action==='restore'?op.point:snapshot.site),'Target mismatch');
        const params = order(op.action,op.point,snapshot);
        active=op.action;
        json({accepted:true});
        void run(params).then(result=>{
          events.unshift({action:op.action,point:op.point,...result,time:new Date().toISOString()});
          if (events.length>50) events.pop();
        }).finally(()=>{active='';last=Date.now();});
        return;
      }
      return json({error:'route'},404);
    } catch { return json({error:'stale'},409); }
  }
  const server = createServer({maxHeaderSize:8192,headersTimeout:6000,requestTimeout:8000},
    (req,res)=>void handle(req,res));
  server.maxConnections=16;
  await new Promise<void>((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  const address=server.address();
  check(address && typeof address!=='string','Console socket unavailable');
  target='127.0.0.1:'+address.port;
  const url='http://'+target+'/#'+token;
  console.log(url);
  console.log('Private link. Keep this terminal open / 私有入口，请保留本窗口，勿分享链接');
  if (!values['no-open']) {
    const processView = spawn(join(process.env.SystemRoot!,'System32','rundll32.exe'),['url.dll,FileProtocolHandler',url],
      {cwd:root,windowsHide:true,stdio:'ignore',detached:true});
    processView.on('error',()=>{});
    processView.unref();
  }
  const timer=setInterval(()=>{if(!active && Date.now()-last>15*60000) server.close();},30000);
  timer.unref();
  await new Promise<void>(resolve=>server.once('close',resolve));
  clearInterval(timer);
  return 0;
}
