import assert from "node:assert/strict";
import test from "node:test";
import { releaseWaiter } from "./release-wait.mjs";

test("one release wakes only its waiting run, without polling", async () => {
  const waiter = releaseWaiter({ timeoutMs: 100 });
  let reads = 0;
  const other = waiter.wait("21", () => (++reads, false));
  const exact = waiter.wait("22", () => (++reads, false));
  assert.equal(await waiter.wait("22", () => true), false);
  waiter.notify("22");
  waiter.notify("22");
  assert.equal(await exact, true);
  assert.equal(await other, false);
  assert.equal(reads, 2);
});

test("a release saved before subscription is seen immediately", async () => {
  const waiter = releaseWaiter();
  assert.equal(await waiter.wait("22", () => true), true);
});

test("missing or unreadable authorization never produces a wake", async () => {
  const waiter = releaseWaiter({ timeoutMs: 5 });
  assert.equal(await waiter.wait("22", () => false), false);
  await assert.rejects(waiter.wait("22", () => { throw Error("offline"); }), /offline/);
  assert.equal(await waiter.wait("22", () => true), true);
});
