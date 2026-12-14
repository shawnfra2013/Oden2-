import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { initBuilderClaims } from "./builder-claim.mjs";
import { armCodingWatch, initCodingWatch, inspectCodingWatch, matchesCodingWatch, readCodingWatch } from "./coding-watchdog.mjs";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const sql = { exec(statement, ...args) {
    const q = db.prepare(statement);
    return /^(SELECT|.*RETURNING)/s.test(statement) ? { toArray: () => q.all(...args) } : q.run(...args);
  } };
  initBuilderClaims(sql);
  initCodingWatch(sql);
  return {sql};
}
const release = {job_id:"a".repeat(32),revision:"b".repeat(40),builder_run_id:"19",release_run_id:"20",expires_at:101};
const now = 100000;

test("no coding admission before the one-shot alarm is armed; duplicate release does not rearm", async(t)=>{
  const store = fixture(t);
  assert.equal(matchesCodingWatch(readCodingWatch(store, release.job_id), release, now), false);
  await assert.rejects(armCodingWatch(store,release,()=>{throw Error("unavailable");},now),/unavailable/);
  assert.equal(matchesCodingWatch(readCodingWatch(store, release.job_id), release, now), false);
  const deadlines=[];
  assert.equal(await armCodingWatch(store,release,(t)=>deadlines.push(t),now),true);
  assert.equal(await armCodingWatch(store,release,(t)=>deadlines.push(t),now),true);
  assert.deepEqual(deadlines,[101000]);
  assert.equal(matchesCodingWatch(readCodingWatch(store, release.job_id), {...release,builder_run_id:"99"}, now), false);
  assert.equal(matchesCodingWatch(readCodingWatch(store, release.job_id), release, now), true);
});

test("a missed deadline records the owner once and goes idle",async(t)=>{
  const store=fixture(t);
  assert.equal(inspectCodingWatch(store,now),null);
  await armCodingWatch(store,release,()=>{},now);
  assert.equal(inspectCodingWatch(store,now).phase,"armed");
  const result=inspectCodingWatch(store,101000);
  assert.equal(result.phase,"stalled");
  assert.equal(result.waiting_on,"builder");
  assert.equal(result.last_verified,"released");
  assert.equal(inspectCodingWatch(store,101100),null);
});

test("a wrong receipt cannot close the watch; a matching acknowledgment closes without a repeat alarm",async(t)=>{
  const store=fixture(t);
  await armCodingWatch(store,release,()=>{},now);
  const head="c".repeat(40), ack={job_id:release.job_id,candidate_head:head};
  store.sql.exec("INSERT INTO builder_candidate (id,payload) VALUES (?,?)",release.job_id,
    JSON.stringify({candidate_head:head,workflow_run_id:release.builder_run_id}));
  assert.equal(inspectCodingWatch(store,now,{...ack,candidate_head:"d".repeat(40)}).phase,"armed");
  assert.equal(inspectCodingWatch(store,now,ack).phase,"complete");
  assert.equal(inspectCodingWatch(store,101100),null);
});
