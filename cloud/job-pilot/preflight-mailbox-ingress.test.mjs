import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign } from "node:crypto";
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
  const rows = [receipt, enrollment], posts = [], reads = [], values = new Map(), alarms = [];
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
    reads.push(url);
    const path = new URL(url);
    if (path.pathname.endsWith("/issues/2/comments")) {
      const count = Number(path.searchParams.get("per_page"));
      const page = Number(path.searchParams.get("page") || "1");
      const headers = rows.length > page * count ? { Link: '<https://unused.test>; rel="next"' } : {};
      return Response.json(rows.slice((page - 1) * count, page * count), { headers });
    }
    return Response.json(path.pathname.includes("/issues/comments/") ? rows.find(r => r.id === Number(path.pathname.split("/").at(-1))) :
      url.endsWith("/pulls/18") ? pr : proof);
  }
  let calls = 0;
  env.THREAD_JOBS = { getByName(key) {
    assert.equal(key, "preflight-ack:17"); calls++;
    return { recordPreflightMailboxComment(id) { return recordPreflightMailboxComment(storage, env, id, () => now, fetcher); } };
  }};
  return { storage, env, proof, pr, fetcher, rows, reads, posts, alarms, calls: () => calls };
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

test("GitHub identity binds the relay workflow and exact receipt, once, without a shared key", async () => {
  const f = fixture(), rr = 718, relaySha = "c".repeat(40);
  f.env.THREAD_STAGING_PREFLIGHT_OIDC = "1";
  delete f.env.THREAD_STAGING_RECEIPT_WEBHOOK_SECRET;
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: "jwk" }), kid: "gh-oidc-test", alg: "RS256", use: "sig" };
  const relay = { id: rr, workflow_id: 454159988, path: ".github/workflows/threader-tracked-ci-completion.yml",
    head_branch: "main", event: "workflow_run", run_attempt: 1, status: "in_progress",
    repository: repo, head_repository: repo, actor: { id: 78291932 }, head_sha: relaySha };
  const repository = "shawnfra2013/Thread-Private-Bridge", seconds = Math.floor(now / 1000);
  const claims = { iss: "https://token.actions.githubusercontent.com", sub: "repo:" + repository + ":environment:thread-staging",
    aud: "threader:staging:preflight-receipt-ack:17:456:718:" + ref, repository, repository_id: "1464749309",
    repository_owner_id: "78291932", repository_visibility: "private", actor_id: "78291932",
    ref: "refs/heads/main", ref_type: "branch", event_name: "workflow_run", run_attempt: "1", run_id: String(rr),
    sha: relaySha, workflow_sha: relaySha, workflow_ref: repository + "/" + relay.path + "@refs/heads/main",
    runner_environment: "github-hosted", environment: "thread-staging",
    iat: seconds - 5, nbf: seconds - 5, exp: seconds + 120, jti: "thread-test-jti-012345678" };
  const enc = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = (overrides = {}) => {
    const body = enc({ alg: "RS256", typ: "JWT", kid: key.kid }) + "." + enc({ ...claims, ...overrides });
    return body + "." + sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url");
  };
  const fetcher = (url, opts) => {
    if (url === "https://token.actions.githubusercontent.com/.well-known/jwks")
      return Response.json({ keys: [key] });
    if (url.endsWith("/actions/runs/718")) return Response.json(relay);
    return f.fetcher(url, opts);
  };
  f.env.THREAD_JOBS = { getByName(key) {
    assert.equal(key, "preflight-ack:17");
    return { recordPreflightMailboxOidc(id, relayRun, bearer) {
      return recordPreflightMailboxComment(f.storage, f.env, id, () => now, fetcher, { relayRun, token: bearer });
    }};
  }};
  const send = (jwt, payload = { receiptId: 17, relayRun: rr }) => handlePreflightMailbox(
    new Request("https://worker.test/staging/preflight-mailbox", { method: "POST", body: JSON.stringify(payload),
      headers: { authorization: "Bearer " + jwt, "content-type": "application/json" } }), f.env);
  for (const wrong of [
    { workflow_ref: repository + "/.github/workflows/untrusted.yml@refs/heads/main" },
    { aud: claims.aud.replace(":17:", ":19:") }, { ref: "refs/heads/other" },
    { workflow_sha: "e".repeat(40) }, { run_attempt: "2" }, { environment: "other" },
    { exp: seconds - 1 }, { actor_id: "2" }, { repository_id: "99" },
  ]) assert.equal((await send(token(wrong))).status, 401);
  assert.equal((await handlePreflightMailbox(event(), f.env)).status, 401);
  assert.equal(f.posts.length, 0);
  assert.equal((await (await send(token())).json()).reason, "orchestrator_ack_queued");
  assert.equal((await send(token({ jti: "another-valid-token-id" }))).status, 401);
  assert.equal(f.posts.length, 1);
  assert.equal((await inspectPreflightMailboxAlarm(f.storage, f.env, () => now + 30000, f.fetcher)).status, "ACKNOWLEDGED");
});

test("a mailbox larger than the response cap still finds the exact enrollment on a second bounded page", async () => {
  const f = fixture();
  f.rows.splice(1, 0, ...Array.from({ length: 14 }, (_, i) => ({
    id: 500 + i, user: bot, body: "other-event-" + i, responseMetadata: "x".repeat(10000),
  })));
  assert.ok(JSON.stringify(f.rows).length > 131072);
  assert.equal((await (await handlePreflightMailbox(event(), f.env)).json()).status, "RECORDED");
  assert.equal(f.posts.length, 1);
  const lists = f.reads.map(url => new URL(url)).filter(url => url.pathname.endsWith("/issues/2/comments"));
  assert.deepEqual(lists.map(url => url.searchParams.get("page")), ["1", "2"]);
  assert.ok(lists.every(url => url.searchParams.get("per_page") === "10" && url.searchParams.has("since")));
});

test("an unconfirmed acknowledgment write does not pass and is never sent twice", async () => {
  const f = fixture();
  let attempts = 0;
  const fetcher = (url, opts) => {
    if (opts.method === "POST") {
      attempts++;
      return Response.json({}, { status: 503 });
    }
    return f.fetcher(url, opts);
  };
  const call = () => recordPreflightMailboxComment(f.storage, f.env, 17, () => now, fetcher);
  assert.equal((await call()).status, "UNVERIFIED");
  assert.equal((await call()).status, "UNVERIFIED");
  assert.equal(attempts, 1);
});

test("legacy runtime can read the receipt but an upstream redirect is never followed", async () => {
  for (const redirected of [false, true]) {
    const f = fixture(), requests = [], warnings = [];
    // Capture only this serial fixture's diagnostics.
    const warn = console.warn; console.warn = (...args) => warnings.push(args);
    try {
      const fetcher = (url, opts) => {
        requests.push(url);
        if (opts.redirect !== "manual") throw new TypeError("Unsupported redirect mode");
        return redirected ? new Response(null, { status: 302, headers: { Location: "https://unused.test/" } })
          : f.fetcher(url, opts);
      };
      const result = await recordPreflightMailboxComment(f.storage, f.env, 17, () => now, fetcher);
      assert.equal(result.status, redirected ? "UNVERIFIED" : "RECORDED");
      if (redirected) {
        assert.deepEqual(requests, [issue.replace("/issues/2", "/issues/comments/17")]);
        assert.equal(f.posts.length, 0);
        assert.deepEqual(warnings, [["thread_preflight_mailbox",
          { stage: "comment_read", category: "mailbox_redirect_rejected", status: 302 }]]);
      }
    } finally { console.warn = warn; }
  }
});
