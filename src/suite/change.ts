import { existsSync, lstatSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { directory, writeJson } from '../core/files.ts';
import { digest } from '../deploy/integrity.ts';
import { readJson, record } from '../deploy/project.ts';
import { assetFingerprint, captureAssets, newSlot, treeId, writeAssets } from './assets.ts';
import { checkSpace } from './chunks.ts';
import { check, suiteActive, suiteJournal } from './config.ts';
import type { Suite } from './config.ts';
import type { Operation } from './control.ts';
import { flyway, importSql, inspectSeed, newSchema, reviewedSeed, sqlInbox } from './mysql.ts';
import type { Connection } from './mysql.ts';
import { active, activeOf, canRead, edition, installEdition, slotOf, upgradeTarget } from './release.ts';
import type { Active } from './release.ts';
import { capture, checkPoint, clonePoint, storeFor } from './vault.ts';

const inputAssets = join(sqlInbox,'assets');
export function seedInfo(suite: Suite) {
  directory(sqlInbox);
  const sql = suite.site.mysqlPort ? inspectSeed(suite).hash : null;
  const assets = existsSync(inputAssets) ? assetFingerprint(suite,inputAssets) : null;
  check(assets || sql,'Provide a complete staged assets/ tree or reviewed MySQL export');
  return {sql,assets,hash:digest(JSON.stringify({sql,assets}))};
}
function intent(before: Active | null, candidate: Active | null) {
  writeJson(suiteJournal,{before,candidate});
}
export function reconcile(suite: Suite) {
  if (!existsSync(suiteJournal)) return;
  const journal = record(readJson(suiteJournal),['before','candidate']);
  const current = active(suite) ?? null;
  const options = [journal.before,journal.candidate].map(x => x === null ? null : activeOf(x,suite));
  check(options.some(x => JSON.stringify(x) === JSON.stringify(current)),'Unexpected activation history. Manual review required');
  // Atomic pointer is the commit record. Never reapply a partially executed migration.
  unlinkSync(suiteJournal);
}
export function commit(candidate: Active) {
  writeJson(suiteActive,candidate);
  unlinkSync(suiteJournal);
}
export async function first(suite: Suite, c?: Connection) {
  check(!active(suite),'A deployment already exists');
  const app = edition(suite);
  intent(null,null);
  const state: Active = {key:suite.key,release:app.hash,previous:null,schemaRelease:app.hash,
    database:c?'onsite_app':null,slot:newSlot(suite),sequence:1};
  intent(null,state);
  if (c) await flyway(suite,c,state.database!,app,'migrate');
  return state;
}
export async function validateState(suite: Suite,c: Connection | undefined,state: Active) {
  const schema = edition(suite,state.schemaRelease);
  canRead(edition(suite,state.release),schema);
  for (const part of suite.policy.components) directory(join(slotOf(state.slot),part));
  if (c) await flyway(suite,c,state.database!,schema,'validate');
}
export function precheck(suite: Suite, before: Active, op: Operation) {
  if (op.action === 'upgrade') upgradeTarget(suite,before);
  if (op.action === 'rollback') {
    check(before.previous,'No previous version / 没有可回滚版本');
    canRead(edition(suite,before.previous),edition(suite,before.schemaRelease));
  }
  if (op.action === 'seed') check(seedInfo(suite).hash === op.expect, 'Reviewed import fingerprint mismatch');
}
export async function prepare(suite: Suite,c: Connection | undefined,before: Active,op: Operation) {
  const restored = op.action === 'restore' ? await checkPoint(suite,c,op.point!) : null;
  const safe = await capture(suite,c,before);
  intent(before,null);
  let candidate: Active;
  if (op.action === 'upgrade') {
    const next = installEdition(suite,upgradeTarget(suite,before).hash);
    candidate = await clonePoint(suite,c,safe);
    candidate.previous = before.release;
    candidate.release = next.hash;
    if (c) await flyway(suite,c,candidate.database!,next,'migrate');
    candidate.schemaRelease = next.hash;
  } else if (op.action === 'rollback') {
    check(before.previous,'Rollback edition missing');
    // A rollback preserves BOTH stores, including writes after the upgrade. Use
    // a private copy so even a failed down-version startup cannot change live files.
    candidate = await clonePoint(suite,c,safe);
    candidate.release = before.previous;
    candidate.previous = null;
  } else if (op.action === 'seed') {
    const seed = seedInfo(suite);
    check(seed.hash === op.expect, 'Staged data changed');
    const store = storeFor(suite);
    try {
      const groups = seed.assets ? await captureAssets(suite,store,inputAssets) : safe;
      if (seed.assets) check(treeId(groups.assets) === seed.assets,'Seed files changed');
      const slot = await writeAssets(suite,store,groups.assets,groups.databases);
      if (seed.sql) checkSpace(store,2*lstatSync(join(sqlInbox,'source.sql')).size + 64 * 2**20);
      const database = c ? await newSchema(c,false,async name => {
        await importSql(suite,c,name,reviewedSeed(suite,seed.sql!));
        // Existing databases must already carry a valid history. No synthetic baseline.
        await flyway(suite,c,name,edition(suite,before.schemaRelease),'validate');
      }) : null;
      candidate = {...before,slot,database};
    } finally { store.key.fill(0); }
  } else {
    check(restored,'Unknown activation request');
    for (const hash of [restored.state.release,restored.state.schemaRelease,restored.state.previous]) {
      if (hash) installEdition(suite,hash);
    }
    candidate = await clonePoint(suite,c,restored);
  }
  candidate.sequence = before.sequence+1;
  intent(before,candidate);
  await validateState(suite,c,candidate);
  return {candidate,guard:safe.id};
}
