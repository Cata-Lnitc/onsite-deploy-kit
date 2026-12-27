'use strict';
const $ = id => document.getElementById(id);
const key = location.hash.slice(1) || sessionStorage.getItem('onsite-session');
if (location.hash) {
  sessionStorage.setItem('onsite-session',key);
  history.replaceState(null,'','/');
}
let english = sessionStorage.getItem('onsite-lang') === 'en';
let view, version, events = [], busy = '', page = 'desk', closed = false, loading = false, timer;
let lastEvent = '', toastTimer, submitting = false, generation = 0;
const t = (zh,en) => english ? en : zh;
const escape = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons = {
  desk:'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
  vault:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  notes:'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6M9 16h4',
  local:'M3 4h18v13H3zM12 17v4M8 21h8M6 8h3',
  server:'M3 4h18v6H3zM3 14h18v6H3zM6 7h.01M6 17h.01M9 7h2M9 17h2',
  db:'M4 6c0-4.5 16-4.5 16 0s-16 4.5-16 0v12c0 4.5 16 4.5 16 0V6M4 12c0 4.5 16 4.5 16 0',
  close:'M5 5l14 14M5 19 19 5',out:'M10 4H4v16h6M9 12h12M17 8l4 4-4 4',
  refresh:'M20 5v6h-6M4 19v-6h6M5 8a8 8 0 0 1 15 2M4 14a8 8 0 0 0 15 2',
  arrow:'M9 6l6 6-6 6',open:'M10 6H4v14h14v-6M14 4h6v6M20 4 10 14',
  start:'M6 4v16l14-8z',stop:'M5 5h14v14H5z',deploy:'M4 15v5h16v-5M12 3v12M7 10l5 5 5-5',
  check:'M4 13l5 5L20 6',plan:'M9 3H4v5M15 3h5v5M4 16v5h5M20 16v5h-5M4 12h4l2-3 4 6 2-3h4',
  backup:'M3 13v7h18v-7M12 15V3M7 8l5-5 5 5',rollback:'M4 7h10a7 7 0 0 1 0 14h-3M9 2 4 7l5 5',
  upgrade:'M12 20V8M7 13l5-5 5 5M5 4h14',restore:'M4 4v6h6M4 10a8 8 0 1 1 1 7M12 8v5l3 2',
  'restore-check':'M12 2l8 4v6c0 5-5 8-8 10-3-2-8-5-8-10V6zM8 12l3 3 5-6',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  alert:'M12 3 2 21h20L12 3zM12 9v5M12 17h.01',print:'M6 9V3h12v6M6 18H2V9h20v9h-4M6 14h12v7H6zM18 11h.1',
  scan:'M3 8V4h5M16 4h5v4M3 16v4h5M16 20h5v-4M3 12h18',resume:'M4 4v6h6M4 10a8 8 0 1 1 1 7'
};
const icon = (id,spin = false) => `<svg aria-hidden="true" viewBox="0 0 24 24" class="${spin?'spin':''}"><path d="${icons[id] || icons.server}"/></svg>`;
const glyph = id => `<span class="glyph">${icon(id)}</span>`;
const formatTime = date => date ? new Intl.DateTimeFormat(t('zh-CN','en-GB'),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(date)) : '—';
const formatSize = size => size < 1024*1024 ? (size/1024).toFixed(1)+' KiB' : (size/1048576).toFixed(1)+' MiB';
function art() {
  const layer = (y,paint,light) => `<g transform="translate(0,${y})">
    <path d="M99 93v18q0 5 8 9l108 51q9 4 18 0l105-51q9-5 9-11V92Z" fill="#10322f" stroke="#6baa92" stroke-width="1.3"/>
    <path d="M108 83 212 34q13-6 25 0l102 49q17 9 0 18l-102 50q-13 6-25 0l-104-50q-18-9 0-18Z" fill="${paint}" stroke="${light}" stroke-width="1.6"/>
    <path d="M121 93 224 44 325 93 224 141Z" stroke="${light}" stroke-opacity=".5"/>
    <path d="M120 119l21 10M149 133l6 3" stroke="#90dfa7" stroke-width="3.2"/>
    <path d="M294 137l35-17" stroke="#6aaa90" stroke-dasharray="2 4" stroke-width="4"/>
  </g>`;
  return `<svg class="art" aria-hidden="true" viewBox="0 0 446 272">
   <defs><pattern id="grid" width="36" height="18" patternUnits="userSpaceOnUse"><path d="M0 9 18 0 36 9 18 18Z" stroke="#87c8a7" stroke-opacity=".12" stroke-width=".7"/></pattern>
   <linearGradient id="jade" x1="0" y1="0" x2=".8" y2="1"><stop stop-color="#d5f9bc"/><stop offset="1" stop-color="#65c39d"/></linearGradient></defs>
   <rect width="446" height="272" fill="url(#grid)"/>
   <g stroke="#81bd9d" stroke-width="1.3" opacity=".85"><path d="m0 94 64 32h40m-95 80 51-26h78m145-76 81-40h49m-88 97 54 26h67"/>
    <path stroke-dasharray="3 5" d="m62 0 97 48M77 272l91-46m123-23 116 58"/></g>
   <g fill="#caffbd"><circle cx="64" cy="126" r="4"/><circle cx="60" cy="180" r="4"/><circle cx="412" cy="64" r="4"/><circle cx="379" cy="187" r="4"/></g>
   ${layer(66,'#22574b','#71a48f')}${layer(32,'#38816a','#92cfad')}${layer(-3,'url(#jade)','#cbffcf')}
   <g fill="#195643"><path d="m181 81 43-20 43 20-43 21Z"/><path d="m182 91 42 20 42-20m-84 10 42 20 42-20" stroke="#195643" stroke-width="4" fill="none"/></g>
  </svg>`;
}
function title(action) {
  return ({desk:t('部署概览','Overview'),vault:t('备份与恢复','Recovery'),notes:t('操作与验收','Activity'),
    plan:t('环境检查','Preflight'),deploy:t('一键部署','Deploy'),start:t('启动应用','Start'),stop:t('停止应用','Stop'),
    backup:t('立即备份','Back up'),upgrade:t('升级版本','Upgrade'),rollback:t('回滚程序','Roll back'),
    resume:t('恢复运行','Resume'),restore:t('恢复数据','Restore data'),'restore-check':t('试恢复','Verify restore'),
    quit:t('关闭控制台','Close console')})[action];
}
function phaseText(phase) {
  return ({ready:t('运行正常','Running'),new:t('待部署','Not deployed'),stopped:t('已停止','Stopped'),
    maintenance:t('维护中','Maintenance'),checking:t('检查中','Checking'),failed:t('需要核查','Review needed'),
    interrupted:t('切换中断','Interrupted'),starting:t('启动中','Starting'),stopping:t('停机中','Stopping'),
    recovering:t('自动恢复中','Recovering')})[phase] || phase;
}
const muted = label => `<small>${escape(label)}</small>`;
const badge = (text,cls) => `<span class="tag ${cls}">${escape(text)}</span>`;
const stateBadge = () => badge(busy?title(busy)+'…':phaseText(view.phase),
  busy?'wait':view.phase==='ready'?'ok':['failed','interrupted'].includes(view.phase)?'bad':'');
const cmd = (action,cls='',point='',inactive=false) => `<button class="${cls}" data-op="${action}" data-point="${point}" ${inactive||busy?'disabled':''}>${icon(action)}${title(action)}</button>`;
function desc(id) {
  return ({
    plan:t('核对系统角色、内存、磁盘和端口。','Check the host, free memory, storage and ports.'),
    deploy:t('先检查主机，再初始化私有数据并启动应用。','Check this host, initialize private data and start the app.'),
    start:t('启动这个目录中的已有实例。','Start the existing local instance.'),
    stop:t('停止此实例的托管进程，保留全部数据。','Stop the managed processes and keep all data.'),
    backup:view.kind==='suite'?t('短暂停写，校验后自动恢复原运行状态。','Pause writers briefly and verify the checkpoint.'):
      t('创建并校验本地恢复点。','Create and verify a local checkpoint.'),
    rollback:t('切回兼容的上一版本，保留最新数据。','Return to the compatible previous version and keep recent writes.'),
    upgrade:t('核验离线更新并创建保护点。候选版本通过就绪检查后生效。','Verify the offline update and save a checkpoint before activation.'),
    resume:t('按最近提交的版本记录恢复。中断的迁移需要另行核查。','Resume the committed version. Review interrupted migrations separately.'),
    restore:t('将切换到所选时间的数据副本，之后的修改不会出现在新副本中。','Switch to this checkpoint. Later edits will be absent from the restored copy.'),
    'restore-check':t('检查恢复点，不切换当前数据。','Validate the selected checkpoint without switching the active data.'),
    quit:t('关闭本次管理入口。已运行的应用会继续提供服务。','Close this console. Running applications will stay online.')
  })[id];
}
function tile(action,note,inactive=false) {
  return `<button class="action" data-op="${action}" ${inactive||busy?'disabled':''}>${glyph(action)}<span class="caption"><b>${title(action)}</b>${muted(note)}</span>${icon('arrow')}</button>`;
}
function heading(detail,extra='') {
  return `<div class="head"><div><h1>${title(page)}</h1><p>${escape(detail)}</p></div>${extra}</div>`;
}
const busyNode = () => view.kind==='node' && view.phase==='ready';
const canBackup = () => !busyNode() && ['ready','stopped'].includes(view.phase);
function overview() {
  const ready=view.phase==='ready', init=view.phase==='new', first=view.components.find(c=>c.web);
  const link = c => `http${c.detail==='HTTPS'?'s':''}://127.0.0.1:${Number(c.port)}/`;
  const mainAction = ready && first && !busy ? `<a class="btn primary" target="_blank" rel="noopener noreferrer" href="${link(first)}">${t('打开应用','Open app')}${icon('open')}</a>` :
    cmd(init?'deploy':view.phase==='interrupted'?'resume':'start','primary','',!['new','stopped','failed','interrupted'].includes(view.phase));
  const componentRows = view.components.map(c=>{
    const glyphId = ['MySQL','SQLite'].includes(c.name)?'db':c.name==='Print'?'print':c.name==='OCR'?'scan':'server';
    return `<div class="item">${glyph(glyphId)}<div class="caption"><b>${escape(c.name)}</b>${muted(c.detail)}</div>
    ${c.port?`<code>:${Number(c.port)}</code>`:''}
    ${c.web && ready && !busy?`<a class="link" aria-label="${escape(c.name)}" href="${link(c)}" target="_blank" rel="noopener noreferrer">${icon('open')}</a>`:''}</div>`;
  }).join('');
  const backupText = busyNode()?t('请先停止应用','Stop the app first'):view.points[0]?.created ?
    t('最近一次 ','Latest ')+formatTime(view.points[0].created) : t('创建本机恢复点','Save a checkpoint');
  const actions = tile('backup',backupText,!canBackup()) +
    (view.kind==='node'?'':tile('upgrade',t('检查签名并切换版本','Verify and activate an update'),init)+
      tile('rollback',t('保留当前数据','Keep current data'),!view.rollback)) +
    (ready ? tile('stop',t('安全释放本机端口','Release local ports safely')) :
     `<button class="action" data-page="vault">${glyph('vault')}<span class="caption"><b>${title('vault')}</b>${muted(t('本机恢复点 ','Checkpoints ')+view.points.length)}</span>${icon('arrow')}</button>`);
  return heading(t('管理当前目录中的离线应用','Manage the offline app in this folder'))+
    `<section class="hero">${art()}${stateBadge()}<h2>${escape(view.title)}</h2>
    <div class="subtitle"><span>v${escape(view.version)}</span><span>${escape(view.site)}</span><span>${t('本机专用','Loopback only')}</span></div>
    <div class="buttons">${mainAction}${cmd('plan')}</div></section>
    <div class="columns"><section class="card"><div class="section"><h3>${t('应用组件','Components')}</h3>${muted(view.components.length + t(' 个组件',' components'))}</div>${componentRows}</section>
    <section class="card"><div class="section"><h3>${t('日常维护','Maintenance')}</h3>${icon('local')}</div>${actions}</section></div>` +
    activity(true);
}
function recovery() {
  const minutes=view.interval, interval=minutes%60===0?minutes/60 + t(' 小时',' hours'):minutes+t(' 分钟',' minutes');
  const head=heading(minutes?t('自动备份间隔为 ','Backup interval is ')+interval:t('手动备份','Manual backup'),cmd('backup','primary','',!canBackup()));
  const note=busyNode()?`<div class="hint">${icon('alert')}${t('手动维护前请先停止 Node.js 应用。','Stop the Node.js app before manual maintenance.')}${cmd('stop')}</div>`:'';
  const rows=view.points.map(p=>{
    const detail=[p.id.slice(0,12)+'…',p.size!=null?formatSize(p.size):'',p.files!=null?p.files+t(' 个文件',' files'):'',
      p.reused? t('复用 ','Reused ')+formatSize(p.reused):''].filter(Boolean).join(' · ');
    return `<div class="item">${glyph('vault')}<div class="caption"><b>${formatTime(p.created)}</b>${muted(detail)}</div>
      <div class="actions">${cmd('restore-check','',p.id,!canBackup())}${cmd('restore','',p.id,!canBackup())}</div></div>`;
  }).join('');
  return head+note+`<section class="card"><div class="section"><h3>${t('本机恢复点','Local checkpoints')}</h3>${muted(view.points.length)}</div>${rows||
    `<div class="empty">${icon('vault')}${t('暂无本机恢复点。首次部署后可在此创建。','No local checkpoints yet. Deploy before creating one.')}</div>`}</section>`;
}
function activity(short) {
  const headingArea=short?'':heading(t('只记录本次控制台会话的操作','Operations from this console session'),
    `<button id="report" class="primary">${icon('deploy')}${t('下载验收记录','Download report')}</button>`);
  const rows=events.slice(0,short?3:50).map(entry=>`<div class="item">${glyph(entry.ok?'check':'alert')}<div class="caption">
    <b>${escape(title(entry.action))}</b>${muted(formatTime(entry.time))}</div>
    ${badge(entry.ok?t('完成','Done'):t('未通过','Failed'),entry.ok?'ok':'bad')}</div>
    ${entry.note && (!short || !entry.ok)?`<details ${entry.ok?'':'open'}><summary>${t('查看结果','Details')}</summary><pre>${escape(entry.note)}</pre></details>`:''}`).join('');
  return headingArea+`<section class="card timeline"><div class="section"><h3>${t('最近操作','Recent activity')}</h3>
    ${short?`<button class="link" data-page="notes">${t('查看全部','View all')}${icon('arrow')}</button>`:muted(events.length)}</div>
    ${rows || `<div class="empty">${icon('time')}${t('本次会话尚无操作记录','No activity in this session')}</div>`}</section>`;
}

function render() {
  document.documentElement.lang=english?'en':'zh-CN';
  document.title='Onsite · '+title(page);
  $('lang').textContent=t('EN','中文');
  $('nav').innerHTML=['desk','vault','notes'].map(id=>`<button data-page="${id}" ${id===page?'aria-current="page"':''}>${icon(id)}${title(id)}</button>`).join('');
  $('local').innerHTML=`<span>${icon('local')}${t('本机工作台','Local console')}</span><small>v${escape(version)}</small>`;
  $('quit').innerHTML=icon('out')+title('quit');
  $('quit').disabled=!!busy;
  $('crumb').innerHTML=`<span>${t('工作空间','Workspace')}</span>${icon('arrow')}${escape(view.site)}`;
  $('refresh').innerHTML=icon('refresh');
  $('refresh').title=t('刷新状态','Refresh status');
  $('refresh').setAttribute('aria-label',$('refresh').title);
  const note=busy ? `<div class="hint">${icon('refresh',true)}${title(busy)} · ${t('操作进行中，请保留控制台窗口。','In progress. Keep this console open.')}</div>` :
    ['failed','interrupted'].includes(view.phase) ? `<div class="hint warn">${icon('alert')}${t('上次操作需要核查。请先确认介质和备份。','Review the last operation, media and checkpoints.')}</div>`:'';
  $('panel').innerHTML=note+({desk:overview,vault:recovery,notes:()=>activity(false)})[page]();
}
function toast(text) {
  $('notice').textContent=text;
  $('notice').hidden=false;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('notice').hidden=true,4700);
}
async function call(path,body={}) {
  const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},
    credentials:'omit',cache:'no-store',body:JSON.stringify(body)});
  if (res.status===403) { disconnect(); throw Error('auth'); }
  if (!res.ok) throw Error('invalid');
  return res.json();
}
function disconnect() {
  closed=true;
  clearTimeout(timer);
  sessionStorage.removeItem('onsite-session');
  $('shell').innerHTML=`<main><h1>${t('控制台已关闭','Console closed')}</h1><p>${t('重新打开 Console.cmd 即可连接。','Open Console.cmd again to reconnect.')}</p></main>`;
}
async function refresh(force=false) {
  if (loading || closed || submitting) return;
  const request = generation;
  clearTimeout(timer);
  loading=true;
  try {
    const result=await call('state');
    if (submitting || request!==generation || closed) return;
    const changed=force || !view || view.stamp!==result.view.stamp || busy!==result.active ||
      lastEvent!==(result.events[0]?.time||'') || view.points.length!==result.view.points.length;
    ({view,version,events,active:busy}=result);
    if (events[0] && events[0].time!==lastEvent) {
      lastEvent=events[0].time;
      toast(title(events[0].action)+t(events[0].ok?'已完成':'未通过，请查看操作记录',events[0].ok?' completed':' failed. Check activity.'));
      if (!events[0].ok || events[0].action==='plan') page='notes';
    }
    if (changed && !$('ask').open) render();
  } catch (error) {
    if (closed) return;
    if (!view) $('panel').textContent=t('无法读取实例，请核查本机介质与会话。','Cannot read instance. Check the media and local session.');
    else toast(t('暂时无法读取状态，请刷新或重新打开控制台。','Status unavailable. Refresh or reopen the console.'));
  } finally {
    loading=false;
    if (!closed && !submitting && !document.hidden) {
      timer=setTimeout(()=>refresh(),request!==generation?0:busy?1300:14000);
    }
  }
}
function confirmUI(action,point) {
  return new Promise(resolve=>{
    const dialog=$('ask'),critical=['restore','rollback','upgrade','resume'].includes(action);
    const pin=point?point.slice(-6):view.site;
    $('askIcon').innerHTML=glyph(action);
    $('askTitle').textContent=title(action);
    $('askBody').textContent=desc(action);
    $('askDetails').textContent=view.title+' · v'+view.version+'\n'+view.site+(point?'\n'+point:'');
    $('typeLabel').hidden=!critical;
    $('typeLabel').querySelector('span').textContent=t('输入 ','Type ')+pin+t(' 以确认',' to confirm');
    $('typed').value='';
    $('go').disabled=critical;
    $('typed').oninput=()=>{$('go').disabled=critical&&$('typed').value!==pin;};
    $('go').className=action==='restore'?'primary danger':'primary';
    $('go').textContent=action==='plan'?t('开始检查','Run checks'):t('确认操作','Confirm');
    $('cancel').textContent=t('取消','Cancel');
    dialog.returnValue='cancel';
    dialog.onclose=()=>resolve(dialog.returnValue==='ok' && !$('go').disabled);
    dialog.showModal();
    if (critical) $('typed').focus();
    else $('cancel').focus();
  });
}
async function action(id,point=null) {
  if (busy || submitting || closed || $('ask').open || !view) return;
  submitting=true;
  generation++;
  try {
    const prepared = id==='quit' ? null : await call('prepare',{action:id,point,stamp:view.stamp});
    if (!await confirmUI(id,point)) return;
    if (id==='quit') { await call('close'); disconnect(); return; }
    busy=id;
    render();
    await call('confirm',{nonce:prepared.nonce,confirm:id==='restore'?point:view.site});
  } catch {
    busy='';
    if (!closed) toast(t('确认已过期或状态已更改，请重新核对。','Confirmation expired or state changed. Check again.'));
  } finally {
    submitting=false;
    if (!closed) refresh(true);
  }
}
document.addEventListener('click',async event=>{
  const button=event.target.closest('button');
  if (!button || button.disabled) return;
  if (button.dataset.page) { page=button.dataset.page; render(); window.scrollTo(0,0); }
  if (button.dataset.op) await action(button.dataset.op,button.dataset.point||null);
  if (button.id==='report') {
    try {
      const {report}=await call('report');
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob(['\ufeff',report],{type:'text/plain;charset=utf-8'}));
      a.download='onsite-acceptance-'+new Date().toISOString().slice(0,10)+'.txt';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),3000);
    } catch { toast(t('导出失败，请刷新重试。','Export failed. Refresh and retry.')); }
  }
});
$('quit').onclick=()=>action('quit');
$('lang').onclick=()=>{ english=!english; sessionStorage.setItem('onsite-lang',english?'en':'zh'); if(view)render(); };
$('refresh').onclick=()=>refresh(true);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);else clearTimeout(timer);});
refresh();
