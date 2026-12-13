"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");

test("phone diagnostics link to the private workflow and omit retired relay controls", () => {
  const html = readFileSync(join(__dirname, "../index.html"), "utf8");
  assert.match(html, /href="https:\/\/github\.com\/shawnfra2013\/Thread-Private-Bridge\/actions\/workflows\/odin-private-mailbox\.yml"/);
  assert.match(html, /href="https:\/\/github\.com\/shawnfra2013\/Thread-Private-Bridge\/tree\/odin-bridge-outbox\/bridge\/responses"/);
  assert.match(html, /href="https:\/\/github\.com\/shawnfra2013\/Thread"[ >]/);
  assert.doesNotMatch(html, /github\.com\/shawnfra2013\/(?:Oden2-|Odin-private-bridge)/i);
  assert.match(html, /data-odin-action="ping" disabled>Ping Odin 2<\/button>/);
  assert.doesNotMatch(html, /data-legacy-relay|data-relay-quick|restartAllButton/);
});
