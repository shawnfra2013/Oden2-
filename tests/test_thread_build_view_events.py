"""Run the production GitHub Build view script through receipt transitions."""
from pathlib import Path
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
WRAPPER = r"""
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const app=fs.readFileSync(process.argv[2],"utf8");
const marker='(() => {\n const watch = document.getElementById("threadBuildWatch");';
const at=app.indexOf(marker);
assert.ok(at>=0 && app.indexOf(marker,at+1)<0,"unique production build watcher required");
const nodes=Object.fromEntries(
 ["threadBuildWatch","threadBuildForm","threadBuildId","threadBuildStop","threadBuildState","threadBuildLog"]
 .map(id=>[id,{dataset:{},events:{},addEventListener(k,f){this.events[k]=f},
 removeAttribute(){delete this.dataset.buildState}}]));
const run="49176442158", queue=new Map();
let timer=0, replies=[];
nodes.threadBuildId.value=run;
vm.runInNewContext(app.slice(at),{document:{getElementById:n=>nodes[n]},AbortController,
 setTimeout(f){queue.set(++timer,f);return timer},clearTimeout:k=>queue.delete(k),
 fetch:async()=>{const next=replies.shift();return {ok:next!==503,status:next===503?503:200,
   json:async()=>({run_id:run,revision:"a".repeat(40),status:next[0],conclusion:next[1],attempt:1})}}
});
const flush=()=>new Promise(setImmediate);
const phase=()=>nodes.threadBuildWatch.dataset.buildState;
const submit=async()=>{nodes.threadBuildForm.events.submit({preventDefault(){}});await flush()};
const tick=async()=>{const step=[...queue].at(-1);assert.ok(step);queue.delete(step[0]);step[1]();await flush()};
(async()=>{
 replies=[["queued",null],["in_progress",null],["completed","success"]];
 await submit();assert.equal(phase(),"waiting");await tick();assert.equal(phase(),"in_progress");
 await tick();assert.equal(phase(),"success");assert.equal(queue.size,0);
 replies=[["completed","success"]];await submit();assert.equal(phase(),undefined);
 replies=[["in_progress",null],["completed","failure"]];await submit();await tick();assert.equal(phase(),"failure");
 replies=[["in_progress",null],503];await submit();await tick();assert.equal(phase(),undefined);
 replies=[["in_progress",null]];await submit();nodes.threadBuildStop.events.click();
 assert.equal(phase(),undefined);assert.equal(queue.size,0);
 console.log("PASS: queued, running, success, historical silence, failure, unavailable, stop");
})().catch(error=>{console.error(error);process.exitCode=1});
"""


class ThreadBuildViewEventTests(unittest.TestCase):
    @unittest.skipUnless(NODE, "Node is required to run the Workstation view")
    def test_verified_phases_and_stop_only(self):
        result = subprocess.run(
            [NODE, "-", str(ROOT / "stage5" / "app.js")],
            input=WRAPPER, text=True, capture_output=True, timeout=10, check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("PASS: queued", result.stdout)
