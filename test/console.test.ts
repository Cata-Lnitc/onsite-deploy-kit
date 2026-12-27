import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { acceptance, order, stamp } from '../src/console/model.ts';
import type { View } from '../src/console/model.ts';
import { validBrowser } from '../src/console/server.ts';

test('local console restricts browser authority and operation arguments',()=>{
  const host='127.0.0.1:40990', origin='http://'+host;
  assert.equal(validBrowser(host,origin,host,'Bearer example','example'),true);
  assert.equal(validBrowser(host,'https://example.test',host,'Bearer example','example'),false);
  assert.equal(validBrowser('untrusted.test',origin,host,'Bearer example','example'),false);
  assert.equal(validBrowser(host,origin,host,undefined,'example'),false);
  assert.notEqual(stamp('site','ready',5),stamp('site','ready',6));
  const id='1'.repeat(32);
  const view={kind:'node',points:[{id,created:null}]} as View;
  assert.deepEqual(order('restore',id,view),['node-app','restore','--point',id,'--confirm',id]);
  assert.throws(()=>order('restore','2'.repeat(32),view));
  assert.throws(()=>order('upgrade',null,view));
  assert.throws(()=>order('exec',null,view));
});
test('acceptance report omits free text and unrelated restore checks',()=>{
  const view:View={kind:'suite',version:'1.0.0',site:'hidden',title:'hidden',phase:'ready',interval:30,stamp:'hidden',components:[],points:[]};
  const report=acceptance(view,[{action:'restore-check',ok:true,time:'2020-01-01',point:'c'.repeat(32),note:'sensitive'}]);
  assert.doesNotMatch(report,/hidden|sensitive|c{32}/);
  assert.match(report,/this session   0/);
});
