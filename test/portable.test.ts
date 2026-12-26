import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { servicePlan } from '../src/host/service.ts';
import { parseDarwinListeners, parseLinuxListeners } from '../src/host/unix.ts';
import { fileId, parseNodeSite } from '../src/portable/profile.ts';
import site from '../node.site.example.json' with { type: 'json' };

test('Linux listener filter ignores connected sockets', () => {
  const sample = '  sl  local_address rem_address st\n 0: 0100007F:0050 00000000:0000 0A\n 1: 0100007F:01BB 12345678:0101 01';
  assert.deepEqual([...parseLinuxListeners(sample)], [80]);
  assert.throws(() => parseLinuxListeners('garbled'));
});

test('Darwin listener filter accepts wildcard and loopback addresses', () => {
  const sample = 'Active Internet connections\ntcp4  0  0  127.0.0.1.9000 *.* LISTEN\ntcp6  0  0  *.443  *.* LISTEN\n' +
    'tcp4  0  0  127.0.0.1.8000 127.0.0.1.1234 ESTABLISHED';
  assert.deepEqual([...parseDarwinListeners(sample)], [9000, 443]);
  assert.throws(() => parseDarwinListeners('unexpected'));
});

test('Service templates quote arguments and reject line injection', () => {
  assert.match(servicePlan('darwin', site.siteId, 'node', '/a & b', '/bin/node'), /a &amp; b\/src\/cli\.ts/);
  assert.match(servicePlan('linux', site.siteId, 'node', '/a b', '/bin/node'), /"\/a b\/src\/cli\.ts"/);
  assert.throws(() => servicePlan('linux', site.siteId, 'node', '/a\nb', '/bin/node'));
  assert.throws(() => servicePlan('linux', site.siteId, 'node', '/a%a', '/bin/node'));
});

test('Proxy origin must be one exact HTTPS origin', () => {
  assert.equal(parseNodeSite({ ...site, publicOrigin: 'https://demo.invalid' }).publicOrigin, 'https://demo.invalid');
  for (const publicOrigin of ['http://demo.invalid', 'https://a@demo.invalid', 'https://demo.invalid/a', '*']) {
    assert.throws(() => parseNodeSite({ ...site, publicOrigin }));
  }
});

test('SQLite slots never accept filenames', () => {
  assert.throws(() => fileId('../latest'));
  assert.throws(() => fileId('C:\\directory'));
  assert.equal(fileId('a'.repeat(32)), 'a'.repeat(32));
});
