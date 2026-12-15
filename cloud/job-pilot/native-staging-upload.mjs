// Prove one approved, upload-only Job Pilot build. Never deploy or expose provider logs.
import { STAGING_WORKER } from "./staging-promotion.mjs";

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SHA = /^[a-f0-9]{40}$/;
const BRANCH = "staging/job-pilot-cloudflare";
const ROOT = "/cloud/job-pilot";
const COMMAND = "npx --yes wrangler@4.173.1 versions upload";
const OWNER = "shawnfra2013";
const REPO = "Thread";
const VERSION_LINE = /^Worker Version ID:\s+([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const RECIPIENTS = ["orchestrator", "observer"];

export async function verifyNativeStagingUpload(plan, connection) {
  if (plan?.environment !== "staging" || plan.worker !== STAGING_WORKER
      || !ID.test(plan.build ?? "") || !SHA.test(plan.commit ?? "")
      || !/^[a-f0-9]{32}$/.test(connection?.accountId ?? "")
      || !/^[a-f0-9]{32}$/.test(connection.workerId ?? "") || !ID.test(connection.triggerId ?? "")
      || typeof connection.request !== "function") {
    return { status: "BLOCKED", reason: "invalid_staging_upload_scope" };
  }
  let version = null;
  const result = (status, reason) => ({ status, reason, worker: STAGING_WORKER,
    build: plan.build, commit: plan.commit, version });
  const root = "/accounts/" + connection.accountId;
  const buildPath = root + "/builds/builds/" + plan.build;
  const read = async path => {
    const reply = await connection.request({ method: "GET", path });
    if (reply?.success !== true || !reply.result) throw new Error("unconfirmed");
    return reply.result;
  };
  try {
    const build = await read(buildPath);
    const m = build.build_trigger_metadata;
    const t = build.trigger;
    if (build.build_uuid !== plan.build || t?.trigger_uuid !== connection.triggerId
        || t.external_script_id !== connection.workerId || m?.provider_type !== "github"
        || m.provider_account_name !== OWNER || m.repo_name !== REPO || m.branch !== BRANCH
        || m.build_trigger_source !== "push_event" || m.commit_hash !== plan.commit
        || m.root_directory !== ROOT || m.deploy_command !== COMMAND) {
      return result("BLOCKED", "build_outside_approved_scope");
    }
    if (build.status !== "stopped") return result("WAITING", "build_not_terminal");
    if (build.build_outcome !== "success") return result("FAIL", "build_not_successful");
    const logs = await read(buildPath + "/logs");
    if (logs.truncated !== false || !Array.isArray(logs.lines) || logs.lines.length > 4096) {
      return result("UNVERIFIED", "build_receipt_incomplete");
    }
    const matches = new Set();
    for (const entry of logs.lines) {
      if (!Array.isArray(entry) || typeof entry[1] !== "string" || entry[1].length > 8192) continue;
      const match = VERSION_LINE.exec(entry[1].trim());
      if (match) matches.add(match[1]);
    }
    if (matches.size !== 1) return result("UNVERIFIED", "upload_version_missing_or_ambiguous");
    const candidate = [...matches][0];
    const uploaded = await read(root + "/workers/scripts/" + STAGING_WORKER + "/versions/" + candidate);
    if (uploaded.id !== candidate) return result("UNVERIFIED", "worker_version_unconfirmed");
    version = candidate;
    return result("PASS", "exact_upload_verified_not_activated");
  } catch {
    return result("UNVERIFIED", "provider_evidence_unavailable");
  }
}

export async function checkpointNativeStagingUpload(plan, adapter, now = Date.now()) {
  const upload = await verifyNativeStagingUpload(plan, adapter);
  if (upload.status === "WAITING" || !upload.worker) return upload;
  if (!Number.isSafeInteger(plan.ackDeadline) || plan.ackDeadline <= 0) {
    return { status: "BLOCKED", reason: "ack_deadline_missing", upload };
  }
  const key = ["staging-upload-v1", upload.build, upload.commit,
    upload.version ?? "none", upload.status, upload.reason].join(":");
  // Existing durable selection/queue: the key is idempotent. An accepted send
  // isn't a delivery acknowledgment, and an uncertain write isn't retried here.
  let queued, receipts;
  try {
    queued = await adapter.queuePromotionNoticeOnce(key, upload, [...RECIPIENTS]);
    receipts = await adapter.readVerifiedAcknowledgments(key);
  } catch {
    return { status: now >= plan.ackDeadline ? "FAIL" : "WAITING",
      reason: "receipt_verification_unavailable", upload };
  }
  const matched = RECIPIENTS.filter(recipient => (Array.isArray(receipts) ? receipts : []).some(r =>
    r?.key === key && r.recipient === recipient && r.verified === true && r.status === "acknowledged"
    && Number.isSafeInteger(r.at) && r.at > 0 && r.at <= Math.min(now, plan.ackDeadline)));
  if (matched.length !== RECIPIENTS.length) {
    return { status: now >= plan.ackDeadline ? "FAIL" : "WAITING",
      reason: "required_upload_ack_missing", queued: queued === true, acknowledged: matched, upload };
  }
  return { status: upload.status, reason: upload.reason, acknowledged: matched, upload };
}
