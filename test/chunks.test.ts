import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import policyData from '../examples/workshop/suite.json' with {type:'json'};
import siteData from '../suite.site.example.json' with {type:'json'};
import { policyOf, stationOf } from '../src/suite/config.ts';
import type { Suite } from '../src/suite/config.ts';
import { decrypt, encrypt } from '../src/suite/chunks.ts';
import { validateIndex } from '../src/suite/vault.ts';

test('encrypted blocks reject altered bytes and cross-site replay',()=>{
  const key = randomBytes(32);
  const plain = Buffer.from('Sample document');
  const encoded = encrypt(key,'site-a:block:1',plain);
  assert.deepEqual(decrypt(key,'site-a:block:1',encoded),plain);
  assert.throws(()=>decrypt(key,'site-b:block:1',encoded));
  assert.throws(()=>decrypt(key,'site-a:block:2',encoded));
  const changed = Buffer.from(encoded);
  changed[13] = changed[13]! ^ 1;
  assert.throws(()=>decrypt(key,'site-a:block:1',changed));
  assert.throws(()=>decrypt(key,'site-a:block:1',encoded.subarray(0,-1)));
});
test('checkpoint index enforces slot scope and exact file accounting',()=>{
  const policy = policyOf(policyData), site = stationOf(siteData,policy);
  const key='d'.repeat(64), id='a'.repeat(32);
  const suite={policy,site,key} as Suite;
  const file={path:'python/example.txt',size:128,hash:key,blocks:[key]};
  const point={id,created:new Date().toISOString(),assets:[file],databases:0,sql:{...file,path:'@sql'},
    proof:key,added:128,reused:128,state:{key,release:key,previous:null,schemaRelease:key,database:'onsite_app',slot:id,sequence:1}};
  assert.equal(validateIndex(suite,id,point).assets.length,1);
  assert.throws(()=>validateIndex(suite,id,{...point,added:129}));
  assert.throws(()=>validateIndex(suite,id,{...point,state:{...point.state,key:'wrong'}}));
  for (const path of ['python/../x','python/a.db-wal','python/a.txt:secret','java/NUL','other/data']) {
    assert.throws(()=>validateIndex(suite,id,{...point,assets:[{...file,path}]}));
  }
  assert.throws(()=>validateIndex(suite,id,{...point,assets:[file,{...file,path:'python/EXAMPLE.TXT'}],reused:256}));
});
