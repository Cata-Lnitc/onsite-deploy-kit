import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { assess } from '../src/assess.ts';
import { baseline } from '../src/options.ts';
import type { Snapshot } from '../src/model.ts';

const GiB = 1024 ** 3;
function sample(): Snapshot {
  return {
    startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:00:03Z',
    host: {
      manufacturer: 'Example', model: 'Demo', role: 3, hypervisor: false, productType: 3,
      os: 'Windows', build: 20348, revision: 1, architecture: 'x86_64', systemDrive: 'C:',
      lastBoot: null, biosVersion: null, hotfixes: null, clr: '4.0'
    },
    cpu: { models: ['Sample'], sockets: 1, cores: 4, logical: 8, virtualizationFirmware: true,
      samples: [10, 20, 25], intervalMs: 3000 },
    memory: { totalBytes: 16 * GiB, availableBytes: 6 * GiB, modules: [] },
    volumes: [
      { drive: 'C:', sizeBytes: 80 * GiB, freeBytes: 35 * GiB, format: 'NTFS' },
      { drive: 'D:', sizeBytes: 60 * GiB, freeBytes: 4 * GiB, format: 'NTFS' }
    ],
    disks: [{ model: 'Example', sizeBytes: 140 * GiB, status: 'OK' }],
    network: [], services: [], controllers: [], diskShares: 0, occupiedPorts: [],
    runtimeHints: [], activeFamilies: [], unavailable: []
  };
}

test('domain controller blocks even with missing share evidence', () => {
  const s = sample();
  s.host.role = null;
  s.host.productType = 2;
  s.diskShares = null;
  s.unavailable = ['system', 'shares'];
  const result = assess(s, baseline);
  assert.equal(result.verdict, 'block');
  assert.equal(result.findings.find(f => f.id === 'ROLE')?.level, 'block');
  assert.equal(result.findings.find(f => f.id === 'SHARE')?.level, 'review');
});

test('only the requested data volume counts toward capacity', () => {
  const s = sample();
  const result = assess(s, { ...baseline, targetDrive: 'D:' });
  assert.equal(result.verdict, 'block');
  assert.deepEqual(result.findings.filter(f => f.level === 'block').map(f => f.id), ['DISK']);
});

test('unknown listener evidence prevents a pass', () => {
  const s = sample();
  s.occupiedPorts = null;
  const result = assess(s, baseline);
  assert.equal(result.verdict, 'review');
  assert.equal(result.findings.find(f => f.id === 'TCP')?.level, 'review');
});

test('ordinary share triggers review without implying a domain controller', () => {
  const s = sample();
  s.diskShares = 1;
  const result = assess(s, baseline);
  assert.equal(result.verdict, 'review');
  assert.equal(result.findings.find(f => f.id === 'ROLE')?.level, 'pass');
});

test('meeting the exact floors passes the screening', () => {
  const s = sample();
  s.memory.availableBytes = baseline.minAvailableGiB * GiB;
  assert.equal(assess(s, baseline).verdict, 'pass');
});
