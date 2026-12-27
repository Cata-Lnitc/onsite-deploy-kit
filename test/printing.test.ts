import { strict as assert } from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { deviceOf, exampleDevice, jobOf, ledger } from '../src/suite/printing.ts';

const proof = deviceOf(exampleDevice);
const job = jobOf({id:'job-01',device:proof.id,widthMm:70,heightMm:40,text:'SAMPLE'},proof);

test('print claims survive relaunch without automatic replay',()=>{
  const db = new DatabaseSync(':memory:');
  try {
    const q = ledger(db);
    assert.equal(q.enqueue(job).state,'queued');
    assert.equal(q.enqueue(job).state,'queued');
    assert.throws(()=>q.enqueue({...job,text:'OTHER'}));
    const {ticket} = q.claim(proof,job.id);
    assert.throws(()=>q.claim(proof,job.id));
    assert.throws(()=>q.receipt(proof,job.id,ticket,'submitted'));
    const restarted = ledger(db);
    assert.equal(restarted.enqueue(job).state,'uncertain');
    assert.throws(()=>restarted.receipt(proof,job.id,ticket,'proof'));
    assert.equal(restarted.resolve(proof,job.id,'void').state,'void');
    assert.throws(()=>restarted.claim(proof,job.id));
    const second = {...job,id:'job-02'};
    restarted.enqueue(second);
    const claimed=restarted.claim(proof,second.id);
    assert.equal(restarted.receipt(proof,second.id,claimed.ticket,'proof').state,'proof');
    assert.throws(()=>restarted.claim(proof,second.id));
  } finally { db.close(); }
});
test('print format rejects unapproved targets and calibration',()=>{
  assert.throws(()=>deviceOf({...proof,printer:'\\\\remote\\name'}));
  assert.throws(()=>deviceOf({...proof,xMm:11}));
  assert.throws(()=>jobOf({...job,device:'different'},proof));
  assert.throws(()=>jobOf({...job,widthMm:120},proof));
  assert.throws(()=>jobOf({...job,text:'<raw>'},proof));
});
