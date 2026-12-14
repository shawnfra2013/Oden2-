// Deterministic next action for the supervised staging lane.
// The caller must use verified private journal entries, never ping contents.
// A suggested action is not a dispatch, an approval, or a terminal receipt.
const expected = Object.freeze({
  await_scoped_approval: "exact_job_approval",
  request_fresh_scoped_approval: "exact_job_approval",
  reconcile_approval: "authoritative_approval_record",
  notify_and_stop: "stop_notice_acknowledged",
  notify_and_investigate: "last_verified_step_reconciled",
  register_workflow_revision: "matching_registration_receipt",
  start_or_reconcile_builder: "exact_github_builder_run_observed",
  await_exact_hold: "signed_builder_hold",
  release_exact_builder: "matching_worker_release",
  claim_once: "exact_builder_claim",
  submit_candidate: "candidate_head_and_builder_run",
  verify_exact_candidate: "independent_exact_candidate_verdict",
  acknowledge_exact_verdict: "matching_orchestrator_acknowledgment",
  send_completion_receipt: "matching_completion_receipt",
  notify_and_route_revision: "revision_owner_acknowledged",
});
const automatedWaits = new Set(["register_workflow_revision", "start_or_reconcile_builder",
  "await_exact_hold", "release_exact_builder", "claim_once", "submit_candidate",
  "verify_exact_candidate", "acknowledge_exact_verdict", "send_completion_receipt"]);

export function stagingHandoff({ enrollment, release, held, claim, candidate, verdict, acknowledgment, watchdog, approval, deadlines } = {}) {
  const step = (owner, action, reason, terminal = false) => {
    const epoch = deadlines?.[action];
    return { owner, action, reason, terminal, expected_proof: expected[action],
      deadline_ms: Number.isSafeInteger(epoch) && epoch > 0 ? epoch : null,
      deadline_required: automatedWaits.has(action) };
  };
  if (!acknowledgment && approval !== undefined && approval !== "approved") {
    if (approval === "pending") return step("approver", "await_scoped_approval", "approval_has_not_arrived");
    if (approval === "expired") return step("orchestrator", "request_fresh_scoped_approval", "approval_expired");
    if (approval === "scope_changed") return step("orchestrator", "request_fresh_scoped_approval", "approved_scope_changed");
    if (approval === "denied") return step("orchestrator", "notify_and_stop", "approval_denied");
    return step("orchestrator", "reconcile_approval", "approval_unconfirmed");
  }
  if (watchdog?.phase === "stalled") return step("orchestrator", "notify_and_investigate", "watchdog_deadline");
  if (!enrollment) return step("orchestrator", "register_workflow_revision", "approved_job_requires_signed_revision");
  if (!release) {
    if (!held) return step("orchestrator", "start_or_reconcile_builder", "workflow_revision_registered");
    if (held.state === "completed") return step("orchestrator", "notify_and_investigate", "builder_ended_before_release");
    if (held.state !== "waiting_for_release") return step("github", "await_exact_hold", "builder_hold_not_yet_verified");
    if (held.workflow_sha !== enrollment.workflow_sha || held.job_id !== enrollment.job_id)
      return step("orchestrator", "notify_and_investigate", "held_builder_does_not_match");
    return step("orchestrator", "release_exact_builder", "matching_builder_hold_verified");
  }
  if (!claim) return step("builder", "claim_once", "release_saved");
  if (!candidate) return step("builder", "submit_candidate", "claim_saved");
  if (!verdict) return step("confirmer", "verify_exact_candidate", "candidate_saved");
  if (!acknowledgment) return step("orchestrator", "acknowledge_exact_verdict", "independent_verdict_saved");
  if (verdict.verdict === "PASS" && acknowledgment.disposition === "ready_for_review")
    return step("orchestrator", "send_completion_receipt", "verified_pass_acknowledged", true);
  if (verdict.verdict === "FAIL" && acknowledgment.disposition === "revision_needed")
    return step("orchestrator", "notify_and_route_revision", "verified_failure_acknowledged");
  return step("orchestrator", "notify_and_investigate", "unrecognized_verdict_or_acknowledgment");
}
