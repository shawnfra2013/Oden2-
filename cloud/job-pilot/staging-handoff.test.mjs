import test from "node:test";
import assert from "node:assert/strict";
import { stagingHandoff } from "./staging-handoff.mjs";
const enrollment = { job_id: "approved", workflow_sha: "reviewed" };
const held = { ...enrollment, state: "waiting_for_release" };
const snapshot = { enrollment, release: {}, claim: {}, candidate: {} };
test("does not release on queued, completed, or mismatched evidence", () => {
  assert.equal(stagingHandoff({}).action, "register_workflow_revision");
  assert.equal(stagingHandoff({ enrollment }).action, "start_or_reconcile_builder");
  assert.equal(stagingHandoff({ enrollment, held: { state: "queued" } }).action, "await_exact_hold");
  assert.equal(stagingHandoff({ enrollment, held: { state: "completed" } }).reason, "builder_ended_before_release");
  assert.equal(stagingHandoff({ enrollment, held: { ...held, workflow_sha: "other" } }).action, "notify_and_investigate");
  assert.equal(stagingHandoff({ enrollment, held }).action, "release_exact_builder");
});
test("failure, missing wake, and success have different next owners or actions", () => {
  assert.equal(stagingHandoff(snapshot).owner, "confirmer");
  assert.equal(stagingHandoff({ ...snapshot, verdict: { verdict: "PASS" } }).action, "acknowledge_exact_verdict");
  const pass = stagingHandoff({ ...snapshot, verdict: { verdict: "PASS" }, acknowledgment: { disposition: "ready_for_review" } });
  assert.deepEqual([pass.action, pass.terminal], ["send_completion_receipt", true]);
  const fail = stagingHandoff({ ...snapshot, verdict: { verdict: "FAIL" }, acknowledgment: { disposition: "revision_needed" } });
  assert.deepEqual([fail.action, fail.terminal], ["notify_and_route_revision", false]);
  assert.equal(stagingHandoff({ ...snapshot, watchdog: { phase: "stalled" } }).action, "notify_and_investigate");
});

test("approval pending, stale, denied, and unknown are not interchangeable", () => {
  assert.equal(stagingHandoff({ approval: "pending" }).action, "await_scoped_approval");
  assert.equal(stagingHandoff({ approval: "expired", enrollment, held }).action, "request_fresh_scoped_approval");
  assert.equal(stagingHandoff({ approval: "scope_changed", enrollment, held }).reason, "approved_scope_changed");
  assert.equal(stagingHandoff({ approval: "denied", enrollment, held }).action, "notify_and_stop");
  assert.equal(stagingHandoff({ approval: "unconfirmed" }).action, "reconcile_approval");
  assert.equal(stagingHandoff({ approval: "approved", enrollment, held }).action, "release_exact_builder");
});

test("handoff says who is waiting for what without inventing a deadline", () => {
  const b = stagingHandoff({ enrollment, held: { state: "queued" },
    deadlines: { await_exact_hold: 1800000120000 } });
  assert.equal(b.owner, "github");
  assert.equal(b.expected_proof, "signed_builder_hold");
  assert.equal(b.deadline_ms, 1800000120000);
  assert.equal(b.deadline_required, true);
  assert.equal(stagingHandoff(snapshot).expected_proof, "independent_exact_candidate_verdict");
  const u = stagingHandoff({ enrollment, held: { state: "queued" },
    deadlines: { await_exact_hold: "invented" } });
  assert.equal(u.deadline_ms, null);
  assert.equal(u.deadline_required, true);
  assert.equal(stagingHandoff({ approval: "pending" }).deadline_required, false);
});
