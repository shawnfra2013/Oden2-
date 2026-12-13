// Fixed synthetic readiness job. No model, network, external writes or user content.
export const validId = (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
const steps = ["check_contract", "verify_checkpoint"];
const contract = Object.freeze({ schema: 1, kind: "readiness", inference: false, external_writes: false });

export function init(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS job (id TEXT PRIMARY KEY, payload TEXT NOT NULL)");
}

export function jobAction(storage, action, id, clock = () => new Date().toISOString()) {
  if (!validId(id) || !["start", "status", "advance:0", "advance:1"].includes(action)) throw new Error("invalid_action");
  const { sql } = storage;
  function read() {
    const rows = sql.exec("SELECT payload FROM job WHERE id = ?", id).toArray();
    if (!rows.length) return null;
    const row = JSON.parse(rows[0].payload);
    if (row.schema !== 1 || row.job_id !== id || !Array.isArray(row.receipts)
        || row.receipts.length > steps.length
        || row.receipts.some((entry, index) => entry?.id !== id + ":" + index || entry?.step !== steps[index])
        || row.state !== (row.receipts.length === steps.length ? "done" : "waiting")) {
      throw new Error("inconsistent_journal");
    }
    return row;
  }
  if (action === "status") return read();
  return storage.transactionSync(() => {
    let row = read();
    if (action === "start") {
      if (row) return row;
      row = { schema: 1, job_id: id, state: "waiting", receipts: [], created_at: clock() };
      sql.exec("INSERT INTO job (id, payload) VALUES (?, ?)", id, JSON.stringify(row));
      return row;
    }
    if (!row || row.state === "done") return row;
    const index = row.receipts.length;
    const requested = Number(action.slice(-1));
    if (requested < index) return row;
    if (requested > index) return { ...row, blocked_reason: "checkpoint_required" };
    const prior = row.receipts[0];
    if (index === 1 && (prior?.evidence?.schema !== 1 || prior.evidence.kind !== "readiness"
        || prior.evidence.inference !== false || prior.evidence.external_writes !== false)) {
      throw new Error("inconsistent_checkpoint");
    }
    const evidence = index === 0 ? contract : { verified_checkpoint: prior.id };
    const entry = { id: id + ":" + index, step: steps[index], at: clock(), evidence };
    row = { ...row, state: index === 1 ? "done" : "waiting", receipts: [...row.receipts, entry] };
    sql.exec("UPDATE job SET payload = ? WHERE id = ?", JSON.stringify(row), id);
    return row;
  });
}
