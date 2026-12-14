import test from "node:test";
import assert from "node:assert/strict";
import { STAGING_WORKER } from "./staging-promotion.mjs";
import { cloudflareStagingAdapter } from "./cloudflare-staging-adapter.mjs";
const a = "a".repeat(32), sha = "b".repeat(40);
const old = "11111111-1111-1111-1111-111111111111", next = "22222222-2222-2222-2222-222222222222";
const root = "/accounts/" + a + "/workers/scripts/" + STAGING_WORKER;
function fixture({ trusted = true, mixed = false } = {}) {
  const calls = [];
  let active = old;
  const api = cloudflareStagingAdapter({
    accountId: a, verifyArtifact: async (v) => trusted && v.commit === sha,
    async request(req) {
      calls.push(req);
      assert.ok(req.path.startsWith(root + "/"));
      if (req.method === "POST") {
        assert.deepEqual(req.body, { strategy: "percentage", versions: [{ version_id: next, percentage: 100 }] });
        active = next;
        return { success: true, result: { id: "mock-deployment" } };
      }
      if (req.path.endsWith("/deployments")) {
        return { success: true, result: { deployments: [{ versions: [
          { version_id: active, percentage: mixed ? 50 : 100 },
        ] }] } };
      }
      assert.equal(req.path, root + "/versions/" + next);
      return { success: true, result: { id: next, annotations: { "workers/tag": "thread-staging-" + sha } } };
    },
  });
  return { api, calls };
}
test("uses only the staging Worker and verifies exact hosted version metadata against approved artifact evidence", async () => {
  const { api, calls } = fixture();
  assert.deepEqual(await api.readVersion(STAGING_WORKER, next),
    { worker: STAGING_WORKER, version: next, commit: sha, verified: true });
  await assert.rejects(api.deployOnce("production", next, { expectedActive: old }), /invalid_staging_target/);
  await assert.rejects(api.deployOnce(STAGING_WORKER, next, { expectedActive: next }), /drift/);
  assert.equal(calls.filter(x => x.method === "POST").length, 0);
  await api.deployOnce(STAGING_WORKER, next, { expectedActive: old });
  assert.equal(await api.readActive(STAGING_WORKER), next);
  assert.equal(calls.filter(x => x.method === "POST").length, 1);
});

test("stops on mixed activation or an artifact tag with no trusted evidence", async () => {
  await assert.rejects(fixture({ mixed: true }).api.readActive(STAGING_WORKER), /ambiguous/);
  assert.equal((await fixture({ trusted: false }).api.readVersion(STAGING_WORKER, next)).verified, false);
});
