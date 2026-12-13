import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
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
    assert.equal(init.redirect, "error");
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
