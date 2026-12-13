"""Execute the generated paired-mascot receipt handler, not just string checks."""
import shutil
import subprocess
import unittest

from scripts.thread_workstation_frame import PAIRED_JS


CHECK = r"""
const assert = require("node:assert/strict");
let reduced = false;
global.matchMedia = () => ({matches: reduced});
const node = () => null;
const motions = [];
const pair = {
  hasAttribute: n => n === "data-linked-sprite",
  querySelector: () => ({animate: (frames, options) => motions.push({frames, options})}),
};
"""
SCENARIOS = r"""
function snapshot(job_id, state, results) {
  return {job_id, state, receipts: results.map(state => ({state}))};
}
const pass = ["passed","passed","passed"];
const run = (id, state, results) => observePairedReadiness(snapshot(id, state, results), pair);
run("old", "complete", pass);
assert.equal(motions.length, 0, "old result must not replay on load");
run("new", "step_claimed", ["passed"]);
run("new", "failed", ["passed","failed"]);
run("new", "complete", ["passed","passed"]);
assert.equal(motions.length, 0, "active, failed and incomplete snapshots are not completion");
run("new", "complete", pass);
assert.equal(motions.length, 1, "verified completion animates exactly once");
assert.equal(motions[0].options.iterations, 1);
run("new", "complete", pass);
observePairedReadiness(null, pair);
run("new", "complete", pass);
assert.equal(motions.length, 1, "refresh or repeated receipt cannot animate again");
reduced = true;
run("another", "complete", pass);
assert.equal(motions.length, 1, "reduced motion suppresses animation");
reduced = false;
run("another", "complete", pass);
assert.equal(motions.length, 1, "changing preference cannot replay history");
console.log("PASS: stale, active, failed, incomplete, completed, duplicate and reduced motion");
"""


class ThreadMotionBehaviorTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "Node is required for motion behavior")
    def test_completion_requires_a_new_successful_receipt(self):
        result = subprocess.run(
            [shutil.which("node"), "-"],
            input=CHECK + PAIRED_JS + SCENARIOS,
            capture_output=True, text=True, timeout=10, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("PASS: stale", result.stdout)
