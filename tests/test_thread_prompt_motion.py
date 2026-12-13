"""Exercise the real prompt ticker code without sending a model request."""
from pathlib import Path
import shutil
import subprocess
import unittest

NODE = shutil.which("node")
ROOT = Path(__file__).resolve().parents[1]
CHECK = r"""
const fs=require("node:fs"), assert=require("node:assert/strict"), vm=require("node:vm");
const source=fs.readFileSync(process.argv[2],"utf8");
const begin=source.indexOf("function createThreadPromptTracker(");
const end=source.indexOf("const threadPromptTracker=",begin);
assert.ok(begin>=0&&end>begin,"real production tracker must be present");
let queue=new Map(), seq=0, reduced=false;
const env={matchMedia:()=>({matches:reduced}),
 setTimeout(fn){queue.set(++seq,fn);return seq;},clearTimeout(id){queue.delete(id)}};
vm.createContext(env);
vm.runInContext(source.slice(begin,end),env);
const panel={textContent:""},s={dataset:{}};
const tracker=env.createThreadPromptTracker(panel,s);
const fresh=()=>{const pair=queue.entries().next().value;queue.delete(pair[0]);pair[1]()};
const one=tracker.begin();
assert.equal(s.dataset.promptPhase,"waiting");
assert.match(panel.textContent,/1 waiting · 0 replies · 0 errors/);
assert.equal(tracker.begin(),null);
tracker.finish(100,"reply");
assert.equal(s.dataset.promptPhase,"waiting");
tracker.finish(one,"reply");
tracker.finish(one,"error");
assert.match(panel.textContent,/0 waiting · 1 replies · 0 errors/);
assert.equal(s.dataset.promptPhase,"reply");
const two=tracker.begin();
assert.equal(queue.size,0);
tracker.finish(two,"error");
assert.equal(s.dataset.promptPhase,"error");
assert.match(panel.textContent,/0 waiting · 1 replies · 1 errors/);
fresh();
assert.equal(s.dataset.promptPhase,undefined);
reduced=true;
tracker.finish(tracker.begin(),"reply");
assert.equal(s.dataset.promptPhase,undefined);
assert.match(panel.textContent,/0 waiting · 2 replies · 1 errors/);
console.log("PASS: in-flight, no duplicate, real terminal, timeout cleanup, reduced motion");
"""


class ThreadPromptMotionTests(unittest.TestCase):
    @unittest.skipUnless(NODE, "Node required to execute the Workstation tracker")
    def test_prompt_counters_and_motion_are_bound_to_the_same_request(self):
        result = subprocess.run(
            [NODE, "-", str(ROOT / "stage5" / "app.js")], input=CHECK,
            capture_output=True, encoding="utf-8", timeout=10, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("PASS: in-flight", result.stdout)
