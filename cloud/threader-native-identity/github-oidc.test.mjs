import { armCodingWatch, initCodingWatch } from "../job-pilot/coding-watchdog.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { handle } from "../job-pilot/route.mjs";
import { authorizeHeldBuilder, enrollWorkflowRevision, claimBuilder, initBuilderClaims, submitBuilderCandidate, receiveConfirmerVerdict, consumeConfirmerVerdict, releaseBuilder } from "../job-pilot/builder-claim.mjs";
import { verifyGitHubRun } from "./github-oidc.mjs";

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const key = { ...keys.publicKey.export({ format: "jwk" }), kid: "github-test-1", use: "sig", alg: "RS256" };
const now = 1800000000;
const pin = { repository: "owner/private-bridge", repositoryId: "123", ownerId: "456", actorId: "789",
  workflow: ".github/workflows/threader-proof.yml", workflowSha: "b".repeat(40), runId: "80",
  sourceRevision: "a".repeat(40) };
const aud = "threader:staging:source-check:80:" + pin.sourceRevision;
const claims = { aud, iss: "https://token.actions.githubusercontent.com",
  sub: "repo:owner/private-bridge:ref:refs/heads/main", repository: pin.repository, repository_id: pin.repositoryId,
  repository_owner_id: pin.ownerId, repository_visibility: "private", actor_id: pin.actorId,
  ref: "refs/heads/main", ref_type: "branch", event_name: "workflow_dispatch", run_attempt: "1", run_id: pin.runId,
  sha: pin.workflowSha, workflow_sha: pin.workflowSha, workflow_ref: pin.repository + "/" + pin.workflow + "@refs/heads/main",
  runner_environment: "github-hosted", jti: "188eb37f-1f7b-4c8d-9d77-6549641436d9", iat: now - 5, nbf: now - 5, exp: now + 295 };
const head = { alg: "RS256", kid: key.kid, typ: "JWT" };
const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = (c = claims, h = head, signer = keys.privateKey) => {
  const input = encode(h) + "." + encode(c);
  return input + "." + sign("RSA-SHA256", Buffer.from(input), signer).toString("base64url");
};
const options = () => {
  const seen = new Set();
  return { now, fetchKeys: async (url, init) => {
    assert.equal(url, "https://token.actions.githubusercontent.com/.well-known/jwks");
    assert.equal(init.redirect, "manual");
    return Response.json({ keys: [key] });
  }, claimOnce: async (run, id, expires) => {
    assert.equal(run, pin.repositoryId + ":" + pin.runId);
    assert.ok(id);
    assert.equal(expires, now + 295);
    if (seen.has(run) || seen.has(id)) return false;
    seen.add(run); seen.add(id);
    return true;
  } };
};

test("accepts one signed, exact owner workflow identity and rejects a fresh token for the same run", async () => {
  const o = options();
  assert.deepEqual(await verifyGitHubRun(token(), pin, o),
    { runId: pin.runId, workflowSha: pin.workflowSha, sourceRevision: pin.sourceRevision });
  assert.equal(await verifyGitHubRun(token({ ...claims, jti: "c4998b30-0ae7-4cf7-8fb0-e3f1df5c4ef7" }), pin, o), null);
});
test("wrong scope, stale claims and unknown keys fail before replay storage", async () => {
  const o = { ...options(), claimOnce: () => { throw Error("must not get here"); } };
  for (const bad of [
    { aud: "other" }, { ref: "refs/heads/fork" }, { run_id: "81" }, { run_attempt: "2" },
    { workflow_sha: "c".repeat(40) }, { repository_id: "999" }, { actor_id: "1" }, { repository_visibility: "public" },
    { event_name: "pull_request" }, { runner_environment: "self-hosted" }, { exp: now - 1 }, { nbf: now + 10 },
  ]) assert.equal(await verifyGitHubRun(token({ ...claims, ...bad }), pin, o), null);
  for (const bad of [{ alg: "none" }, { jku: "https://not-github.invalid/" }, { kid: "wrong" }])
    assert.equal(await verifyGitHubRun(token(claims, { ...head, ...bad }), pin, o), null);
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  assert.equal(await verifyGitHubRun(token(claims, head, other.privateKey), pin, o), null);
});
test("cannot pass without replay protection or trusted public keys", async () => {
  assert.equal(await verifyGitHubRun(token(), pin, { ...options(), claimOnce: null }), null);
  assert.equal(await verifyGitHubRun(token(), pin, { ...options(), claimOnce: () => { throw Error("db unavailable"); } }), null);
  assert.equal(await verifyGitHubRun(token(), pin, { ...options(), fetchKeys: async () => new Response("", { status: 503 }) }), null);
});

test("concurrent valid claims produce one admitted run, and duplicate JWKS keys fail closed", async () => {
  const o = options();
  const pair = await Promise.all([
    verifyGitHubRun(token(), pin, o), verifyGitHubRun(token({ ...claims, jti: "c4998b30-0ae7-4cf7-8fb0-e3f1df5c4ef7" }), pin, o),
  ]);
  assert.equal(pair.filter(Boolean).length, 1);
  assert.equal(await verifyGitHubRun(token(), pin, { ...options(),
    fetchKeys: async () => Response.json({ keys: [key, key] }),
  }), null);
});

test("isolated proof branch accepts GitHub's immutable subject and denies other branch or event", async () => {
  const workflow = ".github/workflows/threader-native-wake-proof.yml";
  const ref = "refs/heads/dev/thread-receipt-wake";
  const p = { ...pin, stageProof: true, workflow };
  const c = { ...claims, ref, event_name: "push", workflow_ref: pin.repository + "/" + workflow + "@" + ref,
    sub: "repo:owner@456/private-bridge@123:ref:" + ref };
  assert.ok(await verifyGitHubRun(token(c), p, options()));
  assert.equal(await verifyGitHubRun(token(c), { ...p, stageProof: false }, options()), null);
  assert.equal(await verifyGitHubRun(token({ ...c, sub: "repo:owner@999/private-bridge@123:ref:" + ref }), p, options()), null);
  assert.equal(await verifyGitHubRun(token({ ...c, event_name: "workflow_dispatch" }), p, options()), null);
});

test("builder is bound to its job, separate from check-only identity, and can claim once", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const sql = { exec: (q, ...args) => ({ toArray: () => db.prepare(q).all(...args) }) };
    initBuilderClaims({exec: (q) => db.exec(q)});
    const storage = { sql, transactionSync: (f) => {
      db.exec("BEGIN IMMEDIATE");
      try { const x = f(); db.exec("COMMIT"); return x; }
      catch (err) { db.exec("ROLLBACK"); throw err; }
    }};
    const id = "a".repeat(32);
    const build = { ...pin, jobId: id, purpose: "builder-claim", issue: 222,
      expiresAt: now + 300, workflow: ".github/workflows/threader-approved-build.yml",
      confirmerRunId: "81", confirmerWorkflowSha: "d".repeat(40), confirmerActorId: "789",
      confirmerCheckDigest: "f".repeat(64), releaseRunId: "82",
      releaseWorkflowSha: "1".repeat(40), releaseActorId: "789" };
    const env = { THREAD_BUILDER_STAGING: "1", THREAD_BUILDER_PLAN: JSON.stringify(build) };
    const c = { ...claims, aud: "threader:staging:builder-claim:" + id + ":80:" + pin.sourceRevision,
      workflow_ref: pin.repository + "/" + build.workflow + "@refs/heads/main" };
    assert.equal(await claimBuilder(storage, env, id, token(), options()), null);
    assert.equal(await claimBuilder(storage, env, "b".repeat(32), token(c), options()), null);
    assert.equal(await claimBuilder(storage, { ...env, THREAD_BUILDER_STAGING: "0" }, id, token(c), options()), null);
    const lane = { ...env, THREAD_JOBS: { getByName: (name) => {
      assert.equal(name, "builder-claim:" + id);
      return { releaseBuilder: (jobId, jwt) => releaseBuilder(storage, env, jobId, jwt, options()),
        claimBuilder: (jobId, jwt) => claimBuilder(storage, env, jobId, jwt, options()),
        submitBuilderCandidate: (jobId, sha, jwt) => submitBuilderCandidate(storage, env, jobId, sha, jwt, options()),
        receiveConfirmerVerdict: (jobId, sha, verdict, digest, jwt) =>
          receiveConfirmerVerdict(storage, env, jobId, sha, verdict, digest, jwt, options()) };
    } } };
    const req = (jwt) => new Request("https://example.test/builder-claims/" + id, {
      method: "POST", headers: { authorization: "Bearer " + jwt },
    });
    const candidate = "c".repeat(40);
    const resultJwt = (sha) => token({ ...c,
      aud: "threader:staging:builder-result:" + id + ":80:" + pin.sourceRevision + ":" + sha });
    const submit = (sha, jwt) => handle(new Request("https://example.test/builder-results/" + id + "/" + sha, {
      method: "POST", headers: { authorization: "Bearer " + jwt },
    }), lane);
    assert.equal((await submit(candidate, resultJwt(candidate))).status, 403);
    assert.equal((await handle(req(token()), lane)).status, 403);
    const waiting = await handle(req(token(c)), lane);
    assert.equal(waiting.status, 409);
    assert.deepEqual(await waiting.json(), {
      job_id: id, revision: pin.sourceRevision, workflow_run_id: "80", phase: "release_pending",
    });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_claim").get().n, 0);
    const releaseClaims = { ...claims,
      aud: "threader:staging:builder-release:" + id + ":82:" + pin.sourceRevision + ":80",
      run_id: "82", sha: "1".repeat(40), workflow_sha: "1".repeat(40),
      workflow_ref: pin.repository + "/.github/workflows/threader-approved-release.yml@refs/heads/main",
    };
    const release = (jwt) => handle(new Request("https://example.test/builder-releases/" + id, {
      method: "POST", headers: { authorization: "Bearer " + jwt },
    }), lane);
    assert.equal((await release(token(c))).status, 403);
    assert.equal((await release(token({...releaseClaims, aud: releaseClaims.aud.replace(/:80$/, ":99")}))).status, 403);
    const released = await release(token(releaseClaims));
    assert.equal(released.status, 200);
    const releaseReceipt = await released.json();
    assert.equal(releaseReceipt.builder_run_id, "80");
    assert.deepEqual(await (await release(token(releaseClaims))).json(), releaseReceipt);
    initCodingWatch({exec: (q) => db.exec(q)});
    const unmonitored = await claimBuilder(storage, { ...env, THREAD_BUILDER_WATCHDOG: "1" }, id, token(c), options());
    assert.equal(unmonitored.phase, "release_pending");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_claim").get().n, 0);
    const results = await Promise.all([handle(req(token(c)), lane), handle(req(token(c)), lane)]);
    assert.deepEqual(results.map(r => r.status).sort(), [201, 403]);
    assert.deepEqual(await results.find(r => r.status === 201).json(), {
      job_id: id, issue: 222, revision: pin.sourceRevision, workflow_run_id: "80",
      phase: "claimed", claimed_at: new Date(now * 1000).toISOString() });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_claim").get().n, 1);
    assert.equal((await submit(candidate, token(c))).status, 403);
    assert.equal((await submit("d".repeat(40), resultJwt(candidate))).status, 403);
    const first = await submit(candidate, resultJwt(candidate));
    assert.equal(first.status, 200);
    const receipt = await first.json();
    assert.equal(receipt.phase, "candidate");
    assert.equal(receipt.candidate_head, candidate);
    const repeat = await submit(candidate, resultJwt(candidate));
    assert.deepEqual(await repeat.json(), receipt);
    assert.equal((await submit("d".repeat(40), resultJwt("d".repeat(40)))).status, 403);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_candidate").get().n, 1);
    const digest = "f".repeat(64);
    const verdictClaims = (head, verdict) => ({
      ...claims,
      aud: "threader:staging:confirmer-verdict:" + id + ":81:" + pin.sourceRevision
        + ":" + head + ":" + verdict + ":" + digest,
      run_id: "81", sha: "d".repeat(40), workflow_sha: "d".repeat(40),
      workflow_ref: pin.repository + "/.github/workflows/threader-approved-confirm.yml@refs/heads/main",
    });
    const confirm = (head, verdict, jwt) => handle(new Request(
      "https://example.test/confirmer-results/" + id + "/" + head + "/" + verdict + "/" + digest, {
        method: "POST", headers: { authorization: "Bearer " + jwt },
      }), lane);
    assert.equal((await confirm(candidate, "PASS", resultJwt(candidate))).status, 403);
    const other = "e".repeat(40);
    assert.equal((await confirm(other, "PASS", token(verdictClaims(other, "PASS")))).status, 403);
    assert.equal(consumeConfirmerVerdict(storage), null);
    const unarmed = await receiveConfirmerVerdict(
      storage, env, id, candidate, "PASS", digest, token(verdictClaims(candidate, "PASS")),
      { ...options(), arm: async () => { throw Error("alarm unavailable"); } });
    assert.equal(unarmed, null);
    assert.equal(consumeConfirmerVerdict(storage), null);
    const good = await confirm(candidate, "PASS", token(verdictClaims(candidate, "PASS")));
    assert.equal(good.status, 200);
    const verdict = await good.json();
    assert.equal(verdict.phase, "verdict_received");
    assert.equal(verdict.builder_run_id, "80");
    assert.equal(verdict.confirmer_run_id, "81");
    const reread = await confirm(candidate, "PASS", token(verdictClaims(candidate, "PASS")));
    assert.deepEqual(await reread.json(), verdict);
    assert.equal((await confirm(candidate, "FAIL", token(verdictClaims(candidate, "FAIL")))).status, 403);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM confirmer_verdict").get().n, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orchestrator_ack").get().n, 0);
    const observed = consumeConfirmerVerdict(storage, () => "2026-12-14T18:00:00Z");
    assert.equal(observed.phase, "orchestrator_acknowledged");
    assert.equal(observed.disposition, "ready_for_review");
    assert.equal(observed.candidate_head, candidate);
    assert.deepEqual(consumeConfirmerVerdict(storage, () => "2026-12-14T18:10:00Z"), observed);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orchestrator_ack").get().n, 1);
    // Fresh supervised registration: the plan pins the actor and workflows,
    // but the Builder and release run IDs are not known before dispatch.
    db.exec("DELETE FROM builder_claim; DELETE FROM builder_release; DELETE FROM builder_candidate;");
    const dynamic = { ...build, registration: "release-action" };
    delete dynamic.runId;
    delete dynamic.releaseRunId;
    const stage = { ...env, THREAD_BUILDER_PLAN: JSON.stringify(dynamic) };
    const exact = { ...options(), proposedRun: "80", releaseRun: "82" };
    assert.equal((await claimBuilder(storage, stage, id, token(c), exact)).phase, "release_pending");
    assert.equal(await claimBuilder(storage, stage, id, token(c), { ...exact, proposedRun: "90" }), null);
    assert.equal(await releaseBuilder(storage, stage, id, token(c), exact), null);
    assert.equal(await releaseBuilder(storage, stage, id, token(releaseClaims),
      { ...exact, proposedRun: "90" }), null);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_release").get().n, 0);
    const registration = await releaseBuilder(storage, stage, id, token(releaseClaims), exact);
    assert.equal(registration.builder_run_id, "80");
    assert.deepEqual(await releaseBuilder(storage, stage, id, token(releaseClaims), exact), registration);
    const competing = { ...releaseClaims, aud: releaseClaims.aud.replace(/:80$/, ":90") };
    assert.equal(await releaseBuilder(storage, stage, id, token(competing),
      { ...exact, proposedRun: "90" }), null);
    assert.equal((await claimBuilder(storage, stage, id, token(c), exact)).phase, "claimed");
    assert.equal(await claimBuilder(storage, stage, id, token(c), exact), null);
    assert.equal((await submitBuilderCandidate(storage, stage, id, candidate, resultJwt(candidate), exact)).phase, "candidate");
  } finally {
    db.close();
  }
});

test("explicit GitHub workflow enrollment is job-bound and immutable", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const storage = { sql: { exec(sql, ...args) {
      if (/^CREATE/.test(sql)) { db.exec(sql); return { toArray: () => [] }; }
      const st = db.prepare(sql);
      if (/^SELECT/.test(sql) || / RETURNING /.test(sql)) return { toArray: () => st.all(...args) };
      st.run(...args); return { toArray: () => [] };
    } }, transactionSync(fn) {
      db.exec("BEGIN"); try { const result = fn(); db.exec("COMMIT"); return result; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    } };
    initBuilderClaims(storage.sql);
    const jobId = "3".repeat(32), scope = { ...pin, jobId, purpose: "builder-claim", issue: 190,
      releaseActorId: pin.actorId, expiresAt: now + 1200, workflowRegistration: "github-action",
      registration: "release-action", workflow: ".github/workflows/threader-approved-build.yml" };
    delete scope.workflowSha;
    delete scope.runId;
    const env = { THREAD_BUILDER_STAGING: "1", THREAD_BUILDER_PLAN: JSON.stringify(scope) };
    const enrollment = { ...claims, run_id: "82",
      aud: "threader:staging:workflow-enrollment:" + jobId + ":82:" + pin.sourceRevision,
      workflow_ref: pin.repository + "/.github/workflows/threader-approved-release.yml@refs/heads/main" };
    const builder = { ...claims, run_id: "80",
      aud: "threader:staging:builder-claim:" + jobId + ":80:" + pin.sourceRevision,
      workflow_ref: pin.repository + "/.github/workflows/threader-approved-build.yml@refs/heads/main" };
    const o = { ...options(), proposedRun: "80" };
    const submit = (c, sha = pin.workflowSha, run = "82", config = env) =>
      enrollWorkflowRevision(storage, config, jobId, sha, run, token(c), o);
    assert.equal(await claimBuilder(storage, env, jobId, token(builder), o), null);
    assert.equal(await submit(builder), null);
    assert.equal(await submit({ ...enrollment, actor_id: "1" }), null);
    assert.equal(await submit(enrollment, "c".repeat(40)), null);
    assert.equal(await submit(enrollment, pin.workflowSha, "82", { ...env, THREAD_BUILDER_STAGING: "0" }), null);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM workflow_enrollment").get().n, 0);
    const registered = await submit(enrollment);
    assert.equal(registered.workflow_sha, pin.workflowSha);
    assert.deepEqual(await submit(enrollment), registered);
    const release = { ...enrollment, run_id: "83",
      aud: "threader:staging:builder-release:" + jobId + ":83:" + pin.sourceRevision + ":80" };
    const approval = { ...o, releaseRun: "83" };
    assert.equal(await releaseBuilder(storage, env, jobId, token(release), approval), null);
    assert.equal(await submit({ ...enrollment, sha: "c".repeat(40), workflow_sha: "c".repeat(40) }, "c".repeat(40)), null);
    assert.equal((await claimBuilder(storage, env, jobId, token(builder), o)).phase, "release_pending");
    assert.equal(await claimBuilder(storage, env, jobId, token({ ...builder, sha: "c".repeat(40),
      workflow_sha: "c".repeat(40) }), o), null);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_claim").get().n, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM builder_release").get().n, 0);
    assert.equal(await releaseBuilder(storage, env, jobId, token(release), { ...approval, now: now + 60 }), null);
    assert.equal((await releaseBuilder(storage, env, jobId, token(release), approval)).builder_run_id, "80");
    assert.equal((await claimBuilder(storage, env, jobId, token(builder), o)).phase, "claimed");
  } finally { db.close(); }
});

test("redacted diagnostics distinguish scope, key lookup, signature, and journal", async () => {
  const steps = [];
  const o = { ...options(), diagnose: (stage) => steps.push(stage) };
  assert.equal(await verifyGitHubRun(token({ ...claims, aud: "do-not-print" }), pin, o), null);
  assert.equal(await verifyGitHubRun(token(), pin, { ...o,
    fetchKeys: async () => { throw Error("do-not-print"); },
  }), null);
  assert.equal(await verifyGitHubRun(token(claims, {...head, kid:"not-a-key"}), pin, o), null);
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  assert.equal(await verifyGitHubRun(token(claims, head, other.privateKey), pin, o), null);
  assert.equal(await verifyGitHubRun(token(), pin, {...o, claimOnce: async () => false}), null);
  assert.deepEqual(steps, ["approved_identity_scope", "issuer_keys_fetch", "issuer_key_selection",
    "signature_verification", "journal_commit"]);
});

test("public issuer key lookup rejects redirect without a second request", async () => {
  const reasons = [];
  let fetches = 0;
  const r = await verifyGitHubRun(token(), pin, {...options(),
    diagnose: (reason) => reasons.push(reason),
    fetchKeys: async (url, init) => {
      fetches++;
      assert.equal(url, "https://token.actions.githubusercontent.com/.well-known/jwks");
      assert.equal(init.redirect, "manual");
      return new Response(null, {status: 302, headers: {Location: "https://unexpected.invalid"}});
    },
    claimOnce: () => { throw Error("must never authorize"); }
  });
  assert.equal(r, null);
  assert.equal(fetches, 1);
  assert.deepEqual(reasons, ["issuer_keys_redirect"]);
});

test("worker consumes owner enrollment after a signed hold, once and only with watchdog", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const storage = { sql: { exec(sql, ...args) {
      if (/^CREATE/.test(sql)) { db.exec(sql); return { toArray: () => [] }; }
      const st = db.prepare(sql);
      if (/^SELECT/.test(sql) || / RETURNING /.test(sql)) return { toArray: () => st.all(...args) };
      st.run(...args); return { toArray: () => [] };
    } }, transactionSync(fn) {
      db.exec("BEGIN"); try { const result = fn(); db.exec("COMMIT"); return result; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    } };
    initBuilderClaims(storage.sql);
    initCodingWatch(storage.sql);
    const jobId = "3".repeat(32), scope = { ...pin, jobId, purpose: "builder-claim", issue: 190,
      releaseActorId: pin.actorId, expiresAt: now + 1200, workflowRegistration: "github-action",
      registration: "release-action", releaseMode: "owner-enrollment", confirmerCandidateHead: "c".repeat(40),
      confirmerCheckDigest: "d".repeat(64), workflow: ".github/workflows/threader-approved-build.yml" };
    delete scope.workflowSha;
    delete scope.runId;
    const env = { THREAD_BUILDER_STAGING: "1", THREAD_BUILDER_WATCHDOG: "1", THREAD_BUILDER_PLAN: JSON.stringify(scope) };
    const enrollment = { ...claims, run_id: "82",
      aud: "threader:staging:workflow-enrollment:" + jobId + ":82:" + pin.sourceRevision,
      workflow_ref: pin.repository + "/.github/workflows/threader-approved-release.yml@refs/heads/main" };
    const builder = { ...claims, run_id: "80",
      aud: "threader:staging:builder-claim:" + jobId + ":80:" + pin.sourceRevision,
      workflow_ref: pin.repository + "/.github/workflows/threader-approved-build.yml@refs/heads/main" };
    const o = { ...options(), proposedRun: "80" };
    const submit = (c, sha = pin.workflowSha, run = "82", config = env) =>
      enrollWorkflowRevision(storage, config, jobId, sha, run, token(c), o);
    const simulated = {phase:"release_pending", job_id:jobId, revision:pin.sourceRevision, workflow_run_id:"80"};
    assert.equal(authorizeHeldBuilder(storage, env, jobId, simulated, now), null);
    assert.equal(await submit(builder), null);
    const authority = await submit(enrollment);
    assert.equal(authority.release_authority, "owner-enrollment");
    assert.equal(authorizeHeldBuilder(storage, env, jobId, simulated, now), null);
    const held = await claimBuilder(storage, env, jobId, token(builder), o);
    assert.equal(held.phase, "release_pending");
    assert.equal(authorizeHeldBuilder(storage, env, jobId, {...held, workflow_run_id:"81"}, now), null);
    assert.equal(authorizeHeldBuilder(storage, env, jobId, held, now+60), null);
    const release = authorizeHeldBuilder(storage, env, jobId, held, now);
    assert.equal(release.release_run_id, "82");
    assert.equal(release.authority, "owner-enrollment");
    assert.deepEqual(authorizeHeldBuilder(storage, env, jobId, held, now), release);
    assert.equal((await claimBuilder(storage, env, jobId, token(builder), o)).phase, "release_pending");
    let alarms = 0;
    assert.equal(await armCodingWatch(storage, release, (d) => { assert.ok(d > now * 1000); alarms++; }, now * 1000), true);
    assert.equal(alarms, 1);
    assert.equal((await claimBuilder(storage, env, jobId, token(builder), o)).phase, "claimed");
    assert.equal(await claimBuilder(storage, env, jobId, token(builder), o), null);
  } finally { db.close(); }
});

test("single owner-started parent verifies only its exact reusable Builder job", async () => {
  const job = "a".repeat(32);
  const p = { ...pin, orchestration: "owner-parent-v1", purpose: "builder-claim",
    jobId: job, workflow: ".github/workflows/threader-approved-build.yml" };
  const c = { ...claims,
    aud: "threader:staging:builder-claim:" + job + ":" + pin.runId + ":" + pin.sourceRevision,
    workflow_ref: pin.repository + "/.github/workflows/threader-staging-orchestration.yml@refs/heads/main",
    job_workflow_ref: pin.repository + "/" + p.workflow + "@refs/heads/main",
    job_workflow_sha: pin.workflowSha,
    check_run_id: "9001" };
  const journal = [];
  const o = { ...options(), claimOnce: (...args) => { journal.push(args); return true; } };
  assert.equal((await verifyGitHubRun(token(c), p, o)).checkRunId, "9001");
  assert.equal(journal[0][0], pin.repositoryId + ":" + pin.runId + ":builder-claim:9001");
  for (const bad of [
    { check_run_id: undefined }, { check_run_id: "0" }, { job_workflow_sha: "f".repeat(40) },
    { actor_id: "1" }, { job_workflow_ref: pin.repository + "/.github/workflows/threader-approved-confirm.yml@refs/heads/main" },
    { workflow_ref: pin.repository + "/" + p.workflow + "@refs/heads/main" }, { run_attempt: "2" },
  ]) assert.equal(await verifyGitHubRun(token({ ...c, ...bad }), p, o), null);
  assert.equal(await verifyGitHubRun(token(c), { ...p, orchestration: undefined }, o), null);
  assert.equal(journal.length, 1);
});

test("one owner-started run keeps enrollment, Builder, and Confirmer jobs separate", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const storage = { sql: { exec(sql, ...args) {
      if (/^CREATE/.test(sql)) { db.exec(sql); return { toArray: () => [] }; }
      const st = db.prepare(sql);
      if (/^SELECT/.test(sql) || / RETURNING /.test(sql)) return { toArray: () => st.all(...args) };
      st.run(...args); return { toArray: () => [] };
    } }, transactionSync(fn) {
      db.exec("BEGIN"); try { const result = fn(); db.exec("COMMIT"); return result; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    } };
    initBuilderClaims(storage.sql);
    initCodingWatch(storage.sql);
    const jobId = "3".repeat(32), scope = { ...pin, jobId, purpose: "builder-claim", issue: 190,
      orchestration: "owner-parent-v1", confirmerActorId: pin.actorId, releaseActorId: pin.actorId, expiresAt: now + 1200, workflowRegistration: "github-action",
      registration: "release-action", releaseMode: "owner-enrollment", confirmerCandidateHead: "c".repeat(40),
      confirmerCheckDigest: "d".repeat(64), workflow: ".github/workflows/threader-approved-build.yml" };
    delete scope.workflowSha;
    delete scope.runId;
    const env = { THREAD_BUILDER_STAGING: "1", THREAD_BUILDER_WATCHDOG: "1", THREAD_BUILDER_PLAN: JSON.stringify(scope) };
    const run = "82";
    const head = scope.confirmerCandidateHead, digest = scope.confirmerCheckDigest;
    const o = { ...options(), proposedRun: run };
    const make = (purpose, lane, check, suffix = "", id = run) => token({
      ...claims, run_id: id, check_run_id: check,
      aud: "threader:staging:" + purpose + ":" + jobId + ":" + id + ":" + pin.sourceRevision + suffix,
      workflow_ref: pin.repository + "/.github/workflows/threader-staging-orchestration.yml@refs/heads/main",
      job_workflow_ref: pin.repository + "/.github/workflows/threader-approved-" + lane + ".yml@refs/heads/main",
      job_workflow_sha: pin.workflowSha,
    });
    const claim = (check, id = run) => claimBuilder(storage, env, jobId,
      make("builder-claim", "build", check, "", id), {...o, proposedRun: id});
    assert.equal(await claim("9002"), null);
    const registration = await enrollWorkflowRevision(storage, env, jobId, pin.workflowSha, run,
      make("workflow-enrollment", "release", "9001"), o);
    assert.equal(registration.enrollment_check_run_id, "9001");
    assert.equal(await claim("9001"), null);
    assert.equal(await claim("9002", "83"), null);
    const hold = await claim("9002");
    assert.equal(hold.phase, "release_pending");
    assert.equal(await claim("9009"), null);
    const release = authorizeHeldBuilder(storage, env, jobId, hold, now);
    assert.equal(release.builder_check_run_id, "9002");
    assert.equal((await claim("9002")).phase, "release_pending");
    assert.equal(await armCodingWatch(storage, release, () => {}, now * 1000), true);
    assert.equal((await claim("9002")).phase, "claimed");
    const submit = (check) => submitBuilderCandidate(storage, env, jobId, head,
      make("builder-result", "build", check, ":" + head), o);
    assert.equal(await submit("9009"), null);
    const result = await submit("9002");
    assert.equal(result.builder_check_run_id, "9002");
    const confirm = (lane, check) => receiveConfirmerVerdict(storage, env, jobId, head, "PASS", digest,
      make("confirmer-verdict", lane, check, ":" + head + ":PASS:" + digest), o);
    assert.equal(await confirm("confirm", "9001"), null);
    assert.equal(await confirm("confirm", "9002"), null);
    assert.equal(await confirm("build", "9003"), null);
    const verdict = await confirm("confirm", "9003");
    assert.equal(verdict.confirmer_check_run_id, "9003");
    assert.equal(consumeConfirmerVerdict(storage).disposition, "ready_for_review");
  } finally { db.close(); }
});

test("staging service identity binds exactly one approved job, Worker, version and revision", async () => {
  const worker = "thread-supervised-job-pilot", jobId = "a".repeat(32);
  const version = "11111111-1111-1111-1111-111111111111";
  const workflow = ".github/workflows/threader-staging-authenticator.yml";
  const p = { ...pin, purpose: "staging-promotion-grant", worker, jobId, version, workflow,
    approvalExpiresAt: now + 600 };
  const c = { ...claims, workflow_ref: pin.repository + "/" + workflow + "@refs/heads/main",
    aud: "threader:staging:staging-promotion-grant:" + jobId + ":" + pin.runId + ":" +
      pin.sourceRevision + ":" + worker + ":" + version };
  const used = new Set();
  const o = { ...options(), claimOnce: (key) => {
    if (used.has(key)) return false;
    used.add(key);
    return true;
  } };
  const accepted = await verifyGitHubRun(token(c), p, o);
  assert.equal(accepted.sourceRevision, pin.sourceRevision);
  assert.deepEqual([...used], [pin.repositoryId + ":staging-promotion:" + jobId]);
  for (const bad of [
    { aud: c.aud.replace(worker, "production") }, { actor_id: "999" }, { run_attempt: "2" },
    { workflow_ref: claims.workflow_ref }, { aud: c.aud.replace(version, "22222222-2222-2222-2222-222222222222") },
  ]) assert.equal(await verifyGitHubRun(token({ ...c, ...bad }), p, o), null);
  assert.equal(await verifyGitHubRun(token(c), { ...p, approvalExpiresAt: now }, o), null);
  assert.equal(await verifyGitHubRun(token(c), { ...p, approvalExpiresAt: now + 1 }, o), null);
  const retry = { ...c, run_id: "991", aud: c.aud.replace(":" + pin.runId + ":", ":991:") };
  assert.equal(await verifyGitHubRun(token(retry), { ...p, runId: "991" }, o), null);
});
