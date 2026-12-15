import test from "node:test";
import assert from "node:assert/strict";
import { inspectPreflightAcknowledgmentWatch as inspect } from "./coding-watchdog.mjs";

const watch = { receiptId: 17, run: 201, revision: "a".repeat(40), attempt: 1, deadline: 500 };
const ack = { ...watch, role: "orchestrator", disposition: "preflight_recorded", savedAt: 300 };
test("arms only the exact recorded completion's wait and reports a missing ack at deadline", () => {
  assert.deepEqual(inspect(watch, null, 499), { status: "WAITING", deadline: 500 });
  const stalled = inspect(watch, null, 500);
  assert.equal(stalled.reason, "thread_preflight_acknowledgment_missing");
  assert.equal(stalled.last_verified, "preflight_completion_recorded");
  assert.equal(stalled.key, inspect(watch, null, 501).key);
});
test("accepts only the matching Orchestrator ack by the deadline", () => {
  assert.equal(inspect(watch, ack, 501).status, "ACKNOWLEDGED");
  for (const changed of [{ role: "observer" }, { run: 202 }, { receiptId: 19 }, { attempt: 2 }, { savedAt: 501 }])
    assert.equal(inspect(watch, { ...ack, ...changed }, 501).status, "BLOCKED");
  assert.equal(inspect(watch, { ...ack, disposition: "blocked_preflight_recorded" }, 501).disposition, "blocked_preflight_recorded");
});
