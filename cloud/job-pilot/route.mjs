import { matches, requestIsEmpty, tokenPattern } from "../worker/index.mjs";
import { validId } from "./job.mjs";

const json = (status, body, headers = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
});
const block = (status, reason, headers) => json(status, { status: "BLOCKED", reason }, headers);

export async function handle(req, env) {
  const url = new URL(req.url);
  const [, jobs, id, suffix, ordinal, ...extra] = url.pathname.split("/");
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
    // Do not infer failure or success from a lost response. Inspect the same ID.
    return json(503, { status: "UNVERIFIED", reason: "journal_result_unavailable", job_id: id });
  }
}
