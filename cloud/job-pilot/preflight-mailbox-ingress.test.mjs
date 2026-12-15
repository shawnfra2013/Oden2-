import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { handlePreflightMailbox, inspectPreflightMailboxAlarm, recordPreflightMailboxComment } from "./preflight-mailbox-ingress.mjs";

const ref = "a".repeat(40), job = "b".repeat(32), repo = { id: 1464749309 }, flow = 123, run = 456;
const issue = "https://api.github.com/repos/shawnfra2013/Thread-Private-Bridge/issues/2";
const now = Date.parse("2026-12-15T04:00:00Z"), created = new Date(now - 5000).toISOString();
const identity = job + ":18:" + ref + ":" + flow + ":" + run + ":1:";
const bot = { login: "github-actions[bot]", type: "Bot", id: 99 };
const receipt = { id: 17, body: "threader-tracked-ci:v1:" + identity + "success", issue_url: issue,
  created_at: created, updated_at: created, user: bot };
const enrollment = { id: 16, body: "threader-tracked-ci-armed:v1:" + identity + "registered", user: bot };
const workerSecret = "fake-stage-key-".repeat(4);
function fixture() {
  const rows = [receipt, enrollment], posts = [], values = new Map(), alarms = [];
  const env = { THREAD_STAGING_PREFLIGHT_ACK: "1", THREAD_STAGING_RECEIPT_WEBHOOK_SECRET: workerSecret,
    THREAD_NOTICE_GITHUB_TOKEN: "fixture-only-".repeat(4) };
  const storage = { async get(key) { return values.get(key); }, async put(key, value) { values.set(key, value); },
    async setAlarm(at) { alarms.push(at); } };
  const proof = { id: run, workflow_id: flow, repository: repo, head_repository: repo,
    actor: { id: 78291932 }, pull_requests: [{ number: 18, base: { repo } }], event: "pull_request",
    path: ".github/workflows/threader-staging-preflight.yml", run_attempt: 1, head_sha: ref, status: "completed",
    conclusion: "success" };
  const pr = { number: 18, state: "open", user: { id: 78291932 }, base: { ref: "main", repo },
    head: { repo, sha: ref, ref: "thread/staging-owner-orchestration" } };
  async function fetcher(url, opts) {
    assert.ok(url.startsWith("https://api.github.com/repos/shawnfra2013/Thread-Private-Bridge/"));
    if (opts.method === "POST") {
      assert.ok(url.endsWith("/issues/2/comments"));
      const data = { ...JSON.parse(opts.body), id: 200 + posts.length, user: { id: 321 } };
      posts.push(data); rows.push(data);
      return Response.json(data, { status: 201 });
    }
    assert.equal(opts.method, "GET");
    return Response.json(url.endsWith("/issues/comments/17") ? receipt :
      url.endsWith("/pulls/18") ? pr : url.endsWith("/actions/runs/456") ? proof : rows);
  }
  let calls = 0;
  env.THREAD_JOBS = { getByName(key) {
    assert.equal(key, "preflight-ack:17"); calls++;
    return { recordPreflightMailboxComment(id) { return recordPreflightMailboxComment(storage, env, id, () => now, fetcher); } };
  }};
  return { storage, env, proof, pr, fetcher, posts, alarms, calls: () => calls };
}
function event(key = workerSecret) {
  const body = JSON.stringify({ action: "created", repository: repo,
    issue: { number: 2, pull_request: {} }, comment: receipt });
  const sig = createHmac("sha256", key).update(body).digest("hex");
  return new Request("https://worker.test/staging/preflight-mailbox", { method: "POST", body,
    headers: { "x-github-event": "issue_comment", "x-hub-signature-256": "sha256=" + sig } });
}
test("signed event goes through the Worker, persists Thread ack, and does not duplicate", async () => {
  const f = fixture();
  for (let i = 0; i < 2; i++) assert.equal((await (await handlePreflightMailbox(event(), f.env)).json()).status, "RECORDED");
  assert.equal(f.posts.length, 1);
  assert.match(f.posts[0].body, /^threader-preflight-orchestrator-ack:v1:17:/);
  assert.deepEqual(f.alarms, [now + 30000]);
  const settled = await inspectPreflightMailboxAlarm(f.storage, f.env, () => now + 30000, f.fetcher);
  assert.equal(settled.status, "ACKNOWLEDGED"); assert.equal(f.posts.length, 1);
});
test("ignores disabled or unsigned webhook before touching the Worker journal", async () => {
  const f = fixture();
  assert.equal((await handlePreflightMailbox(event("wrong-secret"), f.env)).status, 401);
  const off = { ...f.env, THREAD_STAGING_PREFLIGHT_ACK: "0" };
  assert.equal((await handlePreflightMailbox(event(), off)).status, 404);
  assert.equal(f.calls(), 0);
});
test("a mismatched authoritative run cannot ack; watchdog stores a separate failure once", async () => {
  const f = fixture(); f.proof.run_attempt = 2;
  assert.equal((await (await handlePreflightMailbox(event(), f.env)).json()).status, "REJECTED");
  assert.equal(f.posts.length, 0);
  assert.equal((await inspectPreflightMailboxAlarm(f.storage, f.env, () => now + 1000, f.fetcher)).status, "WAITING");
  for (let i = 0; i < 2; i++) {
    const r = await inspectPreflightMailboxAlarm(f.storage, f.env, () => now + 30000, f.fetcher);
    assert.equal(r.status, "BLOCKED"); assert.equal(r.notice, "stored");
  }
  assert.equal(f.posts.length, 1);
  assert.match(f.posts[0].body, /^threader-preflight-ack-missed:v1:17:/);
});
