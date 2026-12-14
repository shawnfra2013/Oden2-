// Staging-only promotion protocol. The adapter supplies authoritative reads and
// holds an exclusive staging lease across all reads, the write, and readback.
export const STAGING_WORKER = "thread-supervised-job-pilot";
const SHA = /^[a-f0-9]{40}$/;
const VERSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const verdict = (status, reason, extra = {}) => ({ status, reason, ...extra });

export async function promoteStaging(plan, adapter) {
  if (plan?.environment !== "staging" || plan.worker !== STAGING_WORKER
      || !SHA.test(plan.commit ?? "") || !VERSION.test(plan.version ?? "")
      || !VERSION.test(plan.previousVersion ?? "")) {
    return verdict("BLOCKED", "wrong_or_missing_staging_target");
  }
  return adapter.withStagingLease(STAGING_WORKER, async () => {
    const check = await adapter.readApprovedEvidence(plan.approvalId);
    if (check?.approved !== true || check.environment !== "staging"
        || check.worker !== STAGING_WORKER || check.commit !== plan.commit
        || check.version !== plan.version || check.previousVersion !== plan.previousVersion
        || check.requiredChecks !== "passed" || check.busy !== false) {
      return verdict("BLOCKED", "approval_checks_or_idle_not_confirmed");
    }
    const artifact = await adapter.readVersion(STAGING_WORKER, plan.version);
    if (artifact?.worker !== STAGING_WORKER || artifact.version !== plan.version
        || artifact.commit !== plan.commit || artifact.verified !== true) {
      return verdict("BLOCKED", "staging_artifact_does_not_match");
    }
    const before = await adapter.readActive(STAGING_WORKER);
    if (before !== plan.previousVersion && before !== plan.version) {
      return verdict("BLOCKED", "unexpected_active_staging_version");
    }
    // Reserve durably before an external write. A later invocation reconciles
    // an uncertain attempt but cannot repeat it under the same approval.
    if (before !== plan.version && await adapter.reservePromotion(plan.approvalId, plan.version) === true) {
      try {
        await adapter.deployOnce(STAGING_WORKER, plan.version, { expectedActive: before });
      } catch {
        // A timeout may hide a successful write. Reconcile; do not repeat it.
      }
    }
    const active = await adapter.readActive(STAGING_WORKER);
    if (active !== plan.version) return verdict("UNVERIFIED", "activation_not_confirmed_no_retry");
    const runtime = await adapter.readProtectedRuntimeProof(STAGING_WORKER);
    if (runtime?.version !== plan.version || runtime.commit !== plan.commit || runtime.compatibility !== "passed") {
      return verdict("UNVERIFIED", "protected_runtime_proof_missing");
    }
    return verdict("PASS", "exact_staging_revision_verified", {
      worker: STAGING_WORKER, commit: plan.commit, version: plan.version,
    });
  });
}
