import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";
import { acknowledgePreflightReceipt } from "./preflight-orchestrator-ack.mjs";
import { inspectPreflightAcknowledgmentWatch } from "./coding-watchdog.mjs";

const REPO_ID = 1464749309, OWNER_ID = 78291932, MAILBOX = 2, PR = 18;
const BRANCH = "thread/staging-owner-orchestration";
const RELAY_PATH = ".github/workflows/threader-tracked-ci-completion.yml";
const RELAY_FLOW = 454159988;
const ORIGIN = "https://api.github.com/repos/shawnfra2013/Thread-Private-Bridge";
const COMMENT_PATH = "/issues/2/comments";
const MAX = 131072;
export const preflightMailboxPath = "/staging/preflight-mailbox";
const RECEIPT = /^threader-tracked-ci:v1:([a-f0-9]{32}):18:([a-f0-9]{40}):([1-9][0-9]{0,15}):([1-9][0-9]{0,15}):1:(success|failure|cancelled|timed_out|skipped|startup_failure|action_required)$/;
const valid = x => Number.isSafeInteger(x) && x > 0;
const json = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function boundedBytes(body) {
  if (!body) return null;
  const reader = body.getReader(), chunks = [];
  let length = 0;
  try {
    for (let n = 0; n < 80; n++) {
      const { done, value } = await reader.read();
      if (done) {
        const out = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.length; }
        return out;
      }
      length += value.byteLength;
      if (length > MAX) return null;
      chunks.push(value);
    }
    return null;
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

async function signedBody(req, secret) {
  let sig = req.headers.get("x-hub-signature-256");
  if (typeof secret !== "string" || secret.length < 32 || secret.length > 128
      || !/^sha256=[a-f0-9]{64}$/.test(sig ?? "")) return null;
  const body = await boundedBytes(req.body);
  if (!body?.length) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  if (!await crypto.subtle.verify("HMAC", key,
    Uint8Array.from(sig.slice(7).match(/../g), x => parseInt(x, 16)), body)) return null;
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body)); } catch { return null; }
}

const WRITE = "preflight-ack-outbox";
const WATCH = "preflight-ack-watch";
const ACK = "preflight-ack-record";

function githubClient(secret, fetcher) {
  if (typeof secret !== "string" || !/^[A-Za-z0-9_.-]{24,512}$/.test(secret)) throw Error("mailbox_access_unavailable");
  return async (path, value) => {
    const res = await fetcher(ORIGIN + path, {
      method: value === undefined ? "GET" : "POST", redirect: "error",
      signal: AbortSignal.timeout(4000),
      headers: { "Authorization": "Bearer " + secret, "Accept": "application/vnd.github+json", "Content-Type": "application/json",
        "User-Agent": "Thread-Staging-Bridge" },
      ...(value === undefined ? {} : { body: JSON.stringify(value) }),
    });
    if (!res.ok) throw Error("mailbox_request_failed");
    const data = await boundedBytes(res.body);
    if (!data?.length) throw Error("incomplete_mailbox_read");
    if (path.startsWith(COMMENT_PATH + "?") && /rel="next"/.test(res.headers.get("Link") ?? "")) {
      throw Error("incomplete_mailbox_history");
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  };
}
const trustedBot = row => row?.user?.login === "github-actions[bot]" && row.user.type === "Bot";

async function publishOnce(storage, github, marker) {
  // Read before writing. If the prior write is uncertain, never try it again.
  const existing = await storage.get(WRITE);
  if (existing && existing.body !== marker) return false;
  const rows = await github(COMMENT_PATH + "?per_page=100");
  if (!Array.isArray(rows)) return false;
  if (rows.some(row => row.body === marker && trustedOwnPost(row, existing))) return true;
  if (existing) return false;
  await storage.put(WRITE, { body: marker, state: "reserved" });
  const post = await github(COMMENT_PATH, { body: marker });
  if (post.body !== marker || !valid(post.id) || !valid(post.user?.id)) return false;
  await storage.put(WRITE, { body: marker, state: "confirmed", commentId: post.id, authorId: post.user.id });
  return true;
}
const trustedOwnPost = (row, ref) => ref?.state === "confirmed" && row.id === ref.commentId && row.user?.id === ref.authorId;

export async function handlePreflightMailbox(req, env) {
  if (env.THREAD_STAGING_PREFLIGHT_ACK !== "1" || new URL(req.url).search) return json(404, { status: "BLOCKED" });
  if (req.method !== "POST") return json(405, { status: "BLOCKED" });
  const authorization = req.headers.get("authorization");
  if (authorization !== null) {
    if (env.THREAD_STAGING_PREFLIGHT_OIDC !== "1") return json(401, { status: "REJECTED" });
    const token = /^Bearer ([A-Za-z0-9_.-]{1,12288})$/.exec(authorization)?.[1];
    if (!token || req.headers.get("content-type") !== "application/json") return json(401, { status: "REJECTED" });
    try {
      const bytes = await boundedBytes(req.body);
      if (!bytes || bytes.length > 128) return json(401, { status: "REJECTED" });
      const payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      if (!payload || Object.keys(payload).sort().join(",") !== "receiptId,relayRun"
          || !valid(payload.receiptId) || !valid(payload.relayRun)) return json(401, { status: "REJECTED" });
      if (typeof env.THREAD_JOBS?.getByName !== "function") return json(503, { status: "UNVERIFIED" });
      const channel = env.THREAD_JOBS.getByName("preflight-ack:" + payload.receiptId);
      const result = await channel.recordPreflightMailboxOidc(payload.receiptId, payload.relayRun, token);
      return json(result.status === "UNVERIFIED" ? 503 : result.status === "REJECTED" ? 401 : 200, result);
    } catch { return json(503, { status: "UNVERIFIED" }); }
  }
  if (env.THREAD_STAGING_PREFLIGHT_OIDC === "1") return json(401, { status: "REJECTED" });
  if (req.headers.get("x-github-event") !== "issue_comment") return json(202, { status: "IGNORED" });
  let event;
  try { event = await signedBody(req, env.THREAD_STAGING_RECEIPT_WEBHOOK_SECRET); } catch { /* no raw evidence in logs */ }
  if (!event) return json(401, { status: "REJECTED" });
  const comment = event.comment;
  if (event.action !== "created" || event.repository?.id !== REPO_ID || event.issue?.number !== MAILBOX
      || !event.issue.pull_request || !valid(comment?.id) || !trustedBot(comment)
      || !RECEIPT.test(comment.body ?? "")) return json(202, { status: "IGNORED" });
  if (typeof env.THREAD_JOBS?.getByName !== "function") return json(503, { status: "UNVERIFIED" });
  const channel = env.THREAD_JOBS.getByName("preflight-ack:" + comment.id);
  try {
    const result = await channel.recordPreflightMailboxComment(comment.id);
    return json(result.status === "UNVERIFIED" ? 503 : 200, result);
  } catch { return json(503, { status: "UNVERIFIED" }); }
}

export async function recordPreflightMailboxComment(storage, env, commentId, clock = Date.now, fetcher = fetch, oidc = null) {
  try {
    const github = githubClient(env.THREAD_NOTICE_GITHUB_TOKEN, fetcher);
    const comment = await github("/issues/comments/" + commentId);
    const m = RECEIPT.exec(comment?.body ?? "");
    if (!m || comment.id !== commentId || !trustedBot(comment) ||
        comment.issue_url !== ORIGIN + "/issues/2" || comment.updated_at !== comment.created_at)
      return { status: "REJECTED", reason: "mailbox_receipt_not_trusted" };
    const [, job, revision, flow, run, outcome] = m;
    const runId = Number(run), workflow = Number(flow);
    if (oidc !== null) {
      if (env.THREAD_STAGING_PREFLIGHT_OIDC !== "1" || !valid(oidc.relayRun))
        return { status: "REJECTED", reason: "relay_identity_not_authorized" };
      const relay = await github("/actions/runs/" + oidc.relayRun);
      if (relay?.id !== oidc.relayRun || relay.workflow_id !== RELAY_FLOW
          || relay.path !== RELAY_PATH || relay.head_branch !== "main"
          || relay.event !== "workflow_run" || relay.run_attempt !== 1 || relay.status !== "in_progress"
          || relay.repository?.id !== REPO_ID || relay.head_repository?.id !== REPO_ID
          || relay.actor?.id !== OWNER_ID)
        return { status: "REJECTED", reason: "relay_identity_not_authorized" };
      const authorization = await verifyGitHubRun(oidc.token, {
        purpose: "preflight-receipt-ack", repository: "shawnfra2013/Thread-Private-Bridge",
        repositoryId: String(REPO_ID), ownerId: String(OWNER_ID), actorId: String(OWNER_ID),
        runId: String(relay.id), workflow: RELAY_PATH, workflowSha: relay.head_sha, sourceRevision: revision,
        receiptId: String(commentId), receiptRunId: run,
      }, {
        now: Math.floor(clock() / 1000), fetchKeys: fetcher,
        claimOnce: async (key, jti, expires) => {
          // The calling Durable Object serializes this claim with receipt acceptance.
          if (await storage.get(key)) return false;
          await storage.put(key, { jti, expires });
          const saved = await storage.get(key);
          return saved?.jti === jti && saved.expires === expires;
        },
      });
      if (!authorization) return { status: "REJECTED", reason: "relay_identity_not_authorized" };
    } else if (env.THREAD_STAGING_PREFLIGHT_OIDC === "1") {
      return { status: "REJECTED", reason: "relay_identity_required" };
    }
    const prior = await storage.get(ACK);
    if (prior?.receiptId === commentId) return { status: "RECORDED", reason: "prior_ack_no_repeat", receiptId: commentId };
    const [p, evidence, rows] = await Promise.all([github("/pulls/18"), github("/actions/runs/" + run),
      github(COMMENT_PATH + "?per_page=100")]);
    const current = clock(), occurred = Date.parse(comment.created_at);
    if (!Number.isFinite(occurred) || occurred > current + 30000 || current - occurred > 900000 ||
        p.number !== PR || p.state !== "open" || p.user?.id !== OWNER_ID
        || p.base?.ref !== "main" || p.base?.repo?.id !== REPO_ID || p.head?.repo?.id !== REPO_ID
        || p.head?.ref !== BRANCH || p.head.sha !== revision) return { status: "REJECTED", reason: "review_scope_not_current" };
    const enrollment = "threader-tracked-ci-armed:v1:" + job + ":18:" + revision + ":" + flow + ":" + run + ":1:registered";
    if (!Array.isArray(rows) || !rows.some(r => trustedBot(r) && r.body === enrollment))
      return { status: "REJECTED", reason: "matching_enrollment_missing" };
    const identity = { job, pr: PR, revision, workflow, run: runId, attempt: 1 };
    const watch = { receiptId: commentId, run: runId, revision, attempt: 1, deadline: current + 30000 };
    const existingWatch = await storage.get(WATCH);
    if (!existingWatch) {
      await storage.put(WATCH, watch);
      await storage.setAlarm(watch.deadline);
    }
    return acknowledgePreflightReceipt(commentId, {
      async readPrivateMailboxComment() {
        return { id: comment.id, repositoryId: REPO_ID, mailbox: MAILBOX, sender: comment.user.login,
          senderVerified: true, edited: false, body: comment.body };
      },
      async readExpectedPreflight() { return { ...identity, status: "waiting_for_preflight" }; },
      async readTrustedRun() {
        return { id: evidence.id, workflowId: evidence.workflow_id, repositoryId: evidence.repository?.id,
          headRepositoryId: evidence.head_repository?.id, actorId: evidence.actor?.id,
          pr: evidence.pull_requests?.some(r => r.number === PR && r.base?.repo?.id === REPO_ID) ? PR : null,
          event: evidence.event, path: String(evidence.path ?? "").split("@")[0], attempt: evidence.run_attempt,
          head: evidence.head_sha, status: evidence.status, outcome: evidence.conclusion };
      },
      async saveExpectedPreflightAndAckOnce(receiptIdentity, ack) {
        if (JSON.stringify(receiptIdentity) !== JSON.stringify(identity)) return false;
        const savedAt = clock(), deadline = existingWatch?.deadline ?? watch.deadline;
        if (savedAt > deadline) return false;
        await storage.put(ACK, { ...ack, savedAt });
        const verified = await storage.get(ACK);
        return verified?.key === ack.key && verified.savedAt === savedAt;
      },
      async queuePrivateNoticeOnce(key, ack) {
        const marker = key + ":" + ack.revision + ":" + ack.run + ":1:" + ack.disposition;
        return publishOnce(storage, github, marker);
      },
    });
  } catch { return { status: "UNVERIFIED", reason: "private_receiver_unavailable" }; }
}

export async function inspectPreflightMailboxAlarm(storage, env, clock = Date.now, fetcher = fetch) {
  const watch = await storage.get(WATCH);
  if (!watch) return null;
  let ack = await storage.get(ACK);
  // A saved acknowledgment whose mailbox write wasn't confirmed is still a
  // handoff gap. Don't let a local checkpoint hide missing delivery.
  if (ack && (await storage.get(WRITE))?.state !== "confirmed") ack = null;
  const outcome = inspectPreflightAcknowledgmentWatch(watch, ack, clock());
  if (outcome?.status === "WAITING") await storage.setAlarm(watch.deadline);
  if (outcome?.status === "BLOCKED") {
    try {
      const github = githubClient(env.THREAD_NOTICE_GITHUB_TOKEN, fetcher);
      const marker = outcome.key + ":" + outcome.revision + ":" + outcome.run + ":1:thread_preflight_acknowledgment_missing";
      // Alert has its own reservation, separate from an uncertain ack.
      const noticeStorage = {
        get: k => storage.get("watchdog:" + k),
        put: (k, v) => storage.put("watchdog:" + k, v),
      };
      outcome.notice = await publishOnce(noticeStorage, github, marker) ? "stored" : "unverified";
    } catch { outcome.notice = "unverified"; }
    await storage.put("preflight-ack-watch-result", outcome);
  }
  return outcome;
}
