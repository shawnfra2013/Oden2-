import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";

export const runtimeProofPath = "/staging/runtime-identity";
const hex32 = /^[a-f0-9]{32}$/;
const hex40 = /^[a-f0-9]{40}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const runId = /^[1-9][0-9]{0,15}$/;
const fields = "base,job,run,version,workflow";
const shape = p => p && typeof p === "object" && Object.keys(p).sort().join(",") === fields
    && Object.values(p).every(x => typeof x === "string") && hex32.test(p.job)
    && hex40.test(p.base) && hex40.test(p.workflow) && runId.test(p.run) && uuid.test(p.version);
const status = (http, body) => Response.json(body, { status: http, headers: { "Cache-Control": "no-store" } });

export async function handleRuntimeIdentity(req, env) {
  if (env.THREAD_STAGING_RUNTIME_OIDC !== "1" || req.method !== "POST" || new URL(req.url).search)
    return status(404, { status: "BLOCKED" });
  const token = /^Bearer ([A-Za-z0-9_.-]{1,12288})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token || req.headers.get("content-type") !== "application/json" || !req.body)
    return status(404, { status: "BLOCKED" });
  const reader = req.body.getReader();
  try {
    let bytes = 0, chunks = [];
    for (let i = 0; i < 64; i++) {
      const { value, done } = await reader.read();
      if (done) {
        const data = new Uint8Array(bytes);
        let offset = 0;
        for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
        const p = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
        if (!shape(p) || typeof env.THREAD_JOBS?.getByName !== "function") break;
        const obj = env.THREAD_JOBS.getByName("staging-runtime-proof:" + p.run);
        const proof = await obj.verifyStagingRuntime(p, token);
        if (proof) return status(200, proof);
        break;
      }
      bytes += value.byteLength;
      if (bytes > 512) break;
      chunks.push(value);
    }
  } catch { /* Fail closed without logging credentials. */ }
  finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  return status(404, { status: "BLOCKED" });
}

export async function verifyStagingRuntime(storage, env, p, token, deps = {}) {
  const version = env.THREAD_STAGING_VERSION?.id;
  if (env.THREAD_STAGING_RUNTIME_OIDC !== "1" || !shape(p) || version !== p.version) return null;
  const proof = await verifyGitHubRun(token, {
    purpose: "staging-runtime-proof", repository: "shawnfra2013/Thread-Private-Bridge",
    repositoryId: "1464749309", ownerId: "78291932", actorId: "78291932",
    workflow: ".github/workflows/threader-staging-orchestration.yml", runId: p.run,
    sourceRevision: p.base, workflowSha: p.workflow, version: p.version, jobId: p.job,
  }, {
    now: deps.now, fetchKeys: deps.fetchKeys,
    async claimOnce(scope, jti, expires) {
      if (await storage.get(scope)) return false;
      await storage.put(scope, { jti, expires });
      return (await storage.get(scope))?.jti === jti;
    },
  });
  return proof ? { status: "OBSERVED", worker: "thread-supervised-job-pilot", version } : null;
}
