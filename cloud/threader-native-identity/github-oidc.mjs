// Source-only proof. The caller must supply server-owned pins and an atomic replay claim.
// This verifier never signs, logs, returns a bearer, or grants GitHub repository access.
const issuer = "https://token.actions.githubusercontent.com";
const jwks = issuer + "/.well-known/jwks";
const sha = /^[a-f0-9]{40}$/;
const id = /^[1-9][0-9]{0,19}$/;
const repoName = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const workflowPath = /^\.github\/workflows\/[A-Za-z0-9_.-]+\.ya?ml$/;
const safePart = /^[A-Za-z0-9_-]+$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const writer = new TextEncoder();

function decode(part) {
  if (!safePart.test(part) || part.length % 4 === 1) throw new Error("invalid encoding");
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  if (btoa(bin).replace(/=+$/, "") !== b64) throw new Error("noncanonical encoding");
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function readKeys(response) {
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 32768) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  const json = JSON.parse(utf8.decode(bytes));
  return Array.isArray(json?.keys) && json.keys.length <= 16 ? json.keys : null;
}

export async function verifyGitHubRun(token, pin, {
  now = Math.floor(Date.now() / 1000),
  fetchKeys = (...args) => fetch(...args),
  claimOnce,
  diagnose,
} = {}) {
  let stage = "input";
  const denied = () => {
    try { if (typeof diagnose === "function") diagnose(stage); } catch { /* no authorization change */ }
    return null;
  };
  if (typeof token !== "string" || token.length > 12288 || typeof claimOnce !== "function"
      || !Number.isSafeInteger(now) || !pin || !repoName.test(pin.repository ?? "")
      || !workflowPath.test(pin.workflow ?? "") || !sha.test(pin.workflowSha ?? "")
      || !sha.test(pin.sourceRevision ?? "")
      || ![pin.repositoryId, pin.ownerId, pin.actorId, pin.runId].every((v) => typeof v === "string" && id.test(v))) return denied();
  try {
    stage = "token_format";
    const parts = token.split(".");
    if (parts.length !== 3) return denied();
    const [h, p, s] = parts;
    const header = JSON.parse(utf8.decode(decode(h)));
    if (header?.alg !== "RS256" || typeof header.kid !== "string" || !safePart.test(header.kid)
        || header.kid.length > 160 || (header.typ !== undefined && header.typ !== "JWT")
        || Object.keys(header).some((k) => !["alg", "kid", "typ", "x5t", "x5t#S256"].includes(k))) return denied();
    const c = JSON.parse(utf8.decode(decode(p)));
    stage = "approved_identity_scope";
    const buildClaim = pin.purpose === "builder-claim";
    const buildResult = pin.purpose === "builder-result";
    const confirm = pin.purpose === "confirmer-verdict";
    const release = pin.purpose === "builder-release";
    const enroll = pin.purpose === "workflow-enrollment";
    const stagingGrant = pin.purpose === "staging-promotion-grant";
    const preflightAck = pin.purpose === "preflight-receipt-ack";
    const ownerStageAck = pin.purpose === "staging-owner-preflight-ack";
    const ownerStageArm = pin.purpose === "staging-owner-preflight-arm";
    const ownerPlan = pin.purpose === "staging-owner-plan";
    const runtimeProof = pin.purpose === "staging-runtime-proof" || ownerStageAck || ownerStageArm || ownerPlan;
    if (runtimeProof && (pin.stageProof === true || pin.orchestration !== undefined
        || pin.repository !== "shawnfra2013/Thread-Private-Bridge" || pin.repositoryId !== "1464749309"
        || pin.ownerId !== "78291932" || pin.actorId !== "78291932"
        || pin.workflow !== ".github/workflows/threader-staging-orchestration.yml"
        || !/^[a-f0-9]{32}$/.test(pin.jobId ?? "")
        || (ownerPlan && !/^[a-f0-9]{64}$/.test(pin.planDigest ?? ""))
        || (ownerStageAck && (typeof pin.receiptId !== "string" || !id.test(pin.receiptId)))
        || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(pin.version ?? ""))) return denied();
    if (preflightAck && (pin.stageProof === true || pin.orchestration !== undefined
        || pin.workflow !== ".github/workflows/threader-tracked-ci-completion.yml"
        || typeof pin.receiptId !== "string" || !id.test(pin.receiptId)
        || typeof pin.receiptRunId !== "string" || !id.test(pin.receiptRunId))) return denied();
    if (stagingGrant && (pin.stageProof === true
        || pin.workflow !== ".github/workflows/threader-staging-authenticator.yml"
        || pin.worker !== "thread-supervised-job-pilot"
        || !/^[a-f0-9]{32}$/.test(pin.jobId ?? "")
        || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(pin.version ?? "")
        || !Number.isSafeInteger(pin.approvalExpiresAt) || pin.approvalExpiresAt <= now
        || pin.approvalExpiresAt - now > 3600)) return denied();
    if (enroll && (pin.stageProof === true || !/^[a-f0-9]{32}$/.test(pin.jobId ?? "")
        || pin.workflow !== ".github/workflows/threader-approved-release.yml")) return denied();
    if (pin.purpose !== undefined && !buildClaim && !buildResult && !confirm && !release && !enroll && !stagingGrant && !preflightAck && !runtimeProof) return denied();
    const proof = pin.stageProof === true;
    // Explicit server-owned mode for reusable jobs inside one owner-started run.
    // This binds a stage identity; it never authorizes a job or bypasses its journal.
    const orchestrated = pin.orchestration === "owner-parent-v1";
    if (pin.orchestration !== undefined && (!orchestrated || proof
        || !(enroll || buildClaim || buildResult || confirm))) return denied();
    if ((buildClaim || buildResult) && (proof || !/^[a-f0-9]{32}$/.test(pin.jobId ?? "")
                      || pin.workflow !== ".github/workflows/threader-approved-build.yml")) return denied();
    if (proof && pin.workflow !== ".github/workflows/threader-native-wake-proof.yml") return denied();
    if (confirm && (proof || !/^[a-f0-9]{32}$/.test(pin.jobId ?? "")
                    || pin.workflow !== ".github/workflows/threader-approved-confirm.yml"
                    || !["PASS", "FAIL"].includes(pin.verdict)
                    || !/^[a-f0-9]{64}$/.test(pin.checkDigest ?? ""))) return denied();
    if (release && (proof || !/^[a-f0-9]{32}$/.test(pin.jobId ?? "")
                    || pin.workflow !== ".github/workflows/threader-approved-release.yml"
                    || typeof pin.builderRunId !== "string" || !id.test(pin.builderRunId)
                    || pin.builderRunId === pin.runId)) return denied();
    if ((buildResult || confirm) && (!sha.test(pin.candidateHead ?? "") || pin.candidateHead === pin.sourceRevision)) return denied();
    const ref = proof ? "refs/heads/dev/thread-receipt-wake" : "refs/heads/main";
    const [owner, repo] = pin.repository.split("/");
    const subjectScope = preflightAck || runtimeProof ? ":environment:thread-staging" : ":ref:" + ref;
    const subjects = ["repo:" + pin.repository + subjectScope,
      "repo:" + owner + "@" + pin.ownerId + "/" + repo + "@" + pin.repositoryId + subjectScope];
    const expected = {
      iss: issuer, aud: preflightAck
        ? "threader:staging:preflight-receipt-ack:" + pin.receiptId + ":" + pin.receiptRunId + ":" + pin.runId + ":" + pin.sourceRevision
        : runtimeProof
        ? "threader:staging:" + (ownerStageAck ? "owner-preflight-ack" : ownerStageArm ? "owner-preflight-arm" : ownerPlan ? "owner-plan" : "runtime-proof") + ":" + pin.jobId + ":" + pin.runId + ":" + pin.sourceRevision + ":" + pin.version + (ownerStageAck ? ":" + pin.receiptId : ownerPlan ? ":" + pin.planDigest : "")
        : buildClaim || buildResult || confirm || release || enroll || stagingGrant
        ? "threader:staging:" + pin.purpose + ":" + pin.jobId + ":" + pin.runId + ":" + pin.sourceRevision
          + (buildResult || confirm ? ":" + pin.candidateHead : "")
          + (confirm ? ":" + pin.verdict + ":" + pin.checkDigest : "")
          + (release ? ":" + pin.builderRunId : "")
          + (stagingGrant ? ":" + pin.worker + ":" + pin.version : "")
        : "threader:staging:source-check:" + pin.runId + ":" + pin.sourceRevision,
      repository: pin.repository, repository_id: pin.repositoryId, repository_owner_id: pin.ownerId,
      repository_visibility: "private", actor_id: pin.actorId, ref, ref_type: "branch",
      event_name: preflightAck ? "workflow_run" : proof ? "push" : "workflow_dispatch", run_attempt: "1", run_id: pin.runId,
      sha: pin.workflowSha, workflow_sha: pin.workflowSha, workflow_ref: pin.repository + "/" + (orchestrated
        ? ".github/workflows/threader-staging-orchestration.yml" : pin.workflow) + "@" + ref,
      ...(orchestrated ? { job_workflow_ref: pin.repository + "/" + pin.workflow + "@" + ref,
        job_workflow_sha: pin.workflowSha } : {}),
      runner_environment: "github-hosted",
      ...(preflightAck || runtimeProof ? { environment: "thread-staging" } : {}),
    };
    if (orchestrated && (typeof c?.check_run_id !== "string" || !id.test(c.check_run_id))) return denied();
    if (!c || !subjects.includes(c.sub) || Object.entries(expected).some(([k, v]) => c[k] !== v)
        || ![c.iat, c.nbf, c.exp].every(Number.isSafeInteger)
        || c.iat > now || c.nbf > now || c.exp <= now
        || c.exp <= c.iat || c.exp <= c.nbf || c.exp - c.iat > 600 || now - c.iat > 600
        || typeof c.jti !== "string" || !/^[A-Za-z0-9_.-]{16,160}$/.test(c.jti)) return denied();
    stage = "issuer_keys_fetch";
    // Reject redirects without depending on a Workers compatibility flag.
    const fetched = await fetchKeys(jwks, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(3000) });
    if (fetched.status >= 300 && fetched.status < 400) {
      stage = "issuer_keys_redirect";
      return denied();
    }
    if (!fetched.ok) {
      stage = "issuer_keys_http";
      return denied();
    }
    stage = "issuer_keys_response";
    const keys = await readKeys(fetched);
    stage = "issuer_key_selection";
    const matching = keys?.filter((k) => k?.kid === header.kid) ?? [];
    const key = matching.length === 1 ? matching[0] : null;
    if (key?.kty !== "RSA" || key.alg !== "RS256" || key.use !== "sig"
        || typeof key.n !== "string" || typeof key.e !== "string") return denied();
    const n = decode(key.n).length;
    if (n < 256 || n > 1024 || key.e !== "AQAB") return denied();
    stage = "issuer_key_import";
    const imported = await crypto.subtle.importKey("jwk", {
      kty: "RSA", n: key.n, e: key.e, alg: "RS256", ext: true,
    }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    stage = "signature_verification";
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", imported, decode(s), writer.encode(h + "." + p))) return denied();
    stage = "journal_commit";
    const replayScope = stagingGrant ? pin.repositoryId + ":staging-promotion:" + pin.jobId
      : preflightAck ? pin.repositoryId + ":preflight-receipt-ack:" + pin.receiptId
      : runtimeProof ? pin.repositoryId + ":" + pin.purpose + ":" + pin.runId
      : pin.repositoryId + ":" + pin.runId + (orchestrated ? ":" + pin.purpose + ":" + c.check_run_id : "");
    if (stagingGrant && c.exp > pin.approvalExpiresAt) return denied();
    if (await claimOnce(replayScope, c.jti, c.exp, orchestrated ? c.check_run_id : undefined) !== true) return denied();
    return { runId: pin.runId, workflowSha: pin.workflowSha, sourceRevision: pin.sourceRevision,
      ...(orchestrated ? { checkRunId: c.check_run_id } : {}) };
  } catch {
    return denied();
  }
}
