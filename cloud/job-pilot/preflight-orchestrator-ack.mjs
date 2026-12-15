// Consume a real preflight mailbox receipt, not a notification or an observer wake.
// The trusted adapter owns provider reads, durable storage and the private outbox.
const REPO = 1464749309, OWNER = 78291932, MAILBOX = 2;
const PATH = ".github/workflows/threader-staging-preflight.yml";
const MARKER = /^threader-tracked-ci:v1:([a-f0-9]{32}):([1-9][0-9]{0,8}):([a-f0-9]{40}):([1-9][0-9]{0,15}):([1-9][0-9]{0,15}):1:(success|failure|cancelled|timed_out|skipped|startup_failure|action_required)$/;
const id = x => Number.isSafeInteger(x) && x > 0;
const result = (status, reason) => ({ status, reason });

export async function acknowledgePreflightReceipt(commentId, adapter) {
  if (!id(commentId)) return result("REJECTED", "invalid_receipt_id");
  try {
    const row = await adapter.readPrivateMailboxComment(commentId);
    if (row?.id !== commentId || row.repositoryId !== REPO || row.mailbox !== MAILBOX
        || row.sender !== "github-actions[bot]" || row.senderVerified !== true || row.edited !== false) {
      return result("REJECTED", "mailbox_receipt_not_trusted");
    }
    const m = MARKER.exec(row.body ?? "");
    if (!m) return result("IGNORED", "not_a_preflight_completion");
    const [, job, prText, revision, workflowText, runText, outcome] = m;
    const pr = Number(prText), workflow = Number(workflowText), run = Number(runText);
    if (![pr, workflow, run].every(id)) return result("REJECTED", "invalid_receipt_identity");
    const identity = { job, pr, revision, workflow, run, attempt: 1 };
    const [pending, evidence] = await Promise.all([adapter.readExpectedPreflight(pr), adapter.readTrustedRun(run)]);
    if (!pending || pending.status !== "waiting_for_preflight" ||
        Object.keys(identity).some(key => pending[key] !== identity[key])) {
      return result("REJECTED", "preflight_not_expected_or_superseded");
    }
    if (evidence?.id !== run || evidence.workflowId !== workflow || evidence.repositoryId !== REPO
        || evidence.headRepositoryId !== REPO || evidence.actorId !== OWNER || evidence.pr !== pr
        || evidence.event !== "pull_request" || evidence.path !== PATH || evidence.attempt !== 1
        || evidence.head !== revision || evidence.status !== "completed" || evidence.outcome !== outcome) {
      return result("REJECTED", "run_result_does_not_match");
    }
    const key = "threader-preflight-orchestrator-ack:v1:" + commentId;
    const ack = { ...identity, key, receiptId: commentId, outcome, role: "orchestrator",
      disposition: outcome === "success" ? "preflight_recorded" : "blocked_preflight_recorded" };
    // Persist the checkpoint and ack together. A matching duplicate is reconciled
    // by this method; a changed expected state must not accept the receipt.
    const saved = await adapter.saveExpectedPreflightAndAckOnce(identity, ack);
    if (saved !== true) return result("UNVERIFIED", "checkpoint_not_confirmed");
    const queued = await adapter.queuePrivateNoticeOnce(key, ack);
    return { ...result("RECORDED", queued === true ? "orchestrator_ack_queued" : "orchestrator_ack_not_queued"),
      checkpoint: ack.disposition, receiptId: commentId };
  } catch {
    return result("UNVERIFIED", "acknowledgment_evidence_unavailable");
  }
}
