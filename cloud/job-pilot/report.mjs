// One authenticated Start generates a deterministic report from one pinned receipt.
import { validId } from "./job.mjs";
import { isCurrent, normalizeReceipt } from "./snapshot.mjs";

const slot = "project-report";
const maxWait = 5 * 60 * 1000;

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
      const next = { ...row, phase: "unverified", reason: now >= row.deadline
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
      JSON.stringify({ ...row, phase: "done", result }), slot);
  });
}
