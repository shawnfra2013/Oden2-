// Source-only staging claim. This stores admission, not execution or a wake.
import { validId } from "./job.mjs";
import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";

export function initBuilderClaims(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS builder_claim (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
}

export async function claimBuilder(storage, env, id, token, options = {}) {
  if (env.THREAD_BUILDER_STAGING !== "1" || !validId(id)
      || typeof env.THREAD_BUILDER_PLAN !== "string" || env.THREAD_BUILDER_PLAN.length > 2048) return null;
  let pin;
  try { pin = JSON.parse(env.THREAD_BUILDER_PLAN); } catch { return null; }
  const now = options.now ?? Math.floor(Date.now() / 1000);
  if (pin?.jobId !== id || pin.purpose !== "builder-claim"
      || !Number.isSafeInteger(pin.issue) || pin.issue < 1
      || !Number.isSafeInteger(pin.expiresAt) || pin.expiresAt <= now || pin.expiresAt - now > 3600) return null;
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
