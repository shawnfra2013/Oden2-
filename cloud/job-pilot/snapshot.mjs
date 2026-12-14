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
  if (Object.keys(value).length !== 9
      || !((status === "PASS" && reason === "exact_source_check_passed")
        || (status === "FAIL" && reason === "exact_source_check_failed")
        || (status === "PENDING" && reason === "exact_run_not_complete"))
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

export function isCurrent(receipt, now) {
  const age = now - Date.parse(receipt.observed_at_utc);
  return age >= 0 && age <= maxAge;
}

export function initSnapshots(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS snapshot_receipts (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
  sql.exec(`CREATE INDEX IF NOT EXISTS snapshot_terminal_identity ON snapshot_receipts (
    json_extract(payload, '$.run_url'), json_extract(payload, '$.expected_main_revision')
  ) WHERE json_extract(payload, '$.status') IN ('PASS', 'FAIL')`);
  sql.exec("CREATE TABLE IF NOT EXISTS snapshot_cursor (name TEXT PRIMARY KEY, id TEXT NOT NULL)");
}

export function snapshotAction(storage, action, id, value = null, now = Date.now()) {
  if (!(action === "latest" && id === "latest")
      && !(validId(id) && ["read", "publish"].includes(action))) throw new Error("invalid_action");
  const { sql } = storage;
  function read(receiptId = id) {
    const [row] = sql.exec("SELECT payload FROM snapshot_receipts WHERE id = ?", receiptId).toArray();
    if (!row) return null;
    const receipt = normalizeReceipt(JSON.parse(row.payload));
    if (!receipt) throw new Error("invalid_stored_receipt");
    return receipt;
  }
  function view(receipt) {
    if (receipt === null) return null;
    return isCurrent(receipt, now)
      ? { job_id: id, status: receipt.status, receipt }
      : { job_id: id, status: "UNVERIFIED", reason: "stored_snapshot_stale", last_verified_receipt: receipt };
  }
  function pointer(name) {
    return sql.exec("SELECT id FROM snapshot_cursor WHERE name = ?", name).toArray()[0]?.id ?? null;
  }
  function point(name) {
    sql.exec("INSERT INTO snapshot_cursor (name,id) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET id=excluded.id",
      name, id);
  }
  function at(name) {
    const key = pointer(name);
    if (key === null) return null;
    const record = read(key);
    if (record === null) throw new Error("broken_snapshot_pointer");
    return record;
  }
  if (action === "latest") {
    return storage.transactionSync(() => {
      const latest = at("latest");
      if (!latest) return null;
      const good = at("last_good");
      return {
        status: isCurrent(latest, now) ? latest.status : "UNVERIFIED",
        reason: isCurrent(latest, now) ? latest.reason : "stored_snapshot_stale",
        latest_observation: latest, last_good_receipt: good,
      };
    });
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
    // Arrival time is not a workflow transition. The receipt protocol has
    // no attempt number; a pending report cannot reopen a known terminal run.
    if (receipt.status === "PENDING" && sql.exec(`SELECT id FROM snapshot_receipts
      WHERE json_extract(payload, '$.run_url') = ?
        AND json_extract(payload, '$.expected_main_revision') = ?
        AND json_extract(payload, '$.status') IN ('PASS', 'FAIL')
      LIMIT 1`, receipt.run_url, receipt.expected_main_revision).toArray().length) {
      return { status: "BLOCKED", reason: "snapshot_run_already_terminal", job_id: id };
    }
    const latest = at("latest");
    if (latest?.observed_at_utc === receipt.observed_at_utc) {
      return { status: "BLOCKED", reason: "snapshot_observation_time_conflict", job_id: id };
    }
    const good = at("last_good");
    sql.exec("INSERT INTO snapshot_receipts (id,payload) VALUES (?,?)", id, JSON.stringify(receipt));
    if (!latest || receipt.observed_at_utc > latest.observed_at_utc) point("latest");
    if (receipt.status === "PASS" && (!good || receipt.observed_at_utc > good.observed_at_utc)) {
      point("last_good");
    }
    return view(receipt);
  });
}
