import { matches, requestIsEmpty, tokenPattern } from "../worker/index.mjs";
import { validId } from "./job.mjs";
import { normalizeReceipt } from "./snapshot.mjs";
import { reportEnabled } from "./report.mjs";

const json = (status, body, headers = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
});
const block = (status, reason, headers) => json(status, { status: "BLOCKED", reason }, headers);

async function readReceipt(req) {
  if (req.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
      || !req.body) return null;
  const reader = req.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    let size = 0, input = "";
    for (let n = 0; n < 16; n++) {
      const { done, value } = await reader.read();
      if (done) return normalizeReceipt(JSON.parse(input + decoder.decode()));
      size += value.byteLength;
      if (size > 2048) return null;
      input += decoder.decode(value, { stream: true });
    }
    return null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function handleSnapshot(req, env, id, query) {
  const reader = env.THREAD_JOB_SECRET, publisher = env.THREAD_EVIDENCE_SECRET;
  if (env.THREAD_JOB_PILOT !== "1" || env.THREAD_SNAPSHOT_INTAKE !== "1"
      || typeof reader !== "string" || !tokenPattern.test(reader)
      || typeof publisher !== "string" || !tokenPattern.test(publisher) || reader === publisher) {
    return block(404, "snapshot_intake_unavailable");
  }
  if (!["GET", "POST"].includes(req.method)) return block(405, "method_not_allowed", { Allow: "GET, POST" });
  const writing = req.method === "POST";
  if (id === "latest" && writing) return block(405, "method_not_allowed", { Allow: "GET" });
  const supplied = (req.headers.get("authorization") ?? "").match(/^Bearer (\S+)$/)?.[1] ?? "";
  if (!tokenPattern.test(supplied) || !(await matches(supplied, writing ? publisher : reader))) {
    return block(401, "authentication_required");
  }
  let revision = null;
  if (query.size) {
    revision = query.get("revision");
    if (id !== "latest" || query.size !== 1 || !/^[a-f0-9]{40}$/.test(revision ?? "")) {
      return block(400, "invalid_snapshot_query");
    }
  }
  const receipt = writing ? await readReceipt(req) : null;
  if (writing && !receipt) return block(400, "invalid_snapshot_receipt");
  if (!writing && !(await requestIsEmpty(req))) return block(400, "body_not_allowed");
  if (typeof env.THREAD_JOBS?.getByName !== "function") return block(503, "journal_binding_missing");
  try {
    const stream = env.THREAD_JOBS.getByName("snapshot:project");
    let result = await stream.snapshot(writing ? "publish" : id === "latest" ? "latest" : "read", id, receipt);
    // Retain read access for individually-scoped receipts from the earlier pilot.
    if (result === null && !writing && id !== "latest") {
      result = await env.THREAD_JOBS.getByName("snapshot:" + id).snapshot("read", id, null);
    }
    if (id === "latest" && revision && result?.latest_observation?.expected_main_revision !== revision) {
      return json(200, {
        status: "UNVERIFIED", reason: result === null ? "snapshot_not_found" : "snapshot_revision_mismatch",
        expected_main_revision: revision, latest_observation: result?.latest_observation ?? null,
        last_good_receipt: result?.last_good_receipt ?? null,
      });
    }
    if (result === null) return block(404, "snapshot_not_found");
    if (id === "latest") return json(200, result);
    if (result.status === "BLOCKED" || (writing && result.reason === "snapshot_not_current")) {
      return json(409, result);
    }
    if (result.job_id === id) return json(200, result);
  } catch {
    // A transport failure is not proof that the write failed. Read the same ID first.
  }
  return json(503, { status: "UNVERIFIED", reason: "snapshot_result_unavailable", job_id: id });
}

async function handleReport(req, env, id, query) {
  const secret = env.THREAD_JOB_SECRET;
  if (!reportEnabled(env) || typeof secret !== "string" || !tokenPattern.test(secret)) {
    return block(404, "report_unavailable");
  }
  const supplied = (req.headers.get("authorization") ?? "").match(/^Bearer (\S+)$/)?.[1] ?? "";
  if (!tokenPattern.test(supplied) || !(await matches(supplied, secret))) return block(401, "authentication_required");
  if (!["GET", "POST"].includes(req.method)) return block(405, "method_not_allowed", { Allow: "GET, POST" });
  const revision = query.get("revision");
  const starting = req.method === "POST";
  if (starting ? query.size !== 1 || !/^[a-f0-9]{40}$/.test(revision ?? "") : query.size !== 0) {
    return block(400, "invalid_report_query");
  }
  if (!(await requestIsEmpty(req))) return block(400, "body_not_allowed");
  if (typeof env.THREAD_JOBS?.getByName !== "function") return block(503, "journal_binding_missing");
  const response = (row) => row?.job_id !== id ? null
    : starting && row.revision !== revision ? block(409, "report_revision_conflict")
      : json(row.phase === "waiting" ? 202 : row.phase === "blocked" ? 503 : 200, row);
  try {
    const report = env.THREAD_JOBS.getByName("report:" + id);
    if (typeof report?.readReport !== "function" || (starting && typeof report?.startReport !== "function")) {
      return block(503, "report_binding_missing");
    }
    const existing = await report.readReport();
    if (existing) return response(existing) ?? block(503, "report_result_mismatch");
    if (!starting) return block(404, "report_not_found");
    const snapshots = env.THREAD_JOBS.getByName("snapshot:project");
    if (typeof snapshots?.snapshot !== "function") return block(503, "snapshot_binding_missing");
    const input = await snapshots.snapshot("latest", "latest", null);
    if (!input || input.status === "UNVERIFIED" || input.latest_observation?.expected_main_revision !== revision) {
      return json(409, { status: "UNVERIFIED", reason: "matching_snapshot_unavailable", job_id: id });
    }
    try {
      const row = await report.startReport(id, input.latest_observation);
      return response(row) ?? json(409, { status: "UNVERIFIED", reason: "snapshot_not_current", job_id: id });
    } catch {
      const saved = await env.THREAD_JOBS.getByName("report:" + id).readReport();
      if (saved) return response(saved) ?? block(503, "report_result_mismatch");
    }
  } catch {
    // Never submit a second start after an ambiguous result.
  }
  return json(503, { status: "UNVERIFIED", reason: "report_result_unavailable", job_id: id });
}

export async function handle(req, env) {
  const url = new URL(req.url);
  if (url.pathname === "/staging/promotion-proof") {
    const secret = env.THREAD_STAGING_PROBE_SECRET;
    const supplied = (req.headers.get("authorization") ?? "").match(/^Bearer (\S+)$/)?.[1];
    if (env.THREAD_STAGING_PROMOTION_PROBE !== "1" || req.method !== "GET" || url.search
        || !tokenPattern.test(secret ?? "") || !tokenPattern.test(supplied ?? "")
        || !(await matches(supplied, secret))) return block(404, "job_unavailable");
    const version = env.THREAD_STAGING_VERSION?.id, commit = env.THREAD_STAGING_SOURCE_SHA;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version ?? "")
        || !/^[a-f0-9]{40}$/.test(commit ?? "")) return block(503, "staging_runtime_identity_missing");
    return json(200, { status: "OBSERVED", worker: "thread-supervised-job-pilot", version, commit });
  }
  const [, jobs, id, suffix, ordinal, ...extra] = url.pathname.split("/");
  const runNumber = (v) => typeof v === "string" && /^[1-9][0-9]{0,19}$/.test(v);
  const register = jobs === "builder-releases" && runNumber(suffix) && runNumber(ordinal) && !extra.length;
  const isEnrollment = jobs === "workflow-enrollments" && /^[a-f0-9]{40}$/.test(suffix ?? "")
    && runNumber(ordinal) && !extra.length;
  const isRelease = jobs === "builder-releases" && (suffix === undefined || register);
  const isClaim = jobs === "builder-claims" && (suffix === undefined || (runNumber(suffix) && ordinal === undefined));
  const isCandidate = jobs === "builder-results" && /^[a-f0-9]{40}$/.test(suffix ?? "") && ordinal === undefined;
  const isVerdict = jobs === "confirmer-results" && /^[a-f0-9]{40}$/.test(suffix ?? "")
    && ["PASS", "FAIL"].includes(ordinal) && extra.length === 1 && /^[a-f0-9]{64}$/.test(extra[0]);
  if ((isEnrollment || isRelease || isClaim || isCandidate || isVerdict) && validId(id)) {
    if (env.THREAD_BUILDER_STAGING !== "1") return block(404, "job_unavailable");
    if (req.method !== "POST") return block(405, "method_not_allowed", { Allow: "POST" });
    if (url.search || !(await requestIsEmpty(req))) return block(400, "invalid_claim_request");
    const supplied = (req.headers.get("authorization") ?? "").match(/^Bearer (\S+)$/)?.[1];
    if (!supplied || supplied.length > 12288) return block(401, "authentication_required");
    try {
      const job = env.THREAD_JOBS.getByName("builder-claim:" + id);
      const result = isEnrollment ? await job.enrollWorkflowRevision(id, suffix, ordinal, supplied)
        : isRelease ? await job.releaseBuilder(id, supplied, suffix, ordinal)
        : isClaim ? await job.claimBuilder(id, supplied, suffix)
        : isCandidate ? await job.submitBuilderCandidate(id, suffix, supplied)
        : await job.receiveConfirmerVerdict(id, suffix, ordinal, extra[0], supplied);
      if (isClaim && result?.job_id === id && result.phase === "release_pending") {
        return json(409, result);
      }
      if (result?.job_id === id && (isEnrollment ? result.phase === "workflow_registered" && result.workflow_sha === suffix
          && result.enrollment_run_id === ordinal : isRelease ? result.phase === "released"
          : isClaim ? result.phase === "claimed"
          : isCandidate ? result.phase === "candidate" && result.candidate_head === suffix
          : result.phase === "verdict_received" && result.candidate_head === suffix
            && result.verdict === ordinal && result.check_digest === extra[0])) {
        return json(isClaim ? 201 : 200, result);
      }
      return block(403, isEnrollment ? "workflow_enrollment_not_authorized_or_conflicting" : isRelease ? "release_not_authorized_or_conflicting"
        : isClaim ? "claim_not_authorized_or_already_taken" : isCandidate ? "candidate_not_authorized_or_conflicting" : "verdict_not_authorized_or_conflicting");
    } catch {
      return block(503, "claim_not_verified");
    }
  }
  if (jobs === "reports" && validId(id) && suffix === undefined) {
    return handleReport(req, env, id, url.searchParams);
  }
  if (jobs === "snapshots" && (validId(id) || id === "latest") && suffix === undefined) {
    return handleSnapshot(req, env, id, url.searchParams);
  }
  const secret = env.THREAD_JOB_SECRET;
  if (env.THREAD_JOB_PILOT !== "1" || typeof secret !== "string" || !tokenPattern.test(secret)
      || jobs !== "jobs" || !validId(id) || (suffix !== undefined && (suffix !== "advance" || !["0", "1"].includes(ordinal)))
      || extra.length || url.search) return block(404, "job_unavailable");
  const supplied = (req.headers.get("authorization") ?? "").match(/^Bearer (\S+)$/)?.[1] ?? "";
  if (!tokenPattern.test(supplied) || !(await matches(supplied, secret))) {
    return block(401, "authentication_required");
  }
  const action = suffix ? "advance:" + ordinal : req.method === "GET" ? "status" : "start";
  if ((suffix && req.method !== "POST") || (!suffix && !["GET", "POST"].includes(req.method))) {
    return block(405, "method_not_allowed", { Allow: suffix ? "POST" : "GET, POST" });
  }
  if (!(await requestIsEmpty(req))) return block(400, "body_not_allowed");
  if (typeof env.THREAD_JOBS?.getByName !== "function") return block(503, "journal_binding_missing");
  try {
    const result = await env.THREAD_JOBS.getByName(id).invoke(action, id);
    if (result !== null && result?.job_id !== id) {
      return json(503, { status: "UNVERIFIED", reason: "journal_result_mismatch", job_id: id });
    }
    return result === null ? block(404, "job_not_found")
      : json(result.blocked_reason ? 409 : 200, result);
  } catch {
    // An uncertain write gets one same-ID read, never a second write.
    if (action !== "status") {
      try {
        const saved = await env.THREAD_JOBS.getByName(id).invoke("status", id);
        const checkpoint = saved?.receipts?.[Number(ordinal)];
        if (saved?.job_id === id && saved.schema === 1
            && (action === "start" || checkpoint?.id === id + ":" + ordinal)) {
          return json(200, saved, { "X-Thread-Result": "reconciled" });
        }
      } catch {
        // An unavailable journal is not proof the write failed.
      }
    }
    return json(503, { status: "UNVERIFIED", reason: "journal_result_unavailable", job_id: id });
  }
}
