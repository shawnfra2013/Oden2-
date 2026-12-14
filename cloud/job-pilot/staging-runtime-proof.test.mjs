import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "./route.mjs";
const secret = "test-only-no-real-credential-1234567890";
const env = { THREAD_STAGING_PROMOTION_PROBE: "1", THREAD_STAGING_PROBE_SECRET: secret,
  THREAD_STAGING_VERSION: { id: "11111111-1111-1111-1111-111111111111" },
  THREAD_STAGING_SOURCE_SHA: "a".repeat(40) };
const req = (token, suffix = "", method = "GET") => new Request(
  "https://worker.invalid/staging/promotion-proof" + suffix,
  { method, headers: token ? { authorization: "Bearer " + token } : {} });

test("returns observed runtime identity, not compatibility or successful deployment", async () => {
  const response = await handle(req(secret), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "OBSERVED", worker: "thread-supervised-job-pilot",
    version: env.THREAD_STAGING_VERSION.id, commit: env.THREAD_STAGING_SOURCE_SHA });
});

test("hides the endpoint unless enabled and authenticated, and blocks missing live identity", async () => {
  for (const [request, context] of [[req(), env], [req(secret + "x"), env], [req(secret, "?x=1"), env],
    [req(secret, "", "POST"), env], [req(secret), { ...env, THREAD_STAGING_PROMOTION_PROBE: "0" }]]) {
    assert.equal((await handle(request, context)).status, 404);
  }
  const response = await handle(req(secret), { ...env, THREAD_STAGING_VERSION: {} });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, "staging_runtime_identity_missing");
});
