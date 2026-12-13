"""Exercise the reply-pose controller from the real Workstation script."""
from pathlib import Path
import shutil
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
SCRIPT = r"""
const fs=require("node:fs"),assert=require("node:assert/strict"),vm=require("node:vm");
const source=fs.readFileSync(process.argv[2],"utf8");
const begin=source.indexOf("let threadReplyPoseData=");
const end=source.indexOf("function createThreadPromptTracker(",begin);
assert.ok(begin>=0&&end>begin);
let reduced=false, active, markers=[], timer=0, bitmap=0;
const timers=new Map(), sprite={isConnected:true,
 append(c){this.child=c;},setAttribute(){active=true;},removeAttribute(){active=false;}
};
const character={hasAttribute:()=>true,querySelector:()=>sprite};
const env={Blob,atob,matchMedia:()=>({matches:reduced}),
 createImageBitmap:async()=>({width:160,height:160,idx:bitmap++}),
 setTimeout(f,ms){timers.set(++timer,{f,ms});return timer},clearTimeout(k){timers.delete(k)},
 document:{createElement(){return {dataset:{},setAttribute(){},remove(){delete sprite.child;},
 getContext(){return {clearRect(){},drawImage(frame){markers.push(frame.idx);}}}}}}};
vm.createContext(env);
vm.runInContext(source.slice(begin,end),env);
const flush=()=>new Promise(setImmediate);
const run=ms=>{for(const [id,t] of timers){if(t.ms===ms){timers.delete(id);t.f();return}}throw Error("timer missing")};
(async()=>{
 env.updateThreadReplyPose(character,"reply");await flush();
 assert.equal(sprite.child,undefined,"no private art is a quiet fallback");
 env.installThreadReplyPoseFrames(["YWJj","ZGVm"]);
 env.updateThreadReplyPose(character,"waiting");await flush();
 assert.equal(sprite.child,undefined,"waiting is motionless");
 env.updateThreadReplyPose(character,"reply");await flush();
 assert.equal(sprite.child.dataset.pose,"neutral");assert.equal(active,true);
 run(110);assert.equal(sprite.child.dataset.pose,"nod");
 run(455);assert.equal(sprite.child.dataset.pose,"neutral");
 run(635);assert.equal(sprite.child,undefined);assert.equal(active,false);
 assert.deepEqual(markers,[0,1,0]);
 env.updateThreadReplyPose(character,"reply");await flush();
 env.updateThreadReplyPose(character,"waiting");
 assert.equal(sprite.child,undefined);assert.equal(timers.size,0);
 reduced=true;
 env.updateThreadReplyPose(character,"reply");await flush();
 assert.equal(sprite.child,undefined);assert.equal(timers.size,0);
 console.log("PASS: no art, no waiting motion, real pose sequence, cancellation, reduced motion");
})().catch(e=>{console.error(e);process.exitCode=1});
"""


class ThreadReplyPoseTests(unittest.TestCase):
    @unittest.skipUnless(NODE, "Node required to execute the Workstation pose controller")
    def test_only_one_reply_pose_sequence_and_cleanup(self):
        result = subprocess.run([NODE, "-", str(ROOT / "stage5" / "app.js")], input=SCRIPT,
                                encoding="utf-8", capture_output=True, timeout=10, check=False)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("PASS: no art", result.stdout)
