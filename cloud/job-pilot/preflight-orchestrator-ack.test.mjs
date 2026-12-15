import test from "node:test";
import assert from "node:assert/strict";
import { acknowledgePreflightReceipt } from "./preflight-orchestrator-ack.mjs";

function fixture(outcome = "success") {
  const job = "c".repeat(32), revision = "d".repeat(40), repo = 1464749309;
  const id = 17, pr = 18, run = 181, workflow = 424;
  const expected = { job, pr, revision, workflow, run, attempt: 1, status: "waiting_for_preflight" };
  const row = { id, repositoryId: repo, mailbox: 2, sender: "github-actions[bot]",
    senderVerified: true, edited: false, body: ["threader-tracked-ci", "v1", job, pr, revision, workflow, run, 1, outcome].join(":") };
  const proof = { id: run, workflowId: workflow, repositoryId: repo, headRepositoryId: repo,
    actorId: 78291932, pr, event: "pull_request", path: ".github/workflows/threader-staging-preflight.yml",
    attempt: 1, head: revision, status: "completed", outcome };
  const journal = new Map(), outbox = new Map();
  return { id, row, expected, proof, journal, outbox, adapter: {
    async readPrivateMailboxComment(x) { assert.equal(x, id); return row; },
    async readExpectedPreflight(x) { assert.equal(x, pr); return expected; },
    async readTrustedRun(x) { assert.equal(x, run); return proof; },
    async saveExpectedPreflightAndAckOnce(identity, record) {
      journal.set(record.key, record);
      return true;
    },
    async queuePrivateNoticeOnce(key, record) {
      assert.equal(journal.has(key), true);
      outbox.set(key, record);
      return true;
    },
  }};
}
test("Orchestrator stores and sends one acknowledgement for the exact completion", async () => {
  const f = fixture();
  for (let i = 0; i < 2; i++) assert.equal((await acknowledgePreflightReceipt(f.id, f.adapter)).status, "RECORDED");
  assert.equal(f.journal.size, 1); assert.equal(f.outbox.size, 1);
  const [r] = f.journal.values();
  assert.equal(r.role, "orchestrator"); assert.equal(r.receiptId, f.id);
  assert.equal(r.disposition, "preflight_recorded");
});
test("an old, altered or untrusted receipt cannot move the checklist", async () => {
  for (const mutate of [f => f.row.edited = true, f => f.row.senderVerified = false,
    f => f.expected.revision = "e".repeat(40), f => f.proof.attempt = 2, f => f.row.mailbox = 3]) {
    const f = fixture(); mutate(f);
    assert.equal((await acknowledgePreflightReceipt(f.id, f.adapter)).status, "REJECTED");
    assert.equal(f.journal.size, 0); assert.equal(f.outbox.size, 0);
  }
});
test("a verified failure gets acknowledged as blocked, not ready", async () => {
  const f = fixture("failure");
  assert.equal((await acknowledgePreflightReceipt(f.id, f.adapter)).checkpoint, "blocked_preflight_recorded");
});
test("no durable checkpoint means no acknowledgment write", async () => {
  const f = fixture();
  f.adapter.saveExpectedPreflightAndAckOnce = async () => false;
  assert.equal((await acknowledgePreflightReceipt(f.id, f.adapter)).reason, "checkpoint_not_confirmed");
  assert.equal(f.outbox.size, 0);
});
