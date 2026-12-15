import test from "node:test";
import assert from "node:assert/strict";
import { promoteStaging, promoteStagingAndQueueNotice, STAGING_WORKER } from "./staging-promotion.mjs";
const previousVersion = "55555555-5555-5555-5555-555555555555", version = "66666666-6666-6666-6666-666666666666";
const plan = { environment: "staging", worker: STAGING_WORKER, commit: "a".repeat(40),
  approvalId: "staging-approval", build: "cccccccc-cccc-cccc-cccc-cccccccccccc", previousVersion, version };

function fixture({ busy = false, active = previousVersion, proof = true, uncertain = false,
  takesEffect = true, matchingArtifact = true, checks = "passed",
  acknowledgments = ["orchestrator", "observer"], checkpointStatus = "PASS" } = {}) {
  let calls = 0, leased = false, reserved = false;
  return { calls: () => calls,
    async withStagingLease(worker, fn) {
      assert.equal(worker, STAGING_WORKER);
      leased = true;
      try { return await fn(); } finally { leased = false; }
    },
    async readApprovedEvidence(id) {
      assert.equal(id, plan.approvalId);
      assert.ok(leased);
      return { ...plan, approved: true, requiredChecks: checks, busy };
    },
    async readNativeUploadCheckpoint(request) {
      assert.ok(leased);
      assert.equal(request.build, plan.build);
      return { status: checkpointStatus, acknowledged: acknowledgments,
        upload: { worker: STAGING_WORKER, version: plan.version, build: plan.build,
          commit: matchingArtifact ? plan.commit : "b".repeat(40),
          status: "PASS", reason: "exact_upload_verified_not_activated" } };
    },
    async readActive() { return active; },
    async reservePromotion(id, requested) {
      assert.ok(leased);
      assert.equal(id, plan.approvalId);
      assert.equal(requested, version);
      if (reserved) return false;
      reserved = true;
      return true;
    },
    async deployOnce(worker, id, { expectedActive }) {
      assert.ok(leased);
      assert.equal(worker, STAGING_WORKER);
      assert.equal(expectedActive, previousVersion);
      calls++;
      if (takesEffect) active = id;
      if (uncertain) throw Error("timeout");
    },
    async readProtectedRuntimeProof() { return { ...plan, compatibility: proof ? "passed" : "unverified" }; },
  };
}

test("promotes an idle, approved exact revision and a replay does not redeploy", async () => {
  const f = fixture();
  assert.equal((await promoteStaging(plan, f)).status, "PASS");
  assert.equal((await promoteStaging(plan, f)).status, "PASS");
  assert.equal(f.calls(), 1);
});

test("blocks production, a running job, failed checks, incorrect artifact, and version drift", async () => {
  for (const [p, f] of [[{ ...plan, environment: "production" }, fixture()],
    [{ ...plan, worker: "other" }, fixture()], [plan, fixture({ busy: true })],
    [plan, fixture({ matchingArtifact: false })], [plan, fixture({ checks: "skipped" })],
    [plan, fixture({ active: "77777777-7777-7777-7777-777777777777" })]]) {
    assert.equal((await promoteStaging(p, f)).status, "BLOCKED");
    assert.equal(f.calls(), 0);
  }
});

test("reconciles uncertain writes once and requires protected runtime proof", async () => {
  const accepted = fixture({ uncertain: true });
  assert.equal((await promoteStaging(plan, accepted)).status, "PASS");
  assert.equal(accepted.calls(), 1);
  const pending = fixture({ uncertain: true, takesEffect: false });
  assert.equal((await promoteStaging(plan, pending)).reason, "activation_not_confirmed_no_retry");
  assert.equal((await promoteStaging(plan, pending)).reason, "activation_not_confirmed_no_retry");
  assert.equal(pending.calls(), 1);
  assert.equal((await promoteStaging(plan, fixture({ proof: false }))).reason, "protected_runtime_proof_missing");
});

test("queues one status with exact evidence and never claims delivery or repeats deployment", async () => {
  const f = fixture({ uncertain: true, takesEffect: false });
  const keys = new Set();
  f.queuePromotionNoticeOnce = async (key, outcome, recipients) => {
    assert.deepEqual(recipients, ["orchestrator", "observer"]);
    assert.equal(outcome.status, "UNVERIFIED");
    assert.equal(outcome.last_verified, "previous_active_version");
    assert.equal(outcome.step, "deployment_readback");
    assert.equal(outcome.active_version, previousVersion);
    assert.equal(outcome.commit, plan.commit);
    keys.add(key);
    return true;
  };
  const first = await promoteStagingAndQueueNotice(plan, f);
  assert.equal(first.notice, "queued");
  assert.equal(first.request, "response_unconfirmed");
  assert.equal((await promoteStagingAndQueueNotice(plan, f)).request, "prior_attempt_reconcile_only");
  assert.equal(keys.size, 1);
  assert.equal(f.calls(), 1);
});

test("diagnostic failure reports the exact step without raw exception contents", async () => {
  const f = fixture();
  f.readProtectedRuntimeProof = async () => { throw Error("test would expose raw credentials"); };
  const result = await promoteStagingAndQueueNotice(plan, f);
  assert.equal(result.step, "protected_runtime_proof");
  assert.equal(result.last_verified, "exact_active_version");
  assert.equal(result.notice, "queue_unconfirmed");
  assert.ok(!JSON.stringify(result).includes("credentials"));
});

test("never reserves or deploys before both verified upload acknowledgments", async () => {
  for (const status of ["WAITING", "FAIL", "PASS"]) {
    const f = fixture({ acknowledgments: ["orchestrator"], checkpointStatus: status });
    f.reservePromotion = () => assert.fail("must not reserve a deployment");
    const r = await promoteStaging(plan, f);
    assert.equal(r.status, status === "WAITING" ? "WAITING" : "BLOCKED");
    assert.equal(r.reason, "required_upload_acknowledgments_not_verified");
    assert.equal(f.calls(), 0);
  }
  const f = fixture();
  delete f.readNativeUploadCheckpoint;
  assert.equal((await promoteStaging(plan, f)).reason, "upload_acknowledgment_route_unavailable");
  assert.equal(f.calls(), 0);
});
