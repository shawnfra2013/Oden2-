// Staging-only promotion. The deploy adapter owns authoritative reads,
// durable reservations, and the exclusive staging lease.
export const STAGING_WORKER = "thread-supervised-job-pilot";
const SHA = /^[a-f0-9]{40}$/;
const VERSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function promoteStaging(plan, adapter) {
  if (plan?.environment !== "staging" || plan.worker !== STAGING_WORKER
      || !SHA.test(plan.commit ?? "") || !VERSION.test(plan.version ?? "")
      || !VERSION.test(plan.build ?? "")
      || !VERSION.test(plan.previousVersion ?? "")) {
    return { status: "BLOCKED", reason: "wrong_or_missing_staging_target" };
  }
  let lastVerified = "staging_target", step = "exclusive_staging_lease";
  let request = "not_attempted", activeVersion = null;
  const result = (status, reason) => ({
    status, reason, worker: STAGING_WORKER, commit: plan.commit, version: plan.version,
    build: plan.build,
    active_version: activeVersion, last_verified: lastVerified, step, request,
    next_owner: "orchestrator",
    next_action: status === "PASS" ? "prepare_staging_job" : "reconcile_staging_evidence",
  });
  try {
    return await adapter.withStagingLease(STAGING_WORKER, async () => {
      lastVerified = "exclusive_staging_lease";
      step = "reviewed_approval_and_checks";
      const check = await adapter.readApprovedEvidence(plan.approvalId);
      if (check?.approved !== true || check.environment !== "staging"
          || check.worker !== STAGING_WORKER || check.commit !== plan.commit
          || check.build !== plan.build
          || check.version !== plan.version || check.previousVersion !== plan.previousVersion
          || check.requiredChecks !== "passed" || check.busy !== false) {
        return result("BLOCKED", "approval_checks_or_idle_not_confirmed");
      }
      lastVerified = step;
      step = "verified_upload_acknowledgments";
      if (typeof adapter.readNativeUploadCheckpoint !== "function") {
        return result("BLOCKED", "upload_acknowledgment_route_unavailable");
      }
      const checkpoint = await adapter.readNativeUploadCheckpoint(plan);
      const upload = checkpoint?.upload;
      if (!upload || upload.worker !== STAGING_WORKER || upload.build !== plan.build
          || upload.commit !== plan.commit || (upload.version !== null && upload.version !== plan.version)) {
        return result("BLOCKED", "staging_artifact_does_not_match");
      }
      if (checkpoint.status !== "PASS" || upload.status !== "PASS" || upload.version !== plan.version
          || upload.reason !== "exact_upload_verified_not_activated"
          || !Array.isArray(checkpoint.acknowledged)
          || !checkpoint.acknowledged.includes("orchestrator") || !checkpoint.acknowledged.includes("observer")) {
        return result(checkpoint.status === "WAITING" ? "WAITING" : "BLOCKED",
          "required_upload_acknowledgments_not_verified");
      }
      lastVerified = step;
      step = "previous_active_version";
      const before = await adapter.readActive(STAGING_WORKER);
      activeVersion = VERSION.test(before ?? "") ? before : null;
      if (before !== plan.previousVersion && before !== plan.version) {
        return result("BLOCKED", "unexpected_active_staging_version");
      }
      lastVerified = step;
      step = "deploy_request";
      if (before === plan.version) request = "already_active";
      else if (await adapter.reservePromotion(plan.approvalId, plan.version) === true) {
        request = "response_unconfirmed";
        try {
          await adapter.deployOnce(STAGING_WORKER, plan.version, { expectedActive: before });
          request = "response_received";
        } catch {
          // A timeout may hide a successful write. Reconcile; do not repeat it.
        }
      } else request = "prior_attempt_reconcile_only";
      step = "deployment_readback";
      const active = await adapter.readActive(STAGING_WORKER);
      activeVersion = VERSION.test(active ?? "") ? active : null;
      if (active !== plan.version) return result("UNVERIFIED", "activation_not_confirmed_no_retry");
      lastVerified = "exact_active_version";
      step = "protected_runtime_proof";
      const runtime = await adapter.readProtectedRuntimeProof(STAGING_WORKER);
      if (runtime?.version !== plan.version || runtime.commit !== plan.commit || runtime.compatibility !== "passed") {
        return result("UNVERIFIED", "protected_runtime_proof_missing");
      }
      lastVerified = step;
      return result("PASS", "exact_staging_revision_verified");
    });
  } catch {
    // Fixed step names only; no raw error, token, or response content.
    return result("UNVERIFIED", "staging_diagnostic_read_failed");
  }
}

// The adapter queues one durable notice; this is not proof of delivery.
export async function promoteStagingAndQueueNotice(plan, adapter) {
  const outcome = await promoteStaging(plan, adapter);
  if (outcome.worker !== STAGING_WORKER) return { ...outcome, notice: "not_queued" };
  const key = [outcome.version, outcome.status, outcome.reason, outcome.step].join(":");
  let queued = false;
  try {
    queued = await adapter.queuePromotionNoticeOnce(key, outcome, ["orchestrator", "observer"]) === true;
  } catch { /* A notice failure cannot trigger another deployment. */ }
  return { ...outcome, notice: queued ? "queued" : "queue_unconfirmed" };
}
