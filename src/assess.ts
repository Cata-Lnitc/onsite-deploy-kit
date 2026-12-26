import type { Finding, Level, Requirements, Snapshot, Text } from './model.ts';

const GiB = 1024 ** 3;
export const gib = (bytes: number) => (bytes / GiB).toFixed(2);
export const pair = (zh: string, en: string): Text => ({ zh, en });
export const exitCodes: Record<Level, number> = { pass: 0, review: 2, block: 3 };

function minimum(id: string, value: number | null, threshold: number, label: Text, action: Text): Finding {
  const known = value !== null && Number.isFinite(value);
  const level: Level = !known ? 'review' : value < threshold ? 'block' : 'pass';
  const actual = known ? String(Number(value.toFixed(3))) : '?';
  return {
    id, level,
    evidence: pair(`${label.zh} ${actual}，下限 ${threshold}`, `${label.en} ${actual}, minimum ${threshold}`),
    action: level === 'pass' ? undefined : known ? action :
      pair('由现场负责人补充该项数据，再比较下限。', 'Obtain the missing measurement before comparing it with the minimum.')
  };
}

function checkRole(s: Snapshot): Finding {
  const { role, productType } = s.host;
  const hasService = (name: string) => s.services.some(item => item.name === name);
  if (role === 4 || role === 5 || productType === 2 || hasService('NTDS')) {
    return {
      id: 'ROLE', level: 'block',
      evidence: pair('检测到域控制器角色或目录服务。', 'Domain controller role or directory service detected.'),
      action: pair('保留域服务，另选独立业务主机。', 'Keep directory services isolated and select a separate application host.')
    };
  }
  if (role == null || ![0, 1, 2, 3].includes(role) || (productType !== 1 && productType !== 3) || s.unavailable.includes('services')) {
    return {
      id: 'ROLE', level: 'review',
      evidence: pair('无法完整确认主机角色。', 'Host role checks are incomplete.'),
      action: pair('核对主机用途和服务角色后再选址。', 'Confirm host ownership and roles before assigning this workload.')
    };
  }
  if (['DNS', 'DHCPServer', 'ClusSvc', 'vmms'].some(hasService)) {
    return {
      id: 'ROLE', level: 'review',
      evidence: pair('发现基础设施服务，详见服务清单。', 'Infrastructure services are present. See the service inventory.'),
      action: pair('核对现有负载、故障影响和可用维护窗口。', 'Review existing loads, outage impact and maintenance windows.')
    };
  }
  return { id: 'ROLE', level: 'pass', evidence: pair('未发现域控或指定基础设施角色。', 'No domain controller or selected infrastructure role detected.') };
}

function checkShares(count: number | null): Finding {
  if (count === 0) {
    return { id: 'SHARE', level: 'pass', evidence: pair('未发现普通磁盘共享。', 'No ordinary disk shares detected.') };
  }
  return {
    id: 'SHARE', level: 'review',
    evidence: count == null ? pair('本机共享数量未知。', 'Local disk share count is unknown.') :
      pair(`发现 ${count} 个普通磁盘共享。`, `Found ${count} ordinary disk share(s).`),
    action: pair('请确认共享用途。若承担关键文件服务，优先选独立主机。',
      'Confirm the share workload. Prefer another host for critical file servers.')
  };
}

function checkPorts(occupied: number[] | null, ports: number[]): Finding {
  if (occupied === null) {
    return {
      id: 'TCP', level: 'review', evidence: pair('无法读取 TCP 监听表。', 'TCP listener table unavailable.'),
      action: pair('请现场核对目标端口。', 'Confirm the requested ports on the host.')
    };
  }
  const busy = ports.filter(port => occupied.includes(port));
  if (busy.length) {
    return {
      id: 'TCP', level: 'block',
      evidence: pair(`计划使用的 TCP 端口已监听：${busy.join(', ')}`, `Required TCP ports already listening: ${busy.join(', ')}`),
      action: pair('另选端口并复查，勿直接停止现有服务。', 'Choose different ports and check again. Preserve existing services.')
    };
  }
  return {
    id: 'TCP', level: 'pass',
    evidence: pair(`采样时未见监听：${ports.join(', ')}`, `No listener observed at capture: ${ports.join(', ')}`)
  };
}

export function assess(s: Snapshot, r: Requirements): { verdict: Level; findings: Finding[] } {
  const drive = r.targetDrive ?? s.host.systemDrive;
  const volume = s.volumes.find(item => item.drive === drive);
  const findings: Finding[] = [
    checkRole(s),
    checkShares(s.diskShares),
    minimum('BUILD', s.host.build, r.minBuild, pair('Windows 内部版本', 'Windows build'),
      pair('选择满足应用版本要求的受支持主机。', 'Choose a supported host that meets the application build requirement.')),
    minimum('CPU', s.cpu.logical || null, r.minLogicalCpu, pair('逻辑处理器', 'Logical CPUs'),
      pair('降低并发需求或选择更多可用处理器的主机。', 'Reduce concurrency needs or select a host with more available processors.')),
    minimum('RAM', s.memory.availableBytes / GiB, r.minAvailableGiB, pair('可用内存 GiB', 'Available RAM in GiB'),
      pair('重新核对高峰余量，评估限制工作进程并发或更换主机。',
        'Measure peak headroom and consider limiting worker concurrency or changing hosts.')),
    minimum('DISK', volume ? volume.freeBytes / GiB : null, r.minFreeGiB,
      pair(`${drive ?? '?'} 可用空间 GiB`, `${drive ?? '?'} free space in GiB`),
      pair('换用容量充足的本地卷，另预留解包、回滚和增长空间。',
        'Choose a larger local volume with room for staging, rollback and growth.')),
    checkPorts(s.occupiedPorts, r.freeTcpPorts)
  ];
  if (!volume) {
    const disk = findings.find(f => f.id === 'DISK')!;
    disk.action = pair('核对盘符、挂载和读取权限，仅评估本机固定卷。', 'Check the drive letter, mount and permissions. Only local fixed volumes qualify.');
  }
  const samples = s.cpu.samples;
  if (samples.length < 3 || samples.every(value => value >= 85)) {
    findings.push({
      id: 'LOAD', level: 'review',
      evidence: samples.length < 3 ? pair('CPU 采样不足。', 'Incomplete CPU sample.') :
        pair('三次 CPU 短采样均达到 85%。', 'All three CPU samples reached at least 85%.'),
      action: pair('在繁忙时段重新采样，确认有持续余量。', 'Repeat during peak hours and verify sustained headroom.')
    });
  }
  const diskAlert = s.disks.some(d => d.status && !['OK', 'Unknown'].includes(d.status));
  if (diskAlert || !s.disks.length || s.disks.some(d => !d.status || d.status === 'Unknown')) {
    findings.push({
      id: 'STORAGE', level: 'review',
      evidence: pair('设备状态存在异常或缺项。', 'Disk status is incomplete or indicates a warning.'),
      action: pair('请由存储管理员核对介质和阵列状态。', 'Ask the storage owner to check media and array health.')
    });
  }
  if (s.network.length && s.network.every(n => n.speedBps && n.speedBps <= 100_000_000)) {
    findings.push({
      id: 'LINK', level: 'review',
      evidence: pair('已连接网卡的报告速率均不超过 100 Mbps。', 'All connected adapters report at most 100 Mbps.'),
      action: pair('若频繁传输大文件，核对交换机端口、网线和协商速率，另测实际吞吐。',
        'For large file transfers, check switch ports, cabling and link negotiation. Measure throughput separately.')
    });
  }
  if (s.unavailable.length) {
    findings.push({
      id: 'COVERAGE', level: 'review',
      evidence: pair(`采集未完成：${s.unavailable.join(', ')}`, `Unavailable probes: ${s.unavailable.join(', ')}`),
      action: pair('由授权人员补充缺失信息，保留现有系统权限。', 'Have an authorized operator supply missing evidence under existing system permissions.')
    });
  }
  let verdict: Level = 'pass';
  for (const item of findings) {
    if (exitCodes[item.level] > exitCodes[verdict]) verdict = item.level;
  }
  return { verdict, findings };
}
