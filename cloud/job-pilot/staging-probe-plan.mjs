import { STAGING_WORKER } from "./staging-promotion.mjs";
const SHA = /^[a-f0-9]{40}$/;
const UID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

// Generate the short-lived probe plan from approved evidence, not an operator's
// pasted version. This never issues, reads, or stores a credential.
export function makeStagingProbePlan(approval, checkpoint, nowSeconds) {
  const out = checkpoint?.upload;
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds <= 0 || approval?.approved !== true
      || approval.environment !== "staging" || approval.worker !== STAGING_WORKER
      || !/^[a-f0-9]{32}$/.test(approval.jobId ?? "") || !SHA.test(approval.baseRevision ?? "")
      || !SHA.test(approval.workerCommit ?? "") || !UID.test(approval.workerVersion ?? "")
      || !UID.test(approval.build ?? "") || !Number.isSafeInteger(approval.expiresAt)
      || approval.expiresAt <= nowSeconds) {
    return { status: "BLOCKED", reason: "staging_approval_missing_or_expired" };
  }
  if (checkpoint?.status !== "PASS" || out?.status !== "PASS"
      || out.reason !== "exact_upload_verified_not_activated" || out.worker !== STAGING_WORKER
      || out.build !== approval.build || out.commit !== approval.workerCommit
      || out.version !== approval.workerVersion || !Array.isArray(checkpoint.acknowledged)
      || !["orchestrator", "observer"].every(x => checkpoint.acknowledged.includes(x))) {
    return { status: "BLOCKED", reason: "verified_upload_acknowledgments_missing" };
  }
  return { status: "PREPARED", plan: { job_id: approval.jobId, base_revision: approval.baseRevision,
    worker_sha: out.commit, worker_version: out.version, expires_at: Math.min(approval.expiresAt, nowSeconds + 900) } };
}
