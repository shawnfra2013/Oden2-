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

test("a finished watch stays in history without masking the next deadline", async(t)=>{
  const store=fixture(t), alarms=[];
  assert.equal(await armCodingWatch(store,release,(at)=>alarms.push(at),now),true);
  assert.equal(inspectCodingWatch(store,101000).phase,"stalled");
  const next={...release,job_id:"d".repeat(32),builder_run_id:"21",release_run_id:"22",expires_at:103};
  assert.equal(await armCodingWatch(store,next,(at)=>alarms.push(at),101100),true);
  assert.equal(inspectCodingWatch(store,103000)?.job_id,next.job_id);
  assert.equal(readCodingWatch(store,next.job_id).phase,"stalled");
  assert.equal(readCodingWatch(store,release.job_id).phase,"stalled");
  assert.equal(inspectCodingWatch(store,103001),null);
  assert.deepEqual(alarms,[101000,103000]);
});

test("another job cannot replace the active watch alarm", async(t)=>{
  const store=fixture(t), alarms=[];
  assert.equal(await armCodingWatch(store,release,(at)=>alarms.push(at),now),true);
  const competing={...release,job_id:"d".repeat(32),expires_at:103};
  assert.equal(await armCodingWatch(store,competing,(at)=>alarms.push(at),now),false);
  assert.equal(readCodingWatch(store,competing.job_id),null);
  assert.equal(inspectCodingWatch(store,101000)?.job_id,release.job_id);
  assert.deepEqual(alarms,[101000]);
});
