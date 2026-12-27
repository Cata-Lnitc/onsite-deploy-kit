import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import policyData from '../examples/workshop/suite.json' with {type:'json'};
import siteData from '../suite.site.example.json' with {type:'json'};
import { policyOf, portsOf, stationOf } from '../src/suite/config.ts';
import type { Suite } from '../src/suite/config.ts';
import { operationOf } from '../src/suite/control.ts';
import { gateway } from '../src/suite/gateway.ts';
import { canRead } from '../src/suite/release.ts';
import type { Release } from '../src/suite/release.ts';

const policy = policyOf(policyData);
const site = stationOf(siteData,policy);

test('station rejects conflicting and unsolicited runtime overrides',()=>{
  assert.equal(portsOf(site).length,4);
  assert.throws(()=>stationOf({...site,pythonPort:site.mysqlPort},policy));
  assert.throws(()=>stationOf({...site,javaName:'name.test /etc'},policy));
  assert.throws(()=>stationOf({...site,MYSQL_HOST:'remote'},policy));
  assert.throws(()=>policyOf({...policy,initialMiB:policy.heapMiB+1}));
  assert.throws(()=>policyOf({...policy,heapMiB:8192,freeGiB:1}));
  assert.throws(()=>policyOf({...policy,build:7601}));
  assert.throws(()=>policyOf({...policy,prefix:'NODE'}));
  assert.throws(()=>policyOf({...policy,pool:policy.connections}));
  assert.throws(()=>stationOf(site,policyOf({...policy,components:['python']})));
});

test('gateway limits routing to selected private HTTPS hosts',()=>{
  const s={site,policy} as Suite;
  const conf=gateway(s,'127.0.0.1',9443,'192.168.20.12');
  assert.match(conf.caddy,/admin off/);
  assert.match(conf.caddy,/request_header -X-ODK-Ops-Token/);
  assert.match(conf.caddy,/respond @internal 404/);
  assert.ok(!conf.caddy.includes(':' + site.mysqlPort) && !conf.caddy.includes(':' + site.printPort));
  assert.match(conf.rollback!,/IN A 192\.168\.20\.12/);
  assert.throws(()=>gateway(s,'0.0.0.0',443));
  assert.throws(()=>gateway(s,'203.0.113.11',443));
  assert.throws(()=>gateway(s,'127.0.0.1',site.pythonPort!));
});

test('activation rejects unreadable schema and malformed restore intents',()=>{
  const release = {schema:1,readsThrough:2} as Release;
  canRead(release,{schema:2} as Release);
  assert.throws(()=>canRead(release,{schema:3} as Release));
  assert.throws(()=>canRead(release,{schema:0} as Release));
  const op = {id:'c'.repeat(32),action:'restore',point:'d'.repeat(32),expect:null};
  assert.equal(operationOf(op).point,op.point);
  assert.throws(()=>operationOf({...op,point:'../latest'}));
  assert.throws(()=>operationOf({...op,action:'seed'}));
  assert.throws(()=>operationOf({...op,action:'deploy'}));
  assert.throws(()=>operationOf({...op,argv:['--help']}));
});
