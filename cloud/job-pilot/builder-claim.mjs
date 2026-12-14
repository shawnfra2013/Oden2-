// Source-only staging claim. This stores admission, not execution or a wake.
import { validId } from "./job.mjs";
import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";

export function initBuilderClaims(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS builder_claim (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec("CREATE TABLE IF NOT EXISTS builder_candidate (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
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

export async function claimBuilder(storage, env, id, token, options = {}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const pin = activePlan(env, id, now);
  if (!pin) return null;
  let receipt = null;
  const verified = await verifyGitHubRun(token, pin, {
    ...options,
    now,
    claimOnce: () => storage.transactionSync(() => {
      const candidate = { job_id: id, issue: pin.issue, revision: pin.sourceRevision,
        workflow_run_id: pin.runId, phase: "claimed", claimed_at: new Date(now * 1000).toISOString() };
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
  const pin = activePlan(env, id, now);
  if (!pin || typeof head !== "string" || !/^[a-f0-9]{40}$/.test(head) || head === pin.sourceRevision) return null;
  let receipt = null;
  const verified = await verifyGitHubRun(token, { ...pin, purpose: "builder-result", candidateHead: head }, {
    ...options,
    now,
    claimOnce: () => storage.transactionSync(() => {
      const claim = storage.sql.exec("SELECT payload FROM builder_claim WHERE id = ?", id).toArray()[0];
      if (!claim) return false;
      const saved = JSON.parse(claim.payload);
      if (saved?.phase !== "claimed" || saved.job_id !== id || saved.issue !== pin.issue
          || saved.revision !== pin.sourceRevision || saved.workflow_run_id !== pin.runId) return false;
      const candidate = { job_id: id, issue: pin.issue, base_revision: pin.sourceRevision,
        candidate_head: head, workflow_run_id: pin.runId, phase: "candidate",
        submitted_at: new Date(now * 1000).toISOString() };
      storage.sql.exec(
        "INSERT INTO builder_candidate (id, payload) VALUES (?, ?) ON CONFLICT(id) DO NOTHING RETURNING id",
        id, JSON.stringify(candidate),
      ).toArray();
      const result = JSON.parse(storage.sql.exec(
        "SELECT payload FROM builder_candidate WHERE id = ?", id).toArray()[0].payload);
      if (result?.job_id !== id || result.issue !== pin.issue || result.base_revision !== pin.sourceRevision
          || result.candidate_head !== head || result.workflow_run_id !== pin.runId || result.phase !== "candidate") return false;
      receipt = result;
      return true;
    }),
  });
  return verified ? receipt : null;
}
