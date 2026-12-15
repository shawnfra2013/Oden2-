import { githubClient, trustedBot, publishOnce } from "./preflight-mailbox-ingress.mjs";
import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";

export const runtimeProofPath = "/staging/runtime-identity";
const hex32 = /^[a-f0-9]{32}$/;
const hex40 = /^[a-f0-9]{40}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const runId = /^[1-9][0-9]{0,15}$/;
const fields = "base,job,run,version,workflow";
const shape = p => p && typeof p === "object" && [fields, "base,job,mode,run,version,workflow", "base,job,mode,receipt,run,version,workflow"].includes(Object.keys(p).sort().join(","))
    && (p.mode === undefined ? p.receipt === undefined : p.mode === "arm" ? p.receipt === undefined
      : p.mode === "ack" && runId.test(p.receipt ?? "") && Number.isSafeInteger(Number(p.receipt)))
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
    purpose: p.mode === "arm" ? "staging-owner-preflight-arm" : p.mode === "ack" ? "staging-owner-preflight-ack" : "staging-runtime-proof",
    ...(p.mode === "ack" ? { receiptId: p.receipt } : {}), repository: "shawnfra2013/Thread-Private-Bridge",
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
  if (!proof) return null;
  if (!p.mode) return { status: "OBSERVED", worker: "thread-supervised-job-pilot", version };
  const clock = deps.clock ?? Date.now;
  const exact = [p.job, p.base, p.run, "1", p.version, p.workflow].join(":");
  const existing = await storage.get("owner-preflight:expected");
  if (p.mode === "arm") {
    if (existing) return null;
    const deadline = clock() + 30000;
    await storage.put("owner-preflight:expected", { exact, deadline });
    await storage.setAlarm(deadline);
    const github = githubClient(env.THREAD_NOTICE_GITHUB_TOKEN, deps.fetcher ?? fetch);
    const outbox = { get: k => storage.get("owner-preflight:armed:" + k), put: (k, v) => storage.put("owner-preflight:armed:" + k, v) };
    if (!await publishOnce(outbox, github, "threader-owner-preflight-armed:v1:" + exact)) return null;
    return { status: "ARMED", worker: "thread-supervised-job-pilot", version };
  }
  if (existing?.exact !== exact || clock() > existing.deadline) return null;
  const github = githubClient(env.THREAD_NOTICE_GITHUB_TOKEN, deps.fetcher ?? fetch);
  const row = await github("/issues/comments/" + p.receipt);
  const marker = "threader-staging-step:v1:" + [p.job, p.base, p.run, "1", "stage-ready", "success"].join(":");
  if (row?.id !== Number(p.receipt) || !trustedBot(row) || row.body !== marker
      || row.issue_url !== "https://api.github.com/repos/shawnfra2013/Thread-Private-Bridge/issues/2"
      || row.created_at !== row.updated_at || clock() > existing.deadline) return null;
  const created = Date.parse(row.created_at);
  if (!Number.isFinite(created) || created < existing.deadline - 30000 - 1000 || created > clock() + 2000) return null;
  const outbox = { get: k => storage.get("owner-preflight:" + k), put: (k, v) => storage.put("owner-preflight:" + k, v) };
  const reply = "threader-owner-preflight-ack:v1:" + exact + ":" + p.receipt;
  if (!await publishOnce(outbox, github, reply) || clock() > existing.deadline) return null;
  await storage.put("owner-preflight:acknowledged", { exact, receipt: p.receipt });
  return { status: "ACKNOWLEDGED", receipt: p.receipt, worker: "thread-supervised-job-pilot", version };
}

export async function inspectOwnerPreflightAlarm(storage, env, clock = Date.now, fetcher = fetch) {
  const expected = await storage.get("owner-preflight:expected");
  if (!expected) return null;
  const ack = await storage.get("owner-preflight:acknowledged");
  if (ack?.exact === expected.exact) return { status: "ACKNOWLEDGED" };
  if (clock() < expected.deadline) {
    await storage.setAlarm(expected.deadline);
    return { status: "WAITING" };
  }
  try {
    const github = githubClient(env.THREAD_NOTICE_GITHUB_TOKEN, fetcher);
    const outbox = { get: k => storage.get("owner-preflight:alert:" + k), put: (k, v) => storage.put("owner-preflight:alert:" + k, v) };
    const notice = await publishOnce(outbox, github, "threader-owner-preflight-timeout:v1:" + expected.exact);
    return { status: "BLOCKED", notice: notice ? "stored" : "unverified" };
  } catch { return { status: "BLOCKED", notice: "unverified" }; }
}
