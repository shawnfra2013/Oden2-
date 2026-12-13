import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { init, jobAction } from "./job.mjs";
import { handle } from "./route.mjs";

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
  assert.equal((await result("POST", "/advance/0", 503)).status, "UNVERIFIED");
  const saved = await result("GET", "", 200);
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
