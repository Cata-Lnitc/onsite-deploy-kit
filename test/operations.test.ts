import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { backupWindow } from '../src/core/schedule.ts';
import { summary } from '../src/diagnostics.ts';

test('Backup clock handles exact due time and backwards jumps', () => {
  const at = '2026-01-01T00:00:00.000Z';
  const t = Date.parse(at);
  assert.equal(backupWindow(15, at, t + 899999).due, false);
  assert.equal(backupWindow(15, at, t + 900000).due, true);
  assert.equal(backupWindow(15, at, t - 1).due, true);
  assert.equal(backupWindow(15).due, true);
  assert.throws(() => backupWindow(0, at, t));
});

test('Diagnostic export never echoes synthetic private fields', () => {
  const input = {
    appVersion: 'private-fixture', warning: false, running: true, checked: 'private-fixture',
    minutes: 15, intact: false, site: 'private-fixture', secret: 'private-fixture', message: 'private-fixture'
  };
  const result = summary('node', input);
  assert.equal(JSON.stringify(result).includes('private-fixture'), false);
  assert.equal(result.version, 'unknown');
  assert.equal(result.backup.due, true);
});

test('Missing evidence never becomes a current recovery point', () => {
  const raw = { appVersion: '1.0.0', warning: false, running: false, minutes: 1440, intact: false,
    checked: '2026-01-01T00:00:00.000Z' };
  const res = summary('java', raw, Date.parse(raw.checked));
  assert.equal(res.backup.lastChecked, null);
  assert.equal(res.backup.due, true);
});
