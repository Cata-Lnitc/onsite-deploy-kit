import { gib, pair } from './assess.ts';
import type { Inspection, Level, Text } from './model.ts';

const verdicts: Record<Level, Text> = {
  pass: pair('可进入试部署评估', 'Candidate for a deployment trial'),
  review: pair('需人工复核', 'Review required'),
  block: pair('暂缓部署', 'Deployment blocked')
};
const labels: Record<Level, Text> = {
  pass: pair('通过', 'PASS'), review: pair('待核', 'REVIEW'), block: pair('阻断', 'BLOCK')
};
const roles: Text[] = [
  pair('独立工作站', 'Standalone workstation'), pair('域成员工作站', 'Member workstation'),
  pair('独立服务器', 'Standalone server'), pair('域成员服务器', 'Member server'),
  pair('备份域控制器', 'Backup domain controller'), pair('主域控制器', 'Primary domain controller')
];

export function render(report: Inspection, lang: keyof Text): string {
  const { host, cpu, memory, volumes, disks, controllers, network, services, runtimeHints } = report.snapshot;
  const { snapshot: s, requirements: r } = report;
  const t = (zh: string, en: string) => lang === 'zh' ? zh : en;
  const unknown = t('未知', 'Unknown');
  const yesNo = (value: boolean | null) => value == null ? unknown : value ? t('是', 'Yes') : t('否', 'No');
  const list = (values: string[]) => values.length ? values.join(' / ') : t('未检出或不可读', 'Not detected or unavailable');
  const heading = (zh: string, en: string) => '\n' + t(zh, en) + '\n' + '─'.repeat(56);
  const lines: string[] = [
    `Onsite Deploy Kit  v${report.toolVersion}  |  ${t('本机环境与部署评估', 'Local inventory and deployment readiness')}`,
    `${t('采集窗口', 'Capture window')}  ${s.startedAt}  →  ${s.finishedAt}  (UTC)`,
    '',
    `${t('结论', 'Verdict')}  ${verdicts[report.verdict][lang]}`,
    t('按本次资源下限和空闲端口要求初筛。上线仍需核实应用兼容性、峰值负载和备份恢复。',
      'Screening uses the requested resource floors and free ports. Confirm application compatibility, peak load and recovery before rollout.'),
    heading('部署条件与改进建议', 'Deployment checks and recommendations')
  ];
  const row = (zh: string, en: string, value: unknown) => {
    lines.push(`${t(zh, en)}  ·  ${value ?? unknown}`);
  };
  for (const level of ['block', 'review', 'pass'] as const) {
    for (const finding of report.findings.filter(f => f.level === level)) {
      lines.push(`[${labels[level][lang]}] ${finding.id}  ${finding.evidence[lang]}`);
      if (finding.action) lines.push(`    → ${finding.action[lang]}`);
    }
  }
  lines.push(heading('主机与系统', 'Host and operating system'));
  row('厂商 / 型号', 'Manufacturer / model', `${host.manufacturer ?? unknown} / ${host.model ?? unknown}`);
  row('角色', 'Role', host.role == null ? unknown : roles[host.role]?.[lang]);
  row('系统', 'OS', host.os);
  row('内部版本', 'Build', host.build == null ? unknown : `${host.build}.${host.revision ?? '?'}`);
  row('系统盘 / 目标盘', 'System / target', `${host.systemDrive ?? unknown} / ${r.targetDrive ?? host.systemDrive ?? unknown}`);
  row('架构', 'Architecture', host.architecture);
  row('上次启动 UTC', 'Last boot UTC', host.lastBoot);
  row('BIOS', 'BIOS', host.biosVersion);
  row('采集引擎', 'Collector', `.NET CLR ${host.clr} / Node.js ${process.versions.node}`);
  row('可见 QFE 修补项数量', 'Visible QFE count', host.hotfixes?.count);
  if (host.hotfixes?.examples.length) row('修补项示例', 'Example KBs', list(host.hotfixes.examples));
  lines.push(t('QFE 仅覆盖部分补丁，未评估安全支持期限。', 'QFE is a partial inventory. OS support status was not evaluated.'));
  lines.push(heading('计算资源与虚拟化', 'Compute and virtualization'));
  row('处理器', 'CPU', list(cpu.models));
  row('插槽 / 核心 / 逻辑处理器', 'Sockets / cores / logical CPUs', `${cpu.sockets ?? '?'} / ${cpu.cores ?? '?'} / ${cpu.logical || '?'}`);
  row('CPU 短采样', 'CPU samples', `${list(cpu.samples.map(n => n + '%'))} (${cpu.intervalMs} ms)`);
  row('固件虚拟化标志', 'Firmware virtualization flag', yesNo(cpu.virtualizationFirmware));
  row('检测到虚拟机监控程序', 'Hypervisor detected', yesNo(host.hypervisor));
  lines.push(t('该标志无法区分虚拟机、宿主机或基于虚拟化的安全功能。', 'This flag alone cannot distinguish a guest, a host or virtualization-based security.'));
  row('内存总量 / 当前可用', 'Total / available RAM', `${gib(memory.totalBytes)} / ${gib(memory.availableBytes)} GiB`);
  row('内存模块', 'Memory modules', list(memory.modules.map(m => `${gib(m.bytes)} GiB @ ${m.speedMHz ?? '?'} MHz`)));
  lines.push(heading('本地存储', 'Local storage'));
  if (!volumes.length) lines.push(unknown);
  for (const v of volumes) {
    lines.push(`${v.drive}  ${v.format ?? unknown}  ${t('可用 / 总量', 'Free / total')}  ${gib(v.freeBytes)} / ${gib(v.sizeBytes)} GiB`);
  }
  row('控制器', 'Controllers', list(controllers));
  for (const d of disks) {
    row('系统可见磁盘', 'OS-visible disk', `${d.model ?? unknown} / ${d.sizeBytes ? gib(d.sizeBytes) + ' GiB' : unknown} / ${d.status ?? unknown}`);
  }
  lines.push(t('同一物理盘可包含多个卷。系统可见磁盘状态不能证明 RAID 或备份健康。',
    'Volumes can share a disk. OS-visible disk status cannot establish RAID or backup health.'));
  lines.push(heading('连接、服务与软件线索', 'Connectivity, services and software hints'));
  row('已连接网卡及标称速率', 'Connected adapters and reported links',
    list(network.map(n => `${n.name} (${n.speedBps ? Math.round(n.speedBps / 1e6) + ' Mbps' : unknown})`)));
  row('普通磁盘共享数量', 'Ordinary disk shares', s.diskShares);
  row('指定系统服务', 'Selected services', list(services.map(service => `${service.name} (${service.state})`)));
  row('计划占用的 TCP 端口', 'Requested free TCP ports', r.freeTcpPorts.join(', '));
  row('当前运行的软件线索', 'Active runtime hints', list(s.activeFamilies));
  row('机器级安装记录', 'Machine-wide install hints', list(runtimeHints));
  lines.push(t('只读取本机监听表。进程名仅作线索，安装记录可能漏掉便携版、用户级或自带运行时。',
    'Ports use the local listener table. Process names are hints. Install records can miss portable, per-user and bundled runtimes.'));
  lines.push(heading('下一步', 'Follow-up'));
  lines.push(
    t('• 按实际应用设置资源下限和端口，在业务高峰重复采样。', '• Set application-specific limits and ports. Repeat at peak load.'),
    t('• 预留解压、数据增长与回退空间，在独立位置验证恢复。', '• Budget for staging, growth and rollback. Verify restoration independently.'),
    t('• 核实所需运行时、权限和访问路径。检测没有连接数据库、共享或外部主机。',
      '• Verify runtimes, permissions and access paths. No database, share or remote host was contacted.')
  );
  return lines.join('\n').replace(/\n/g, '\r\n') + '\r\n';
}
