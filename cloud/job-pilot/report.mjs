// One authenticated Start generates a deterministic report from one pinned receipt.
import { validId } from "./job.mjs";
import { isCurrent, normalizeReceipt } from "./snapshot.mjs";

const slot = "project-report";
const maxWait = 5 * 60 * 1000;

function terminalEvent(row, phase, receiptId, now) {
  return {
    schema: 1, type: "thread.report.terminal", event_id: row.job_id + ":terminal",
    job_id: row.job_id, revision: row.revision, phase, receipt_id: receiptId,
    at: new Date(now).toISOString(),
  };
}

function read(storage) {
  const row = storage.sql.exec("SELECT payload FROM job WHERE id = ?", slot).toArray()[0];
  return row ? JSON.parse(row.payload) : null;
}

export function reportStatus(storage, now = Date.now()) {
  const row = read(storage);
  if (row?.phase !== "waiting" || now < row.deadline) return row;
  return { ...row, phase: "unverified", reason: "report_deadline_passed" };
}

export async function startReport(storage, id, receipt, now = Date.now()) {
  const existing = reportStatus(storage, now);
  if (existing) return existing;
  const pinned = normalizeReceipt(receipt);
  if (!validId(id) || !pinned || !isCurrent(pinned, now)) return null;
  if (typeof storage.setAlarm !== "function" || typeof storage.sync !== "function"
      || typeof storage.transactionSync !== "function") {
    return { job_id: id, revision: pinned.expected_main_revision, phase: "blocked", reason: "alarm_binding_missing" };
  }
  // The caller serializes starts and the alarm. Arm before inserting: an
  // interruption before insertion leaves at most a wake that finds no job.
  await storage.setAlarm(now + 1000);
  const row = { schema: 1, job_id: id, revision: pinned.expected_main_revision,
    phase: "waiting", deadline: now + maxWait, evidence: pinned, checkpoint: null, result: null };
  storage.sql.exec("INSERT INTO job (id, payload) VALUES (?, ?)", slot, JSON.stringify(row));
  return row;
}

export async function wakeReport(storage, now = Date.now()) {
  const checkpoint = storage.transactionSync(() => {
    const row = read(storage);
    if (row?.phase !== "waiting") return null;
    if (now >= row.deadline || !isCurrent(row.evidence, now)) {
      const next = { ...row, phase: "unverified", event: terminalEvent(row, "unverified", null, now),
        reason: now >= row.deadline
        ? "report_deadline_passed" : "snapshot_not_current" };
      storage.sql.exec("UPDATE job SET payload = ? WHERE id = ?", JSON.stringify(next), slot);
      return null;
    }
    if (row.checkpoint) return row.checkpoint;
    const checkpoint = row.job_id + ":evidence";
    storage.sql.exec("UPDATE job SET payload = ? WHERE id = ?", JSON.stringify({ ...row, checkpoint }), slot);
    return checkpoint;
  });
  if (!checkpoint) return;
  await storage.sync();
  storage.transactionSync(() => {
    const row = read(storage);
    if (row?.phase !== "waiting" || row.checkpoint !== checkpoint) return;
    // Done means the report exists, not that source checks passed.
    const result = { id: row.job_id + ":report", revision: row.revision,
      status: row.evidence.status, source_run_url: row.evidence.run_url };
    storage.sql.exec("UPDATE job SET payload = ? WHERE id = ?",
      JSON.stringify({ ...row, phase: "done", result, event: terminalEvent(row, "done", result.id, now) }), slot);
  });
}

export function reportEnabled(env) {
  return env.THREAD_JOB_PILOT === "1" && env.THREAD_SNAPSHOT_INTAKE === "1" && env.THREAD_REPORT_PILOT === "1";
}

export async function runReportAlarm(storage, env, now = Date.now()) {
  if (!reportEnabled(env)) return;
  await wakeReport(storage, now);
  if (env.THREAD_NOTICE_PILOT === "1") {
    await storage.sync();
    await deliverReportEvent(storage, env);
  }
}

// The staging relay is fixed to the verified private test PR. Never accept a
// destination, credential, or message from the caller.
const noticeEndpoint = "https://api.github.com/repos/shawnfra2013/Odin-private-bridge/issues/2/comments";

export async function deliverReportEvent(storage, env, send = (request, options) => globalThis.fetch(request, options)) {
  if (env.THREAD_NOTICE_PILOT !== "1") return;
  const row = read(storage);
  if (!row?.event || env.THREAD_NOTICE_JOB_ID !== row.job_id || row.delivery?.state === "posted") return;
  const save = (state, extra = {}) => storage.transactionSync(() => {
    const current = read(storage);
    if (current?.event?.event_id !== row.event.event_id || current.delivery?.state === "posted") return;
    const next = { ...current, delivery: { state, ...extra } };
    storage.sql.exec("UPDATE job SET payload = ? WHERE id = ?", JSON.stringify(next), slot);
  });
  const uncertain = row.delivery?.state === "submitting" || row.delivery?.state === "unverified";
  const secret = env.THREAD_NOTICE_GITHUB_TOKEN;
  if (typeof secret !== "string" || !/^github_pat_[a-zA-Z0-9_]{30,200}$/.test(secret)) {
    save(uncertain ? "unverified" : "blocked", { reason: "notice_credential_missing" });
    return;
  }
  const marker = "thread-terminal:v1:" + row.event.event_id + ":" + row.revision;
  const headers = { Authorization: "Bearer " + secret, Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2026-03-10", "User-Agent": "Thread-private-receipt-relay" };
  const matched = (c) => c?.body === marker && c?.user?.login === "shawnfra2013"
    && Number.isSafeInteger(c?.id) && c.id > 0;
  let readback, comments;
  try {
    readback = await send(noticeEndpoint + "?per_page=100", {
      headers, redirect: "manual", signal: AbortSignal.timeout(4000),
    });
    if (readback.ok) comments = await readback.json();
  } catch {
    save(uncertain ? "unverified" : "blocked", { reason: "notice_lookup_transport_failed" });
    return;
  }
  if (!readback.ok || readback.headers.get("link")?.includes('rel="next"')) {
    save(uncertain ? "unverified" : "blocked", { reason: "notice_lookup_unavailable" });
    return;
  }
  if (!Array.isArray(comments)) {
    save(uncertain ? "unverified" : "blocked", { reason: "notice_lookup_invalid" });
    return;
  }
  const original = comments.find(matched);
  if (original) {
    save("posted", { comment_id: original.id });
    return;
  }
  if (uncertain) {
    save("unverified", { reason: "notice_acknowledgment_missing" });
    return;
  }
  save("submitting");
  await storage.sync();
  let result;
  try {
    const posted = await send(noticeEndpoint, { method: "POST", headers: { ...headers,
      "Content-Type": "application/json" }, body: JSON.stringify({ body: marker }),
      redirect: "manual", signal: AbortSignal.timeout(4000) });
    if (posted.status === 201) result = await posted.json();
  } catch {
    // Leave a durable failure receipt; reconciliation must not resubmit.
  }
  if (!matched(result)) {
    save("unverified", { reason: "notice_post_unconfirmed" });
    return;
  }
  save("posted", { comment_id: result.id });
}
