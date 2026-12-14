// Source-only staging claim. This stores admission, not execution or a wake.
import { matchesCodingWatch, readCodingWatch } from "./coding-watchdog.mjs";
import { stagingHandoff } from "./staging-handoff.mjs";
import { validId } from "./job.mjs";
import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";

export function initBuilderClaims(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS builder_held (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS workflow_enrollment (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS builder_release (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS builder_claim (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS builder_candidate (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS confirmer_verdict (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS orchestrator_ack (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
}

function activePlan(env, id, now) {
  if (env.THREAD_BUILDER_STAGING !== "1" || !validId(id)
      || typeof env.THREAD_BUILDER_PLAN !== "string" || env.THREAD_BUILDER_PLAN.length > 2048) return null;
  let pin;
  try { pin = JSON.parse(env.THREAD_BUILDER_PLAN); } catch { return null; }
  if (pin?.jobId !== id || pin.purpose !== "builder-claim"
      || !Number.isSafeInteger(pin.issue) || pin.issue < 1
      || !Number.isSafeInteger(pin.expiresAt) || pin.expiresAt <= now || pin.expiresAt - now > 3600) return null;
  return pin;
}

const runId = (v) => typeof v === "string" && /^[1-9][0-9]{0,19}$/.test(v);
const revision = (v) => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
function approvedWorkflowPlan(storage, env, id, now) {
  const pin = activePlan(env, id, now);
  if (pin?.workflowRegistration === undefined) return pin;
  if (pin.workflowRegistration !== "github-action" || pin.registration !== "release-action") return null;
  const row = storage.sql.exec("SELECT payload FROM workflow_enrollment WHERE id = ?", id).toArray()[0];
  const bound = row && JSON.parse(row.payload);
  if (!bound || bound.phase !== "workflow_registered" || bound.job_id !== id
      || bound.revision !== pin.sourceRevision || bound.expires_at !== pin.expiresAt
      || !revision(bound.workflow_sha)
      || (pin.orchestration === "owner-parent-v1" && !runId(bound.enrollment_check_run_id))) return null;
  return { ...pin, workflowSha: bound.workflow_sha, releaseWorkflowSha: bound.workflow_sha,
    confirmerWorkflowSha: bound.workflow_sha, enrollmentRunId: bound.enrollment_run_id,
    enrollmentCheckRunId: bound.enrollment_check_run_id };
}

export async function enrollWorkflowRevision(storage, env, id, workflowSha, enrollmentRun, token, options = {}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const trace = (stage) => {
    if (env.THREAD_STAGE_ENROLLMENT_TRACE === "1" && runId(enrollmentRun)) {
      console.info("thread_stage_enrollment_trace", enrollmentRun, stage);
    }
  };
  const plan = activePlan(env, id, now);
  if (plan?.workflowRegistration !== "github-action" || plan.registration !== "release-action"
      || !runId(enrollmentRun) || !revision(workflowSha) || !revision(plan.sourceRevision)
      || !runId(plan.releaseActorId) || ["workflowSha", "releaseWorkflowSha", "confirmerWorkflowSha"]
        .some((field) => plan[field] !== undefined)) {
    trace("staging_plan_rejected");
    return null;
  }
  const automatic = plan.releaseMode === "owner-enrollment";
  if (plan.orchestration === "owner-parent-v1" && !automatic) return null;
  if (automatic && (!revision(plan.confirmerCandidateHead)
      || !/^[a-f0-9]{64}$/.test(plan.confirmerCheckDigest ?? "") || env.THREAD_BUILDER_WATCHDOG !== "1")) return null;
  const pin = { ...plan, purpose: "workflow-enrollment", workflowSha, runId: enrollmentRun,
    actorId: plan.releaseActorId, workflow: ".github/workflows/threader-approved-release.yml" };
  let receipt = null;
  const verified = await verifyGitHubRun(token, pin, { ...options, now,
    diagnose: trace,
    claimOnce: (_scope, _jti, _exp, checkRunId) => storage.transactionSync(() => {
      const expected = { job_id: id, revision: plan.sourceRevision, workflow_sha: workflowSha,
        ...(checkRunId ? { enrollment_check_run_id: checkRunId } : {}),
        enrollment_run_id: enrollmentRun, expires_at: plan.expiresAt, phase: "workflow_registered",
        ...(automatic ? { release_authority: "owner-enrollment", candidate_head: plan.confirmerCandidateHead,
          check_digest: plan.confirmerCheckDigest } : {}) };
      storage.sql.exec(
        "INSERT INTO workflow_enrollment (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
        id, JSON.stringify(expected),
      );
      const row = storage.sql.exec("SELECT payload FROM workflow_enrollment WHERE id = ?", id).toArray()[0];
      const saved = row && JSON.parse(row.payload);
      if (!saved || Object.entries(expected).some(([k, v]) => saved[k] !== v)) return false;
      receipt = saved;
      return true;
    }),
  });
  if (verified) trace("registered");
  return verified ? receipt : null;
}

function claimPlan(storage, env, id, now, proposed) {
  const pin = approvedWorkflowPlan(storage, env, id, now);
  if (!pin || pin.registration !== "release-action") return pin;
  if (pin.runId !== undefined || pin.releaseRunId !== undefined) return null;
  const row = storage.sql.exec("SELECT payload FROM builder_release WHERE id = ?", id).toArray()[0];
  const bound = row ? JSON.parse(row.payload) : null;
  if (!bound) return runId(proposed) ? { ...pin, runId: proposed } : null;
  if (bound.job_id !== id || bound.revision !== pin.sourceRevision || bound.expires_at !== pin.expiresAt
      || bound.phase !== "released" || bound.attempt !== 1 || !runId(bound.builder_run_id)
      || !runId(bound.release_run_id) || (proposed !== undefined && proposed !== bound.builder_run_id)) return null;
  return { ...pin, runId: bound.builder_run_id, releaseRunId: bound.release_run_id };
}

export async function claimBuilder(storage, env, id, token, options = {}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const pin = claimPlan(storage, env, id, now, options.proposedRun);
  if (!pin || (pin.releaseMode === "owner-enrollment" && env.THREAD_BUILDER_WATCHDOG !== "1")) return null;
  let receipt = null;
  const verified = await verifyGitHubRun(token, pin, {
    ...options,
    now,
    claimOnce: (_scope, _jti, _exp, checkRunId) => storage.transactionSync(() => {
      const parent = pin.orchestration === "owner-parent-v1";
      if (parent && (pin.runId !== pin.enrollmentRunId || !runId(checkRunId)
          || checkRunId === pin.enrollmentCheckRunId)) return false;
      const row = storage.sql.exec("SELECT payload FROM builder_release WHERE id = ?", id).toArray()[0];
      if (!row) {
        if (pin.workflowRegistration === "github-action") {
          const held = { job_id: id, workflow_sha: pin.workflowSha, builder_run_id: pin.runId,
            expires_at: Math.min(pin.expiresAt, now + 60), state: "waiting_for_release",
            ...(parent ? { builder_check_run_id: checkRunId } : {}) };
          storage.sql.exec("INSERT INTO builder_held (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
            id, JSON.stringify(held));
          const prior = storage.sql.exec("SELECT payload FROM builder_held WHERE id = ?", id).toArray()[0];
          const saved = prior && JSON.parse(prior.payload);
          if (saved?.builder_run_id !== pin.runId || saved?.workflow_sha !== pin.workflowSha
              || (parent && saved?.builder_check_run_id !== checkRunId)
              || !Number.isSafeInteger(saved?.expires_at) || saved.expires_at <= now) return false;
        }
        // This signed run matches the plan but has not been released.
        // Do not write a claim or grant permission to run.
        receipt = { job_id: id, revision: pin.sourceRevision,
          workflow_run_id: pin.runId, phase: "release_pending" };
        return true;
      }
      const allow = JSON.parse(row.payload);
      if (allow?.phase !== "released" || allow.job_id !== id || allow.revision !== pin.sourceRevision
          || allow.builder_run_id !== pin.runId || allow.attempt !== 1
          || (pin.releaseRunId !== undefined && allow.release_run_id !== pin.releaseRunId)
          || !runId(allow.release_run_id) || allow.expires_at !== pin.expiresAt
          || (parent && allow.builder_check_run_id !== checkRunId)) return false;
      if (env.THREAD_BUILDER_WATCHDOG === "1" && !matchesCodingWatch(readCodingWatch(storage, id), allow, now * 1000)) {
        receipt = { job_id: id, revision: pin.sourceRevision, workflow_run_id: pin.runId, phase: "release_pending" };
        return true;
      }
      const candidate = { job_id: id, issue: pin.issue, revision: pin.sourceRevision,
        workflow_run_id: pin.runId, phase: "claimed", claimed_at: new Date(now * 1000).toISOString(),
        ...(parent ? { builder_check_run_id: checkRunId } : {}) };
      const written = storage.sql.exec(
        "INSERT INTO builder_claim (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
        id, JSON.stringify(candidate),
      ).toArray();
      if (written.length !== 1 || written[0].id !== id) return false;
      receipt = candidate;
      return true;
    }),
  });
  return verified ? receipt : null;
}

export async function submitBuilderCandidate(storage, env, id, head, token, options = {}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const pin = claimPlan(storage, env, id, now);
  if (!pin || typeof head !== "string" || !/^[a-f0-9]{40}$/.test(head) || head === pin.sourceRevision
      || (pin.orchestration === "owner-parent-v1" && head !== pin.confirmerCandidateHead)) return null;
  let receipt = null;
  const verified = await verifyGitHubRun(token, { ...pin, purpose: "builder-result", candidateHead: head }, {
    ...options,
    now,
    claimOnce: (_scope, _jti, _exp, checkRunId) => storage.transactionSync(() => {
      const parent = pin.orchestration === "owner-parent-v1";
      const claim = storage.sql.exec("SELECT payload FROM builder_claim WHERE id = ?", id).toArray()[0];
      if (!claim) return false;
      const saved = JSON.parse(claim.payload);
      if (saved?.phase !== "claimed" || saved.job_id !== id || saved.issue !== pin.issue
          || saved.revision !== pin.sourceRevision || saved.workflow_run_id !== pin.runId
          || (parent && (!runId(checkRunId) || saved.builder_check_run_id !== checkRunId))) return false;
      const candidate = { job_id: id, issue: pin.issue, base_revision: pin.sourceRevision,
        candidate_head: head, workflow_run_id: pin.runId, phase: "candidate",
        submitted_at: new Date(now * 1000).toISOString(),
        ...(parent ? { builder_check_run_id: checkRunId } : {}) };
      storage.sql.exec(
        "INSERT INTO builder_candidate (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
        id, JSON.stringify(candidate),
      ).toArray();
      const result = JSON.parse(storage.sql.exec(
        "SELECT payload FROM builder_candidate WHERE id = ?", id).toArray()[0].payload);
      if (result?.job_id !== id || result.issue !== pin.issue || result.base_revision !== pin.sourceRevision
          || result.candidate_head !== head || result.workflow_run_id !== pin.runId || result.phase !== "candidate"
          || (parent && result.builder_check_run_id !== checkRunId)) return false;
      receipt = result;
      return true;
    }),
  });
  return verified ? receipt : null;
}

export async function receiveConfirmerVerdict(storage, env, id, head, verdict, digest, token, options = {}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const plan = claimPlan(storage, env, id, now);
  const parent = plan?.orchestration === "owner-parent-v1";
  const confirmerRun = parent ? plan.enrollmentRunId : plan?.confirmerRunId;
  if (!plan || !/^[a-f0-9]{40}$/.test(head ?? "") || !["PASS", "FAIL"].includes(verdict)
      || !/^[a-f0-9]{64}$/.test(digest ?? "") || !runId(confirmerRun)
      || (parent ? confirmerRun !== plan.runId : confirmerRun === plan.runId)
      || !/^[a-f0-9]{40}$/.test(plan.confirmerWorkflowSha ?? "")
      || typeof plan.confirmerActorId !== "string" || plan.confirmerCheckDigest !== digest) return null;
  let receipt = null;
  const pin = { ...plan, purpose: "confirmer-verdict", candidateHead: head, verdict, checkDigest: digest,
    workflow: ".github/workflows/threader-approved-confirm.yml", runId: confirmerRun,
    workflowSha: plan.confirmerWorkflowSha, actorId: plan.confirmerActorId };
  const verified = await verifyGitHubRun(token, pin, {
    ...options,
    now,
    claimOnce: async (_scope, _jti, _exp, checkRunId) => {
      const row = storage.sql.exec("SELECT payload FROM builder_candidate WHERE id = ?", id).toArray()[0];
      if (!row) return false;
      const proposal = JSON.parse(row.payload);
      if (proposal?.phase !== "candidate" || proposal.job_id !== id || proposal.issue !== plan.issue
          || proposal.base_revision !== plan.sourceRevision || proposal.candidate_head !== head
          || proposal.workflow_run_id !== plan.runId
          || (parent && (!runId(proposal.builder_check_run_id) || !runId(checkRunId)
              || [proposal.builder_check_run_id, plan.enrollmentCheckRunId].includes(checkRunId)))) return false;
      // Hold the object's concurrency gate while arming and saving. An alarm
      // can be stray after a failed write; it never acknowledges a missing row.
      const acknowledged = storage.sql.exec("SELECT id FROM orchestrator_ack WHERE id = ?", id).toArray().length;
      if (!acknowledged && options.arm !== undefined) {
        if (typeof options.arm !== "function") return false;
        await options.arm();
      }
      return storage.transactionSync(() => {
        const item = { job_id: id, issue: plan.issue, candidate_head: head, base_revision: plan.sourceRevision,
          builder_run_id: plan.runId, confirmer_run_id: pin.runId, check_digest: digest, verdict,
          phase: "verdict_received", received_at: new Date(now * 1000).toISOString(),
          ...(parent ? { confirmer_check_run_id: checkRunId } : {}) };
        storage.sql.exec(
          "INSERT INTO confirmer_verdict (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
          id, JSON.stringify(item),
        ).toArray();
        const saved = JSON.parse(storage.sql.exec("SELECT payload FROM confirmer_verdict WHERE id = ?", id)
          .toArray()[0].payload);
        const stable = Object.keys(item).filter((key) => key !== "received_at");
        if (!saved || stable.some((key) => saved[key] !== item[key])) return false;
        receipt = saved;
        return true;
      });
    },
  });
  return verified ? receipt : null;
}

export function consumeConfirmerVerdict(storage, clock = () => new Date().toISOString()) {
  return storage.transactionSync(() => {
    const pending = storage.sql.exec("SELECT id, payload FROM confirmer_verdict LIMIT 2").toArray();
    if (!pending.length) return null;
    const { id, payload } = pending[0];
    if (pending.length !== 1 || !validId(id)) throw new Error("ambiguous_verdict");
    const item = JSON.parse(payload);
    if (item?.phase !== "verdict_received" || item.job_id !== id
        || !/^[a-f0-9]{40}$/.test(item.candidate_head ?? "") || !["PASS", "FAIL"].includes(item.verdict)
        || !/^[a-f0-9]{64}$/.test(item.check_digest ?? "")) throw new Error("invalid_verdict");
    const saved = storage.sql.exec("SELECT payload FROM orchestrator_ack WHERE id = ?", id).toArray()[0];
    if (saved) return JSON.parse(saved.payload);
    const ack = { job_id: id, candidate_head: item.candidate_head,
      confirmer_run_id: item.confirmer_run_id, check_digest: item.check_digest,
      phase: "orchestrator_acknowledged", disposition: item.verdict === "PASS" ? "ready_for_review" : "revision_needed",
      observed_at: clock() };
    storage.sql.exec("INSERT INTO orchestrator_ack (id, payload) VALUES (?, ?) RETURNING id",
                     id, JSON.stringify(ack)).toArray();
    return ack;
  });
}

// Internal only: a verified Builder hold wakes the Worker, but the earlier owner
// enrollment supplies authority. A Builder token alone cannot grant a release.
export function authorizeHeldBuilder(storage, env, id, pending, now = Math.floor(Date.now() / 1000)) {
  if (pending?.phase !== "release_pending" || pending.job_id !== id || !runId(pending.workflow_run_id)
      || env.THREAD_BUILDER_WATCHDOG !== "1") return null;
  return storage.transactionSync(() => {
    const plan = approvedWorkflowPlan(storage, env, id, now);
    if (plan?.workflowRegistration !== "github-action" || plan.releaseMode !== "owner-enrollment"
        || pending.revision !== plan.sourceRevision) return null;
    const read = (table) => {
      const row = storage.sql.exec("SELECT payload FROM " + table + " WHERE id = ?", id).toArray()[0];
      return row && JSON.parse(row.payload);
    };
    const enrolled = read("workflow_enrollment");
    const held = read("builder_held");
    if (enrolled?.release_authority !== "owner-enrollment" || !runId(enrolled.enrollment_run_id)
        || (plan.orchestration === "owner-parent-v1"
          ? enrolled.enrollment_run_id !== pending.workflow_run_id || !runId(held?.builder_check_run_id)
            || held.builder_check_run_id === enrolled.enrollment_check_run_id
          : enrolled.enrollment_run_id === pending.workflow_run_id)
        || enrolled.candidate_head !== plan.confirmerCandidateHead || enrolled.check_digest !== plan.confirmerCheckDigest
        || !held || held.builder_run_id !== pending.workflow_run_id || !Number.isSafeInteger(held.expires_at)
        || held.expires_at <= now || stagingHandoff({enrollment: enrolled, held}).action !== "release_exact_builder") return null;
    const stable = { job_id: id, revision: plan.sourceRevision, builder_run_id: held.builder_run_id,
      attempt: 1, release_run_id: enrolled.enrollment_run_id, expires_at: plan.expiresAt,
      authority: "owner-enrollment", phase: "released",
      ...(held.builder_check_run_id ? { builder_check_run_id: held.builder_check_run_id } : {}) };
    const entry = { ...stable, released_at: new Date(now * 1000).toISOString() };
    storage.sql.exec("INSERT INTO builder_release (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING",
      id, JSON.stringify(entry));
    const saved = read("builder_release");
    return saved && Object.entries(stable).every(([key, value]) => saved[key] === value) ? saved : null;
  });
}

export async function releaseBuilder(storage, env, id, token, options = {}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  let plan = approvedWorkflowPlan(storage, env, id, now);
  if (plan?.releaseMode === "owner-enrollment") return null;
  if (plan?.registration === "release-action") {
    if (plan.runId !== undefined || plan.releaseRunId !== undefined
        || !runId(options.proposedRun) || !runId(options.releaseRun)) return null;
    plan = { ...plan, runId: options.proposedRun, releaseRunId: options.releaseRun };
  } else if (options.proposedRun !== undefined || options.releaseRun !== undefined) {
    return null;
  }
  if (!plan || typeof plan.releaseRunId !== "string" || plan.releaseRunId === plan.runId
      || !/^[a-f0-9]{40}$/.test(plan.releaseWorkflowSha ?? "")
      || typeof plan.releaseActorId !== "string") return null;
  const pin = { ...plan, purpose: "builder-release", builderRunId: plan.runId,
    workflow: ".github/workflows/threader-approved-release.yml", runId: plan.releaseRunId,
    workflowSha: plan.releaseWorkflowSha, actorId: plan.releaseActorId };
  let receipt = null;
  const verified = await verifyGitHubRun(token, pin, {
    ...options,
    now,
    claimOnce: () => storage.transactionSync(() => {
      const stable = { job_id: id, revision: plan.sourceRevision, builder_run_id: plan.runId,
        attempt: 1, release_run_id: pin.runId, expires_at: plan.expiresAt, phase: "released" };
      if (plan.workflowRegistration === "github-action") {
        const priorRelease = storage.sql.exec("SELECT payload FROM builder_release WHERE id = ?", id).toArray()[0];
        if (!priorRelease) {
          const row = storage.sql.exec("SELECT payload FROM builder_held WHERE id = ?", id).toArray()[0];
          const held = row && JSON.parse(row.payload);
          if (!held || held.builder_run_id !== plan.runId
              || !Number.isSafeInteger(held.expires_at) || held.expires_at <= now
              || stagingHandoff({ enrollment: { job_id: id, workflow_sha: plan.workflowSha }, held })
                .action !== "release_exact_builder") return false;
        }
      }
      const proposed = { ...stable, released_at: new Date(now * 1000).toISOString() };
      storage.sql.exec(
        "INSERT INTO builder_release (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
        id, JSON.stringify(proposed),
      ).toArray();
      const row = storage.sql.exec("SELECT payload FROM builder_release WHERE id = ?", id).toArray()[0];
      const saved = row && JSON.parse(row.payload);
      if (!saved || Object.entries(stable).some(([k, value]) => saved[k] !== value)) return false;
      receipt = saved;
      return true;
    }),
  });
  return verified ? receipt : null;
}
