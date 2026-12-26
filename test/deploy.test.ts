import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import project from '../examples/field-desk/project.json' with { type: 'json' };
import site from '../site.example.json' with { type: 'json' };
import { parseProject, parseSite } from '../src/deploy/project.ts';

test('site cannot target an external database', () => {
  assert.throws(() => parseSite({ ...site, mysqlHost: 'example.invalid' }), /unexpected settings/);
});

test('site refuses a shared TCP port', () => {
  assert.throws(() => parseSite({ ...site, mysqlPort: site.httpPort }), /different ports/);
});

test('site rejects command fragments and invalid port numbers', () => {
  for (const httpPort of ['1234 --debug', -8, 0, 80, 65536, 1234.2, null]) {
    assert.throws(() => parseSite({ ...site, httpPort }), /TCP port/);
  }
});

test('health probe is a local path without authority or traversal', () => {
  for (const healthPath of ['https://example.invalid', '//example.invalid', '/a/../b', '/%2e%2e/a', '/a?url=x']) {
    assert.throws(() => parseProject({ ...project, healthPath }), /health path/);
  }
});

test('project cannot supply a shell command', () => {
  assert.throws(() => parseProject({ ...project, preInstall: 'unexpected' }), /unexpected settings/);
});

test('fictional example declares positive resource floors', () => {
  assert.deepEqual(parseProject(project), project);
  assert.deepEqual(parseSite(site), site);
  assert.throws(() => parseProject({ ...project, minAvailableGiB: 0 }), /minimum/);
});

test('Java heap must fit within declared memory headroom', () => {
  assert.throws(() => parseProject({ ...project, maxHeapMiB: 512 }), /Java heap/);
  assert.equal(parseProject({ ...project, minAvailableGiB: 2, maxHeapMiB: 512 }).maxHeapMiB, 512);
});
