import { matches, requestIsEmpty } from "../worker/index.mjs";

export const stagingRegressionPath = "/staging/test-one-regression";
const response = (status, body) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
});
const hidden = () => response(404, { status: "not_found" });
const run = (id) => "https://github.com/shawnfra2013/Oden2-/actions/runs/" + id;
const stamp = (now) => new Date(Math.floor(now / 1000) * 1000).toISOString().replace(".000Z", "Z");

export async function runStagingRegression(req, env, now = Date.now()) {
  const url = new URL(req.url);
  const bearer = req.headers.get("authorization") ?? "";
  const fixture = req.headers.get("x-thread-fixture") ?? "";
  const secret = env.THREAD_REGRESSION_SECRET;
  if (env.THREAD_STAGING_REGRESSION !== "1" || url.pathname !== stagingRegressionPath ||
      url.search || req.method !== "POST" || !/^Bearer [a-f0-9]{64}$/.test(bearer) ||
      !/^[a-f0-9]{64}$/.test(secret ?? "") || !/^[a-f0-9]{32}$/.test(fixture) ||
      !(await matches(bearer.slice(7), secret)) || !(await requestIsEmpty(req))) return hidden();
  try {
    const job = env.THREAD_JOBS.getByName("regression:test-one:" + fixture);
    if (await job.snapshot("latest", "latest", null)) return response(409, { status: "fixture_already_used" });
    const original = {
      status: "PASS", reason: "exact_source_check_passed", run_url: run(1101),
      snapshot_run_url: run(1100), artifact_id: 1, artifact_digest: "sha256:" + "c".repeat(64),
      producer_revision: "a".repeat(40), expected_main_revision: "b".repeat(40),
      observed_at_utc: stamp(now - 30000),
    };
    const late = { ...original, status: "PENDING", reason: "exact_run_not_complete",
      artifact_id: 2, observed_at_utc: stamp(now - 20000) };
    const next = { ...late, run_url: run(1102), artifact_id: 3, observed_at_utc: stamp(now - 10000) };
    const first = await job.snapshot("publish", "1".repeat(32), original);
    const delayed = await job.snapshot("publish", "2".repeat(32), late);
    const saved = await job.snapshot("latest", "latest", null);
    const other = await job.snapshot("publish", "3".repeat(32), next);
    const ok = first?.status === "PASS" && delayed?.reason === "snapshot_run_already_terminal" &&
      saved?.status === "PASS" && other?.status === "PENDING";
    return response(ok ? 200 : 422, { ok, fixture, completed: saved?.status ?? null,
      delayed: delayed?.reason ?? null, newRun: other?.status ?? null });
  } catch {
    return response(503, { status: "fixture_unavailable" });
  }
}
