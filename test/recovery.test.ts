import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { generateKeyPairSync, sign } from 'node:crypto';
import { safeRelative } from '../src/core/files.ts';
import { authenticate } from '../src/core/signature.ts';
import { openRecord, sealRecord } from '../src/core/envelope.ts';
import { changeHash, databaseName, initial, migration, newer, validateActive } from '../src/deploy/contracts.ts';
import { parseSite } from '../src/deploy/project.ts';
import spec from '../examples/field-desk/change.json' with { type: 'json' };

test('a signed update cannot authorize an injected column operation', () => {
  assert.throws(() => migration({ ...spec.change, column: 'priority;other' }), /identifier/);
  assert.throws(() => migration({ ...spec.change, sql: 'extra' }), /unexpected settings/);
  assert.throws(() => migration({ ...spec.change, type: 'DROP' }), /column type/);
});

test('migration digest tracks the exact ordered change', () => {
  const value = migration(spec.change);
  assert.notEqual(changeHash(value), changeHash({ ...value, table: 'other' }));
});

test('recovery archives reject tampering and a different site', () => {
  const data = { tickets: ['fictional'] };
  const copy = (key: Buffer) => Buffer.from(key);
  const sealed = sealRecord(data, 'site-a', copy);
  assert.deepEqual(openRecord(sealed, 'site-a', copy), data);
  assert.throws(() => openRecord(sealed, 'site-b', copy), /authentication/);
  sealed[sealed.length - 1] = sealed.at(-1)! ^ 1;
  assert.throws(() => openRecord(sealed, 'site-a', copy), /authentication/);
});

test('signature rejects changed release bytes', () => {
  const key = generateKeyPairSync('ed25519');
  const pem = key.publicKey.export({ format: 'pem', type: 'spki' });
  const input = Buffer.from('example');
  const signature = sign(null, input, key.privateKey);
  authenticate(pem, input, signature);
  assert.throws(() => authenticate(pem, Buffer.from('changed'), signature), /Signature/);
});

test('isolated rehearsal cannot be activated as a live database', () => {
  assert.throws(() => validateActive({ ...initial(), database: 'odk_trial_1234567890abcdef' }), /instance record/);
  assert.throws(() => databaseName('mysql'), /Unmanaged/);
  assert.throws(() => databaseName('other'), /Unmanaged/);
});

test('restore assets stay within their private directory', () => {
  for (const file of ['../data', 'a/../b', 'C:/file', '//share', 'con', 'a:b', 'logs\\file', '/asset']) {
    assert.throws(() => safeRelative(file), /Unsafe/);
  }
});

test('invalid backup intervals fail before changing the instance', () => {
  assert.throws(() => parseSite({ httpPort: 1234, mysqlPort: 2345, backupMinutes: -2 }), /backupMinutes/);
});

test('release versions compare numerically', () => {
  assert.ok(newer('1.10.0', '1.9.0'));
  assert.equal(newer('1.0.0', '1.0.0'), false);
  assert.equal(newer('1.9.0', '1.10.0'), false);
});
