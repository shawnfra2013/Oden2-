import assert from "node:assert/strict";
import test from "node:test";
import worker from "./index.mjs";

const key = "fixture-" + "x".repeat(40);
const makeRequest = (path, options = {}) => new Request("https://thread.example" + path, {
  method: "POST", headers: { Authorization: "Bearer " + key }, ...options,
});

function fixture(reply = { response: "5" }) {
  const calls = [];
  const env = {
    THREAD_FREE_PILOT: "1", THREAD_PROBE_SECRET: key,
    AI: { async run(...args) { calls.push(args); return reply; } },
  };
  return { calls, env };
}

test("the probe is dark without explicit opt-in and a valid credential", async () => {
  const { calls, env } = fixture();
  for (const settings of [{ ...env, THREAD_FREE_PILOT: "0" }, { ...env, THREAD_PROBE_SECRET: "" }]) {
    assert.equal((await worker.fetch(makeRequest("/probe"), settings)).status, 404);
  }
  const unknown = await worker.fetch(makeRequest("/probe", { headers: {} }), env);
  assert.equal(unknown.status, 401);
  const invalid = await worker.fetch(makeRequest("/probe", {
    headers: { Authorization: "Bearer " + key.slice(1) },
  }), env);
  assert.equal(invalid.status, 401);
  assert.deepEqual(calls, []);
});

test("only POST /probe with no body or query can trigger the binding", async () => {
  const { calls, env } = fixture();
  assert.equal((await worker.fetch(makeRequest("/"), env)).status, 404);
  assert.equal((await worker.fetch(makeRequest("/probe?x=1"), env)).status, 404);
  assert.equal((await worker.fetch(makeRequest("/probe", { method: "GET" }), env)).status, 405);
  assert.equal((await worker.fetch(makeRequest("/probe", { body: "private input" }), env)).status, 400);
  assert.deepEqual(calls, []);
});

test("one binding call with fixed synthetic data and a small output cap", async () => {
  const { calls, env } = fixture({ response: " 5\n", unused: "private" });
  const res = await worker.fetch(makeRequest("/probe"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), null);
  const { receipt_id, ...result } = await res.json();
  assert.match(receipt_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(result, {
    status: "PASS", provider: "workers_ai_binding", model: "@cf/ibm-granite/granite-4.0-h-micro",
  });
  assert.deepEqual(calls, [[
    "@cf/ibm-granite/granite-4.0-h-micro",
    { messages: [{ role: "user", content: "What is 2 + 3? Reply with just the number." }],
      max_tokens: 32, temperature: 0.1, stream: false },
  ]]);
});

test("a wrong reply or rejected binding is visible, sanitized, and not retried", async () => {
  const { calls, env } = fixture({ response: "private provider output" });
  const wrong = await worker.fetch(makeRequest("/probe"), env);
  assert.equal(wrong.status, 502);
  assert.equal((await wrong.json()).reason, "unexpected_reply");
  assert.equal(calls.length, 1);
  env.AI.run = async () => { calls.push([]); throw new Error("private exception"); };
  const failed = await worker.fetch(makeRequest("/probe"), env);
  assert.equal(failed.status, 503);
  const { receipt_id, ...failure } = await failed.json();
  assert.match(receipt_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(failure, { status: "FAIL", reason: "provider_unavailable" });
  assert.equal(calls.length, 2);
  delete env.AI;
  assert.equal((await worker.fetch(makeRequest("/probe"), env)).status, 503);
  assert.equal(calls.length, 2);
});

test("live chat completion shape requires a complete answer", async () => {
  const choices = [{ finish_reason: "stop", message: { role: "assistant", content: "5" } }];
  const { calls, env } = fixture({ choices });
  assert.equal((await worker.fetch(makeRequest("/probe"), env)).status, 200);
  choices[0].finish_reason = "length";
  assert.equal((await worker.fetch(makeRequest("/probe"), env)).status, 502);
  assert.equal(calls.length, 2);
});

test("authorized failure logs a sanitized receipt; denied traffic does not", async (t) => {
  const { env } = fixture();
  const log = t.mock.method(console, "log", () => {});
  await worker.fetch(makeRequest("/probe", { headers: {} }), env);
  assert.equal(log.mock.callCount(), 0);
  env.AI.run = async () => { throw new Error("private-error"); };
  const response = await worker.fetch(makeRequest("/probe"), env);
  assert.equal(response.status, 503);
  const receipt = await response.json();
  assert.match(receipt.receipt_id, /^[0-9a-f-]{36}$/);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]), {
    event: "thread_worker_probe", status: "FAIL", reason: "provider_unavailable",
    receipt_id: receipt.receipt_id,
  });
});

test("private about reports machine facts without running a model", async () => {
  const { env, calls } = fixture();
  const req = () => makeRequest("/about", { method: "GET" });
  const unauthorized = await worker.fetch(makeRequest("/about", { method: "GET", headers: {} }), env);
  assert.equal(unauthorized.status, 401);
  const enabled = await worker.fetch(req(), env);
  assert.equal(enabled.status, 200);
  const profile = await enabled.json();
  assert.equal(profile.project, "Thread");
  assert.equal(profile.runtime, "cloudflare_worker_pilot");
  assert.equal(profile.source_of_truth, "shawnfra2013/Oden2-");
  assert.equal(profile.capabilities.fixed_model_probe, "configured_not_verified");
  assert.equal(profile.capabilities.self_modify, false);
  assert.equal(profile.capabilities.task_execution, false);
  assert.ok(!JSON.stringify(profile).includes(key));
  assert.equal((await (await worker.fetch(req(), { ...env, THREAD_FREE_PILOT: "0" })).json())
    .capabilities.fixed_model_probe, "disabled");
  assert.equal((await (await worker.fetch(req(), { ...env, AI: {} })).json())
    .capabilities.fixed_model_probe, "binding_missing");
  assert.deepEqual(calls, []);
});

test("an empty POST stream forwarded by Cloudflare is not a request payload", async () => {
  const { calls, env } = fixture();
  const empty = makeRequest("/probe", { body: "" });
  assert.notEqual(empty.body, null);
  assert.equal((await worker.fetch(empty, env)).status, 200);
  assert.equal((await worker.fetch(makeRequest("/probe", { body: " " }), env)).status, 400);
  assert.equal(calls.length, 1);
});
