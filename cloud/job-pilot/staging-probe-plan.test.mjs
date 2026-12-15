import test from "node:test";
import assert from "node:assert/strict";
import { makeStagingProbePlan } from "./staging-probe-plan.mjs";
const worker = "thread-supervised-job-pilot";
const a = { approved: true, environment: "staging", worker, jobId: "a".repeat(32),
  baseRevision: "b".repeat(40), workerCommit: "1".repeat(40),
  workerVersion: "33333333-3333-3333-3333-333333333333",
  build: "44444444-4444-4444-4444-444444444444", expiresAt: 4000 };
const upload = { status: "PASS", worker, reason: "exact_upload_verified_not_activated",
  version: a.workerVersion, commit: a.workerCommit, build: a.build };
const c = { status: "PASS", upload, acknowledged: ["orchestrator", "observer"] };
test("prepares the exact scoped plan and caps its expiry", () => {
  assert.deepEqual(makeStagingProbePlan(a, c, 1000), { status: "PREPARED", plan: {
    job_id: a.jobId, base_revision: a.baseRevision, worker_sha: a.workerCommit,
    worker_version: a.workerVersion, expires_at: 1900,
  }});
});
test("refuses missing ack, wrong build, production or expired approval", () => {
  for (const [approval, proof] of [[a, { ...c, acknowledged: ["observer"] }],
    [a, { ...c, upload: { ...upload, build: a.workerVersion } }],
    [{ ...a, environment: "production" }, c], [{ ...a, expiresAt: 1000 }, c]]) {
    assert.equal(makeStagingProbePlan(approval, proof, 1000).status, "BLOCKED");
  }
});
