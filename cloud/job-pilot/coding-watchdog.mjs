// Bounded event-driven watchdog. No loop, polling, inference, or dispatch.
export function initCodingWatch(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS coding_watch (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
}

export function readCodingWatch(storage, id) {
  const row = storage.sql.exec("SELECT payload FROM coding_watch WHERE id = ?", id).toArray()[0];
  return row ? JSON.parse(row.payload) : null;
}

function write(storage, id, row) {
  storage.sql.exec("INSERT INTO coding_watch (id,payload) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload", id, JSON.stringify(row));
}

export function matchesCodingWatch(row, release, now) {
  return row?.phase === "armed" && row.job_id === release.job_id
    && row.revision === release.revision && row.run_id === release.builder_run_id
    && row.release_run_id === release.release_run_id && row.deadline > now;
}

// Invoked under the Durable Object's concurrency gate after authenticated release.
export async function armCodingWatch(storage, release, setAlarm, now = Date.now()) {
  const id = release.job_id;
  const prior = readCodingWatch(storage, id);
  if (prior?.phase !== undefined && prior.phase !== "arming") return matchesCodingWatch(prior, release, now);
  // The pilot has one active watch per Durable Object. Keep history without
  // letting a second job replace the active job's one-shot alarm.
  const active = storage.sql.exec("SELECT id FROM coding_watch WHERE id <> ? AND json_extract(payload, '$.phase') IN ('arming','armed') LIMIT 1", id).toArray()[0];
  if (active) return false;
  const deadline = prior?.deadline ?? Math.min(now + 600_000, release.expires_at * 1000);
  const record = { job_id: id, revision: release.revision, run_id: release.builder_run_id,
    release_run_id: release.release_run_id, deadline, phase: "arming",
    last_verified: "released", waiting_on: "builder" };
  if (!Number.isFinite(deadline) || deadline <= now || (prior && JSON.stringify(prior) !== JSON.stringify(record))) return false;
  write(storage, id, record);
  await setAlarm(deadline);
  write(storage, id, { ...record, phase: "armed" });
  return true;
}

export function inspectCodingWatch(storage, now = Date.now(), acknowledged = null) {
  const rows = storage.sql.exec("SELECT id,payload FROM coding_watch WHERE json_extract(payload, '$.phase') = 'armed' LIMIT 2").toArray();
  if (rows.length !== 1) return null;
  const {id, payload} = rows[0];
  const watch = JSON.parse(payload);
  if (watch.phase !== "armed") return null;
  const claim = storage.sql.exec("SELECT id FROM builder_claim WHERE id = ?", id).toArray()[0];
  const candidate = storage.sql.exec("SELECT payload FROM builder_candidate WHERE id = ?", id).toArray()[0];
  const proof = candidate ? JSON.parse(candidate.payload) : null;
  const done = acknowledged?.job_id === id && proof?.workflow_run_id === watch.run_id
    && acknowledged?.candidate_head === proof?.candidate_head;
  if (!done && now < watch.deadline) return { phase: "armed", deadline: watch.deadline };
  const read = { ...watch, phase: done ? "complete" : "stalled",
    checked_at: now, last_verified: done ? "thread_acknowledged" : candidate ? "candidate_submitted" : claim ? "claimed" : "released",
    waiting_on: done ? null : candidate ? "confirmer" : "builder" };
  write(storage, id, read);
  return read;
}

// Called by the existing one-shot watchdog for a persisted preflight-completion
// checkpoint. The observer's wake is not Thread's acknowledgment.
export function inspectPreflightAcknowledgmentWatch(watch, acknowledgment, now = Date.now()) {
  if (!watch || ![watch.receiptId, watch.run, watch.deadline, now].every(Number.isSafeInteger)
      || watch.receiptId < 1 || watch.run < 1 || watch.deadline < 1
      || !/^[a-f0-9]{40}$/.test(watch.revision ?? "") || watch.attempt !== 1) return null;
  const matched = acknowledgment?.role === "orchestrator"
    && acknowledgment.receiptId === watch.receiptId && acknowledgment.run === watch.run
    && acknowledgment.revision === watch.revision && acknowledgment.attempt === watch.attempt
    && ["preflight_recorded", "blocked_preflight_recorded"].includes(acknowledgment.disposition)
    && Number.isSafeInteger(acknowledgment.savedAt) && acknowledgment.savedAt > 0
    && acknowledgment.savedAt <= now && acknowledgment.savedAt <= watch.deadline;
  if (matched) return { status: "ACKNOWLEDGED", disposition: acknowledgment.disposition };
  if (now < watch.deadline) return { status: "WAITING", deadline: watch.deadline };
  return { status: "BLOCKED", key: "threader-preflight-ack-missed:v1:" + watch.receiptId,
    reason: "thread_preflight_acknowledgment_missing", receiptId: watch.receiptId,
    run: watch.run, revision: watch.revision, attempt: watch.attempt,
    last_verified: "preflight_completion_recorded", waiting_on: "orchestrator" };
}
