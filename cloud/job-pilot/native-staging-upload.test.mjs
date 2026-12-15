import test from "node:test";
import assert from "node:assert/strict";
import { verifyNativeStagingUpload, checkpointNativeStagingUpload } from "./native-staging-upload.mjs";

const worker = "thread-supervised-job-pilot";
const build = "11111111-1111-1111-1111-111111111111";
const trigger = "22222222-2222-2222-2222-222222222222";
const version = "33333333-3333-3333-3333-333333333333";
const other = "44444444-4444-4444-4444-444444444444";
const commit = "1".repeat(40);
const workerId = "2".repeat(32);
const plan = { environment: "staging", worker, build, commit, ackDeadline: 2000 };
function fixture() {
  const source = { build_uuid: build, status: "stopped", build_outcome: "success",
    trigger: { trigger_uuid: trigger, external_script_id: workerId },
    build_trigger_metadata: { provider_type: "github", provider_account_name: "shawnfra2013",
      repo_name: "Thread", branch: "staging/job-pilot-cloudflare", build_trigger_source: "push_event",
      commit_hash: commit, root_directory: "/cloud/job-pilot",
      deploy_command: "npx --yes wrangler@4.173.1 versions upload" } };
  const log = { truncated: false, lines: [[1, "Worker Version ID: " + version], [2, "ignore unrelated logs"]] };
  const uploaded = { id: version };
  const requests = [], notices = [], receipts = [];
  return { source, log, uploaded, requests, notices, receipts,
    adapter: { accountId: "3".repeat(32), workerId, triggerId: trigger,
      async request(args) {
        requests.push(args);
        assert.equal(args.method, "GET");
        const result = args.path.endsWith("/logs") ? log : args.path.includes("/versions/") ? uploaded : source;
        return { success: true, result };
      },
      async queuePromotionNoticeOnce(key, body, recipients) {
        if (!notices.some(n => n.key === key)) notices.push({ key, body, recipients });
        return true;
      },
      async readVerifiedAcknowledgments() { return receipts; } } };
}
test("matches approved commit and stored staging upload without deploying", async () => {
  const f = fixture();
  const r = await verifyNativeStagingUpload(plan, f.adapter);
  assert.equal(r.status, "PASS"); assert.equal(r.version, version);
  assert.equal(r.reason, "exact_upload_verified_not_activated");
  assert.match(f.requests[2].path, /thread-supervised-job-pilot\/versions\//);
});
test("blocks a wrong commit, trigger, Worker or deployment command", async () => {
  for (const [field, value] of [["commit_hash", "0".repeat(40)], ["deploy_command", "npx wrangler deploy"]]) {
    const f = fixture(); f.source.build_trigger_metadata[field] = value;
    assert.equal((await verifyNativeStagingUpload(plan, f.adapter)).status, "BLOCKED");
    assert.equal(f.requests.length, 1);
  }
  const f = fixture(); f.source.trigger.external_script_id = "a".repeat(32);
  assert.equal((await verifyNativeStagingUpload(plan, f.adapter)).status, "BLOCKED");
  assert.equal((await verifyNativeStagingUpload({ ...plan, environment: "production" }, f.adapter)).status, "BLOCKED");
});
test("never guesses an upload from incomplete logs, multiple versions or a wrong stored version", async () => {
  const f = fixture(); f.log.truncated = true;
  assert.equal((await verifyNativeStagingUpload(plan, f.adapter)).reason, "build_receipt_incomplete");
  f.log.truncated = false; f.log.lines.push([3, "Worker Version ID: " + other]);
  assert.equal((await verifyNativeStagingUpload(plan, f.adapter)).reason, "upload_version_missing_or_ambiguous");
  f.log.lines.pop(); f.uploaded.id = other;
  assert.equal((await verifyNativeStagingUpload(plan, f.adapter)).reason, "worker_version_unconfirmed");
});
test("queueing isn't delivery; wrong or late receipts never unlock the gate", async () => {
  const f = fixture();
  assert.equal((await checkpointNativeStagingUpload(plan, f.adapter, 1000)).status, "WAITING");
  const [{ key }] = f.notices;
  const ack = (recipient, at = 1100) => ({ key, recipient, status: "acknowledged", verified: true, at });
  f.receipts.push(ack("orchestrator"), { ...ack("observer"), key: "other" }, ack("observer", 2050));
  assert.equal((await checkpointNativeStagingUpload(plan, f.adapter, 2100)).status, "FAIL");
  f.receipts.push(ack("observer"));
  assert.equal((await checkpointNativeStagingUpload(plan, f.adapter, 1100)).status, "PASS");
  assert.equal(f.notices.length, 1);
});
test("a recognized build failure sends a failure notice and cannot pass after acknowledgment", async () => {
  const f = fixture();
  f.source.build_outcome = "failed";
  const r = await checkpointNativeStagingUpload(plan, f.adapter, 1999);
  assert.equal(r.upload.status, "FAIL");
  assert.equal(f.notices[0].body.reason, "build_not_successful");
  assert.equal((await checkpointNativeStagingUpload(plan, f.adapter, 2000)).status, "FAIL");
  assert.equal(f.notices.length, 1);
});
