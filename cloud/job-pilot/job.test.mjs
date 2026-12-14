import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { init, jobAction } from "./job.mjs";
import { handle } from "./route.mjs";
import { deliverReportEvent, reportStatus, runReportAlarm, startReport, wakeReport } from "./report.mjs";
import { initSnapshots, snapshotAction } from "./snapshot.mjs";

const id = "a".repeat(32);
const secret = "test-" + "b".repeat(35);
function journal(t) {
  const dir = mkdtempSync(join(tmpdir(), "thread-job-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const name = join(dir, "state.db");
  return () => {
    const db = new DatabaseSync(name);
    const storage = {
      sql: { exec(source, ...args) {
        const s = db.prepare(source);
        if (source.startsWith("SELECT")) return { toArray: () => s.all(...args) };
        s.run(...args);
      } },
      transactionSync(fn) {
        db.exec("BEGIN IMMEDIATE");
        try {
          const value = fn();
          db.exec("COMMIT");
          return value;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        }
      },
    };
    init(storage.sql);
    initSnapshots(storage.sql);
    return { storage, close: () => db.close() };
  };
}

test("a lost response after commit survives reopening and never changes the receipts", (t) => {
  const open = journal(t);
  let j = open();
  assert.equal(jobAction(j.storage, "status", id), null);
  assert.equal(jobAction(j.storage, "advance:0", id), null);
  jobAction(j.storage, "start", id);
  const first = jobAction(j.storage, "advance:0", id);
  assert.equal(first.state, "waiting");
  assert.equal(first.receipts.length, 1);
  assert.deepEqual(jobAction(j.storage, "advance:0", id), first);
  const original = jobAction(j.storage, "advance:1", id);
  j.close();
  j = open();
  try {
    assert.equal(original.state, "done");
    assert.deepEqual(original.receipts.map((x) => x.id), [id + ":0", id + ":1"]);
    assert.deepEqual(original.receipts[0], first.receipts[0]);
    assert.equal(original.receipts[1].evidence.verified_checkpoint, id + ":0");
    for (const action of ["start", "advance:0", "advance:1", "status"]) assert.deepEqual(jobAction(j.storage, action, id), original);
    assert.equal(jobAction(j.storage, "status", "e".repeat(32)), null);
  } finally { j.close(); }
});

test("a failure before commit rolls back even after a write, then the same ID resumes", (t) => {
  const open = journal(t);
  let j = open();
  const started = jobAction(j.storage, "start", id);
  const fail = { ...j.storage, transactionSync: (fn) => j.storage.transactionSync(() => {
    fn();
    throw Error("simulated interruption before commit");
  }) };
  assert.throws(() => jobAction(fail, "advance:0", id), /simulated interruption/);
  j.close();
  j = open();
  try {
    assert.deepEqual(jobAction(j.storage, "status", id), started);
    assert.equal(jobAction(j.storage, "advance:1", id).blocked_reason, "checkpoint_required");
    assert.deepEqual(jobAction(j.storage, "status", id), started);
    assert.equal(jobAction(j.storage, "advance:0", id).receipts.length, 1);
    assert.equal(jobAction(j.storage, "advance:1", id).state, "done");
  } finally { j.close(); }
});

test("authentication and method checks precede any access to the journal", async () => {
  const touched = [];
  const env = { THREAD_JOB_PILOT: "1", THREAD_JOB_SECRET: secret, THREAD_JOBS: {
    getByName(name) { touched.push(name); return { invoke: () => null }; },
  } };
  const req = (path, opts = {}) => new Request("https://test.invalid" + path, {
    headers: { Authorization: "Bearer " + secret }, ...opts,
  });
  const path = "/jobs/" + id;
  assert.equal((await handle(req(path), { ...env, THREAD_JOB_PILOT: "0" })).status, 404);
  assert.equal((await handle(req(path, { headers: {} }), env)).status, 401);
  assert.equal((await handle(req(path + "/advance/0"), env)).status, 405);
  assert.equal((await handle(req(path, { method: "POST", body: "not empty" }), env)).status, 400);
  assert.equal((await handle(req(path + "?x=1"), env)).status, 404);
  assert.deepEqual(touched, []);
  assert.equal((await handle(req(path), env)).status, 404);
  assert.deepEqual(touched, [id]);
});

test("journal exception is explicit and redacted, never a claimed result", async () => {
  const env = { THREAD_JOB_PILOT: "1", THREAD_JOB_SECRET: secret, THREAD_JOBS: {
    getByName() { throw Error("fixture internal details"); },
  } };
  const response = await handle(new Request("https://test.invalid/jobs/" + id, {
    headers: { Authorization: "Bearer " + secret },
  }), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "UNVERIFIED", reason: "journal_result_unavailable", job_id: id,
  });
});

test("request-to-disk recovery handles replays, disorder and a lost acknowledgment", async (t) => {
  const open = journal(t);
  let loseReply = false;
  const env = { THREAD_JOB_PILOT: "1", THREAD_JOB_SECRET: secret, THREAD_JOBS: {
    getByName(name) {
      assert.equal(name, id);
      return { async invoke(action, jobId) {
        // Reopen the same database every time; no in-memory result can satisfy the test.
        const j = open();
        try {
          const value = jobAction(j.storage, action, jobId);
          if (loseReply && action === "advance:0") {
            loseReply = false;
            throw Error("discarded after durable commit");
          }
          return value;
        } finally { j.close(); }
      } };
    },
  } };
  const request = (method, path = "") => handle(new Request("https://test.invalid/jobs/" + id + path, {
    method, headers: { Authorization: "Bearer " + secret },
  }), env);
  const result = async (method, path, expected) => {
    const response = await request(method, path);
    assert.equal(response.status, expected);
    return response.json();
  };
  assert.equal((await request("GET")).status, 404);
  const started = await result("POST", "", 200);
  assert.equal((await result("POST", "/advance/1", 409)).blocked_reason, "checkpoint_required");
  assert.deepEqual(await result("GET", "", 200), started);

  loseReply = true;
  const recovered = await request("POST", "/advance/0");
  assert.equal(recovered.status, 200);
  assert.equal(recovered.headers.get("X-Thread-Result"), "reconciled");
  const recoveredBody = await recovered.json();
  const saved = await result("GET", "", 200);
  assert.deepEqual(recoveredBody, saved);
  assert.equal(saved.state, "waiting");
  assert.equal(saved.receipts.length, 1);
  const historical = await Promise.all(Array.from({ length: 16 }, () => result("POST", "/advance/0", 200)));
  for (const replay of historical) assert.deepEqual(replay, saved);

  const endings = await Promise.all(Array.from({ length: 16 }, () => result("POST", "/advance/1", 200)));
  const complete = endings[0];
  assert.equal(complete.state, "done");
  assert.deepEqual(complete.receipts.map((receipt) => receipt.id), [id + ":0", id + ":1"]);
  assert.deepEqual(complete.receipts[0], saved.receipts[0]);
  for (const replay of endings) assert.deepEqual(replay, complete);
  assert.deepEqual(await result("GET", "", 200), complete);
});

test("a receipt returned for the wrong job never becomes a successful response", async () => {
  const env = { THREAD_JOB_PILOT: "1", THREAD_JOB_SECRET: secret, THREAD_JOBS: {
    getByName() { return { async invoke() { return { job_id: "b".repeat(32), state: "done" }; } }; },
  } };
  const response = await handle(new Request("https://test.invalid/jobs/" + id, {
    headers: { Authorization: "Bearer " + secret },
  }), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    status: "UNVERIFIED", reason: "journal_result_mismatch", job_id: id,
  });
});

test("snapshot receipt publishing is separate, replay-safe and expires in place", async (t) => {
  const open = journal(t);
  const publisher = "publisher-" + "c".repeat(35);
  const url = "https://test.invalid/snapshots/" + id;
  const observed = new Date(Date.now() - 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const evidence = {
    status: "PASS", reason: "exact_source_check_passed",
    run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/41",
    snapshot_run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/42",
    artifact_id: 43, artifact_digest: "sha256:" + "e".repeat(64),
    producer_revision: "a".repeat(40), expected_main_revision: "b".repeat(40),
    observed_at_utc: observed,
  };
  const seen = [];
  const env = {
    THREAD_JOB_PILOT: "1", THREAD_SNAPSHOT_INTAKE: "1", THREAD_JOB_SECRET: secret,
    THREAD_EVIDENCE_SECRET: publisher, THREAD_JOBS: {
      getByName(name) {
        seen.push(name);
        return { snapshot(action, jobId, data) {
          const j = open();
          try { return snapshotAction(j.storage, action, jobId, data); } finally { j.close(); }
        } };
      },
    },
  };
  function request(method, given, body, settings = env) {
    return handle(new Request(url, {
      method, headers: { Authorization: "Bearer " + given, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), settings);
  }
  assert.equal((await request("POST", publisher, evidence, { ...env, THREAD_SNAPSHOT_INTAKE: "0" })).status, 404);
  assert.equal((await request("POST", secret, evidence)).status, 401);
  assert.equal((await request("GET", publisher)).status, 401);
  assert.equal((await request("POST", publisher, { ...evidence, artifact_digest: "bad" })).status, 400);
  assert.equal((await request("POST", publisher, { ...evidence, run_url: "https://invalid.example" })).status, 400);
  assert.equal((await request("POST", publisher, { ...evidence, extra: "x".repeat(2100) })).status, 400);
  assert.deepEqual(seen, []);
  assert.equal((await request("GET", secret)).status, 404);
  const boundUrl = "https://test.invalid/snapshots/latest?revision=" + evidence.expected_main_revision;
  assert.equal((await handle(new Request(boundUrl), env)).status, 401);
  const empty = await handle(new Request(boundUrl, {
    headers: { Authorization: "Bearer " + secret },
  }), env);
  assert.deepEqual(await empty.json(), {
    status: "UNVERIFIED", reason: "snapshot_not_found",
    expected_main_revision: evidence.expected_main_revision, latest_observation: null, last_good_receipt: null,
  });
  const first = await request("POST", publisher, evidence);
  assert.equal(first.status, 200);
  const saved = await first.json();
  assert.deepEqual(saved, { status: "PASS", job_id: id, receipt: evidence });
  assert.deepEqual(await (await request("POST", publisher, evidence)).json(), saved);
  const changed = await request("POST", publisher, { ...evidence, artifact_id: 44 });
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).reason, "snapshot_receipt_conflict");
  assert.deepEqual(await (await request("GET", secret)).json(), saved);
  assert.ok(seen.includes("snapshot:project"));
  assert.ok(seen.every((name) => ["snapshot:project", "snapshot:" + id].includes(name)));
  const current = await handle(new Request("https://test.invalid/snapshots/latest", {
    headers: { Authorization: "Bearer " + secret },
  }), env);
  assert.equal(current.status, 200);
  assert.deepEqual((await current.json()).latest_observation, evidence);
  const latestFor = (query) => handle(new Request("https://test.invalid/snapshots/latest" + query, {
    headers: { Authorization: "Bearer " + secret },
  }), env);
  const target = evidence.expected_main_revision;
  const exact = await latestFor("?revision=" + target);
  assert.equal(exact.status, 200);
  assert.equal((await exact.json()).status, "PASS");
  const elsewhere = await latestFor("?revision=" + "e".repeat(40));
  assert.equal(elsewhere.status, 200);
  const unmatched = await elsewhere.json();
  assert.equal(unmatched.status, "UNVERIFIED");
  assert.equal(unmatched.reason, "snapshot_revision_mismatch");
  assert.deepEqual(unmatched.last_good_receipt, evidence);
  assert.equal((await latestFor("?revision=nope")).status, 400);
  assert.equal((await latestFor("?revision=" + target + "&revision=" + target)).status, 400);


  const j = open();
  try {
    const later = Date.parse(observed) + 37 * 60 * 60 * 1000;
    const expired = snapshotAction(j.storage, "read", id, null, later);
    assert.equal(expired.status, "UNVERIFIED");
    assert.equal(expired.reason, "stored_snapshot_stale");
    assert.deepEqual(expired.last_verified_receipt, evidence);
  } finally { j.close(); }
});

test("a new pending or failed observation replaces green without erasing it", (t) => {
  const open = journal(t);
  const now = Date.parse("2026-12-13T10:00:00Z");
  const before = {
    status: "PASS", reason: "exact_source_check_passed",
    run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/41",
    snapshot_run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/42",
    artifact_id: 43, artifact_digest: "sha256:" + "e".repeat(64),
    producer_revision: "a".repeat(40), expected_main_revision: "b".repeat(40),
    observed_at_utc: "2026-12-13T09:00:00Z",
  };
  const failed = { ...before, status: "FAIL", reason: "exact_source_check_failed",
    artifact_id: 44, observed_at_utc: "2026-12-13T09:30:00Z" };
  const lateGood = { ...before, artifact_id: 45, observed_at_utc: "2026-12-13T09:15:00Z" };
  const a = "a".repeat(32), b = "b".repeat(32), c = "c".repeat(32), d = "d".repeat(32);
  let journalRef = open();
  const pending = { ...before, status: "PENDING", reason: "exact_run_not_complete",
    expected_main_revision: "c".repeat(40), artifact_id: 47, observed_at_utc: "2026-12-13T09:20:00Z" };
  failed.expected_main_revision = pending.expected_main_revision;
  assert.equal(snapshotAction(journalRef.storage, "publish", a, before, now).status, "PASS");
  const pendingId = "e".repeat(32);
  assert.equal(snapshotAction(journalRef.storage, "publish", pendingId, pending, now).status, "PENDING");
  const waiting = snapshotAction(journalRef.storage, "latest", "latest", null, now);
  assert.equal(waiting.status, "PENDING");
  assert.deepEqual(waiting.latest_observation, pending);
  assert.deepEqual(waiting.last_good_receipt, before);
  assert.equal(snapshotAction(journalRef.storage, "publish", b, failed, now).status, "FAIL");
  assert.equal(snapshotAction(journalRef.storage, "publish", c, lateGood, now).status, "PASS");
  journalRef.close();
  journalRef = open();
  try {
    const result = snapshotAction(journalRef.storage, "latest", "latest", null, now);
    assert.equal(result.status, "FAIL");
    assert.deepEqual(result.latest_observation, failed);
    assert.deepEqual(result.last_good_receipt, lateGood);
    assert.deepEqual(snapshotAction(journalRef.storage, "read", a, null, now).receipt, before);
    const conflict = snapshotAction(journalRef.storage, "publish", d,
      { ...lateGood, observed_at_utc: failed.observed_at_utc }, now);
    assert.equal(conflict.reason, "snapshot_observation_time_conflict");
    assert.deepEqual(snapshotAction(journalRef.storage, "latest", "latest", null, now), result);
    assert.equal(snapshotAction(journalRef.storage, "read", pendingId, null, now).status, "PENDING");
    const newer = { ...before, expected_main_revision: pending.expected_main_revision, artifact_id: 46, observed_at_utc: "2026-12-13T09:50:00Z" };
    assert.equal(snapshotAction(journalRef.storage, "publish", d, newer, now).status, "PASS");
    const recovered = snapshotAction(journalRef.storage, "latest", "latest", null, now);
    assert.equal(recovered.status, "PASS");
    assert.deepEqual(recovered.last_good_receipt, newer);
    assert.deepEqual(snapshotAction(journalRef.storage, "read", b, null, now).receipt, failed);
    assert.equal(snapshotAction(journalRef.storage, "latest", "latest", null, now + 37 * 3600000).status,
      "UNVERIFIED");
  } finally { journalRef.close(); }
});

test("uncertain step never replays the write or returns an earlier checkpoint as proof", async (t) => {
  const open = journal(t);
  const j = open();
  t.after(() => j.close());
  jobAction(j.storage, "start", id);
  jobAction(j.storage, "advance:0", id);
  const calls = [];
  const env = { THREAD_JOB_PILOT: "1", THREAD_JOB_SECRET: secret, THREAD_JOBS: {
    getByName(name) {
      assert.equal(name, id);
      return { invoke(action, jobId) {
        calls.push(action);
        if (action !== "status") throw Error("lost before commit");
        return jobAction(j.storage, action, jobId);
      } };
    },
  } };
  const response = await handle(new Request("https://test.invalid/jobs/" + id + "/advance/1", {
    method: "POST", headers: { Authorization: "Bearer " + secret },
  }), env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).status, "UNVERIFIED");
  assert.deepEqual(calls, ["advance:1", "status"]);
  assert.equal(jobAction(j.storage, "status", id).receipts.length, 1);
});

test("one Start yields one report despite an interrupted checkpoint and duplicate wake", async (t) => {
  const open = journal(t);
  const now = Date.parse("2026-12-13T10:30:00Z");
  const revision = "a".repeat(40);
  const latest_observation = {
    status: "FAIL", reason: "exact_source_check_failed",
    run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/41",
    snapshot_run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/42",
    artifact_id: 43, artifact_digest: "sha256:" + "e".repeat(64), producer_revision: "b".repeat(40),
    expected_main_revision: revision, observed_at_utc: "2026-12-13T10:29:00Z",
  };
  let j = open();
  let calls = 0;
  let failAlarm = false;
  const env = { THREAD_JOB_PILOT: "1", THREAD_SNAPSHOT_INTAKE: "1", THREAD_REPORT_PILOT: "1",
    THREAD_JOB_SECRET: secret, THREAD_JOBS: {
      getByName(name) {
        if (name === "snapshot:project") return { snapshot: () => ({ status: "FAIL", latest_observation }) };
        assert.equal(name, "report:" + id);
        return {
          readReport: () => reportStatus(j.storage, now),
          async startReport(jobId, evidence) {
            await startReport({ ...j.storage, sync: async () => {}, setAlarm: async () => {
              if (failAlarm) throw Error("alarm unavailable");
              calls++;
            } }, jobId, evidence, now);
            throw Error("response lost after start was stored");
          },
        };
      },
    },
  };
  const request = (method, suffix = "", config = env) => handle(new Request(
    "https://test.invalid/reports/" + id + suffix, { method, headers: { Authorization: "Bearer " + secret } },
  ), config);
  try {
    assert.equal((await request("GET", "", { ...env, THREAD_REPORT_PILOT: "0" })).status, 404);
    const missingRpc = await request("GET", "", { ...env, THREAD_JOBS: { getByName: () => ({}) } });
    assert.equal(missingRpc.status, 503);
    assert.equal((await missingRpc.json()).reason, "report_binding_missing");
    assert.equal((await request("POST", "?revision=" + "c".repeat(40))).status, 409);
    assert.equal(calls, 0);
    const missingSnapshot = await request("POST", "?revision=" + revision, {
      ...env, THREAD_JOBS: { getByName: (name) => name === "snapshot:project" ? {} : env.THREAD_JOBS.getByName(name) },
    });
    assert.equal(missingSnapshot.status, 503);
    assert.equal((await missingSnapshot.json()).reason, "snapshot_binding_missing");
    const missingAlarm = await startReport(j.storage, id, latest_observation, now);
    assert.equal(missingAlarm.reason, "alarm_binding_missing");
    assert.equal(reportStatus(j.storage, now), null);
    failAlarm = true;
    assert.equal((await request("POST", "?revision=" + revision)).status, 503);
    assert.equal(reportStatus(j.storage, now), null);
    failAlarm = false;
    assert.equal((await request("POST", "?revision=" + revision)).status, 202);
    assert.equal((await request("POST", "?revision=" + revision)).status, 202);
    assert.equal(calls, 1);
    assert.equal((await request("GET")).status, 202);
    assert.equal(reportStatus(j.storage, now + 300_000).phase, "unverified");
    for (const key of ["THREAD_JOB_PILOT", "THREAD_SNAPSHOT_INTAKE", "THREAD_REPORT_PILOT"]) {
      await runReportAlarm({ ...j.storage, sync: async () => {} }, { ...env, [key]: "0" }, now);
      assert.equal(reportStatus(j.storage, now).checkpoint, null);
    }
    await assert.rejects(wakeReport({ ...j.storage, sync: async () => { throw Error("restart"); } }, now),
      /restart/);
    assert.equal(reportStatus(j.storage, now).checkpoint, id + ":evidence");
    assert.equal(reportStatus(j.storage, now).result, null);
    assert.equal(reportStatus(j.storage, now).event, undefined);
    j.close();
    j = open();
    const resumed = { ...j.storage, sync: async () => {} };
    await runReportAlarm(resumed, env, now + 1000);
    const done = await (await request("GET")).json();
    assert.equal(done.phase, "done");
    assert.deepEqual(done.result, { id: id + ":report", revision, status: "FAIL",
      source_run_url: latest_observation.run_url });
    assert.deepEqual(done.event, { schema: 1, type: "thread.report.terminal", event_id: id + ":terminal",
      job_id: id, revision, phase: "done", receipt_id: done.result.id, at: new Date(now + 1000).toISOString() });
    await wakeReport(resumed, now + 2000);
    assert.deepEqual(await (await request("GET")).json(), done);
    assert.equal((await request("POST", "?revision=" + "c".repeat(40))).status, 409);
    assert.equal(calls, 1);
    let posted = 0, remote = null;
    const noticeEnv = { THREAD_NOTICE_PILOT: "1", THREAD_NOTICE_JOB_ID: id, THREAD_NOTICE_GITHUB_TOKEN: "github_pat_" + "x".repeat(40) };
    async function github(endpoint, options) {
      assert.ok(endpoint.startsWith("https://api.github.com/repos/shawnfra2013/Odin-private-bridge/issues/2/comments"));
      assert.equal(options.redirect, "manual");
      if (options.method !== "POST") return Response.json(remote ? [remote] : []);
      assert.equal(reportStatus(j.storage, now).delivery.state, "submitting");
      posted++;
      remote = { id: 101, user: { login: "shawnfra2013" }, body: JSON.parse(options.body).body };
      assert.equal(remote.body, "thread-terminal:v1:" + id + ":terminal:" + revision);
      throw Error("response was lost after delivery");
    }
    await deliverReportEvent(resumed, {}, github);
    await deliverReportEvent(resumed, { ...noticeEnv, THREAD_NOTICE_JOB_ID: "c".repeat(32) }, github);
    assert.equal(posted, 0);
    assert.equal(reportStatus(j.storage, now).delivery, undefined);
    await deliverReportEvent(resumed, { THREAD_NOTICE_PILOT: "1", THREAD_NOTICE_JOB_ID: id }, github);
    assert.equal(reportStatus(j.storage, now).delivery.reason, "notice_credential_missing");
    await deliverReportEvent(resumed, noticeEnv, async (_url, options) => {
      assert.equal(options.redirect, "manual");
      assert.equal(options.method, undefined);
      return new Response(null, { status: 302, headers: { Location: "https://example.invalid/" } });
    });
    assert.deepEqual(reportStatus(j.storage, now).delivery,
      { state: "blocked", reason: "notice_lookup_unavailable" });
    await deliverReportEvent(resumed, noticeEnv, async () => { throw Error("lookup unavailable"); });
    assert.deepEqual(reportStatus(j.storage, now).delivery,
      { state: "blocked", reason: "notice_lookup_transport_failed" });
    await deliverReportEvent(resumed, noticeEnv, github);
    assert.deepEqual(reportStatus(j.storage, now).delivery,
      { state: "unverified", reason: "notice_post_unconfirmed" });
    j.close();
    j = open();
    const restored = { ...j.storage, sync: async () => {} };
    await deliverReportEvent(restored, noticeEnv, async () => new Response(null, { status: 503 }));
    assert.equal(reportStatus(j.storage, now).delivery.state, "unverified");
    await deliverReportEvent(restored, noticeEnv, github);
    await deliverReportEvent(restored, noticeEnv, github);
    assert.equal(posted, 1);
    assert.deepEqual(reportStatus(j.storage, now).delivery, { state: "posted", comment_id: 101 });
  } finally { j.close(); }
  const late = journal(t)();
  try {
    const storage = { ...late.storage, setAlarm: async () => {}, sync: async () => {} };
    await startReport(storage, id, latest_observation, now);
    assert.equal(reportStatus(storage, now + 300_000).event, undefined);
    await runReportAlarm(storage, env, now + 300_000);
    const expired = reportStatus(storage, now + 300_000);
    assert.equal(expired.phase, "unverified");
    assert.equal(expired.event.event_id, id + ":terminal");
    assert.equal(expired.event.receipt_id, null);
    await runReportAlarm(storage, env, now + 301_000);
    assert.deepEqual(reportStatus(storage, now + 301_000), expired);
  } finally { late.close(); }
});

test("a delayed pending report cannot replace a terminal report for the same run and revision", (t) => {
  const open = journal(t);
  const now = Date.parse("2026-12-13T10:00:00Z");
  const completed = {
    status: "PASS", reason: "exact_source_check_passed",
    run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/51",
    snapshot_run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/52",
    artifact_id: 53, artifact_digest: "sha256:" + "e".repeat(64),
    producer_revision: "a".repeat(40), expected_main_revision: "b".repeat(40),
    observed_at_utc: "2026-12-13T09:00:00Z",
  };
  const late = { ...completed, status: "PENDING", reason: "exact_run_not_complete",
    artifact_id: 54, observed_at_utc: "2026-12-13T09:30:00Z" };
  let ref = open();
  assert.equal(snapshotAction(ref.storage, "publish", "1".repeat(32), completed, now).status, "PASS");
  ref.close();
  ref = open();
  try {
    assert.equal(snapshotAction(ref.storage, "publish", "2".repeat(32), late, now).reason,
      "snapshot_run_already_terminal");
    assert.equal(snapshotAction(ref.storage, "latest", "latest", null, now).status, "PASS");
    const differentRun = { ...late, run_url: "https://github.com/shawnfra2013/Oden2-/actions/runs/55" };
    assert.equal(snapshotAction(ref.storage, "publish", "3".repeat(32), differentRun, now).status, "PENDING");
    snapshotAction(ref.storage, "publish", "4".repeat(32), { ...late, observed_at_utc: "2026-12-13T09:45:00Z" }, now);
    assert.deepEqual(snapshotAction(ref.storage, "latest", "latest", null, now).latest_observation, differentRun);
  } finally {
    ref.close();
  }
});
