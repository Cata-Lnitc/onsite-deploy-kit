import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseOptions, UsageError } from '../src/options.ts';
import { hostAdapter } from '../src/host/index.ts';

test('network output is rejected before collection', () => {
  assert.throws(() => parseOptions(['--out', String.raw`\\example.invalid\reports`]), UsageError);
});

test('drive and duplicate ports are normalized', () => {
  const { requirements } = parseOptions(['--drive', 'd', '--ports', '80,443,80']);
  assert.equal(requirements.targetDrive, 'D:');
  assert.deepEqual(requirements.freeTcpPorts, [80, 443]);
});

test('a port cannot include executable arguments', () => {
  assert.throws(() => parseOptions(['--ports', '123 -invalid']), UsageError);
});

test('missing platform cannot fall back to Windows', () => {
  assert.throws(() => hostAdapter('aix'), /Unsupported host/);
});
