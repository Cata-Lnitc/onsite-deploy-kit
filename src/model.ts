export interface Requirements {
  minLogicalCpu: number;
  minAvailableGiB: number;
  minFreeGiB: number;
  minBuild: number;
  targetDrive: string | null;
  freeTcpPorts: number[];
}

export interface InspectionOptions {
  requirements: Requirements;
  output: string;
}

export interface Capture {
  startedAt: string;
  finishedAt: string;
  unavailable: string[];
}

export interface Snapshot extends Capture {
  host: {
    manufacturer: string | null;
    model: string | null;
    role: number | null;
    hypervisor: boolean | null;
    productType: number | null;
    os: string | null;
    build: number | null;
    revision: number | null;
    architecture: string;
    systemDrive: string | null;
    lastBoot: string | null;
    biosVersion: string | null;
    hotfixes: { count: number; examples: string[] } | null;
    clr: string;
  };
  cpu: {
    models: string[];
    sockets: number | null;
    cores: number | null;
    logical: number;
    virtualizationFirmware: boolean | null;
    samples: number[];
    intervalMs: number;
  };
  memory: {
    totalBytes: number;
    availableBytes: number;
    modules: { bytes: number; speedMHz: number | null }[];
  };
  volumes: { drive: string; sizeBytes: number; freeBytes: number; format: string | null }[];
  disks: { model: string; sizeBytes: number | null; status: string | null }[];
  controllers: string[];
  network: { name: string; speedBps: number | null }[];
  services: { name: string; state: string }[];
  diskShares: number | null;
  occupiedPorts: number[] | null;
  runtimeHints: string[];
  activeFamilies: string[];
}

export type HostPlatform = 'win32' | 'linux' | 'darwin';

export interface HostAdapter<P extends HostPlatform, Options, Result extends Capture> {
  readonly platform: P;
  collect(options: Options): Promise<Result>;
}

export type WindowsAdapter = HostAdapter<'win32', InspectionOptions, Snapshot>;

export type Level = 'pass' | 'review' | 'block';
export type Text = { zh: string; en: string };
export interface Finding {
  id: string;
  level: Level;
  evidence: Text;
  action?: Text;
}
export interface Inspection {
  schemaVersion: 1;
  toolVersion: string;
  requirements: Requirements;
  snapshot: Snapshot;
  verdict: Level;
  findings: Finding[];
}
