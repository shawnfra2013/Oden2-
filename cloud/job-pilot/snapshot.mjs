// A separately authorized publisher supplies the verified receipt, never a ZIP or GitHub token.
import { validId } from "./job.mjs";
const sha = /^[a-f0-9]{40}$/;
const digest = /^sha256:[a-f0-9]{64}$/;
const gitRun = /^https:\/\/github\.com\/shawnfra2013\/Oden2-\/actions\/runs\/[1-9][0-9]{0,15}$/;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const maxAge = 36 * 60 * 60 * 1000;

export function normalizeReceipt(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const {
    status, reason, run_url, snapshot_run_url, artifact_id, artifact_digest,
    producer_revision, expected_main_revision, observed_at_utc,
  } = value;
  if (Object.keys(value).length !== 9 || status !== "PASS" || reason !== "exact_source_check_passed"
      || typeof run_url !== "string" || !gitRun.test(run_url)
      || typeof snapshot_run_url !== "string" || !gitRun.test(snapshot_run_url)
      || !Number.isSafeInteger(artifact_id) || artifact_id <= 0
      || typeof artifact_digest !== "string" || !digest.test(artifact_digest)
      || typeof producer_revision !== "string" || !sha.test(producer_revision)
      || typeof expected_main_revision !== "string" || !sha.test(expected_main_revision)
      || typeof observed_at_utc !== "string" || !utc.test(observed_at_utc)
      || !Number.isFinite(Date.parse(observed_at_utc))
      || new Date(observed_at_utc).toISOString() !== observed_at_utc.replace("Z", ".000Z")) return null;
  return { status, reason, run_url, snapshot_run_url, artifact_id, artifact_digest,
    producer_revision, expected_main_revision, observed_at_utc };
}

function isCurrent(receipt, now) {
  const age = now - Date.parse(receipt.observed_at_utc);
  return age >= 0 && age <= maxAge;
}

export function initSnapshots(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS snapshot_receipts (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
}

export function snapshotAction(storage, action, id, value = null, now = Date.now()) {
  if (!validId(id) || !["read", "publish"].includes(action)) throw new Error("invalid_action");
  const { sql } = storage;
  function read() {
    const [row] = sql.exec("SELECT payload FROM snapshot_receipts WHERE id = ?", id).toArray();
    if (!row) return null;
    const receipt = normalizeReceipt(JSON.parse(row.payload));
    if (!receipt) throw new Error("invalid_stored_receipt");
    return receipt;
  }
  function view(receipt) {
    if (receipt === null) return null;
    return isCurrent(receipt, now)
      ? { job_id: id, status: "PASS", receipt }
      : { job_id: id, status: "UNVERIFIED", reason: "stored_snapshot_stale", last_verified_receipt: receipt };
  }
  if (action === "read") return view(read());
  const receipt = normalizeReceipt(value);
  if (!receipt) return { status: "BLOCKED", reason: "invalid_snapshot_receipt" };
  if (!isCurrent(receipt, now)) return { status: "UNVERIFIED", reason: "snapshot_not_current" };
  return storage.transactionSync(() => {
    const previous = read();
    if (previous) {
      return JSON.stringify(previous) === JSON.stringify(receipt)
        ? view(previous) : { status: "BLOCKED", reason: "snapshot_receipt_conflict", job_id: id };
    }
    sql.exec("INSERT INTO snapshot_receipts (id,payload) VALUES (?,?)", id, JSON.stringify(receipt));
    return view(receipt);
  });
}
