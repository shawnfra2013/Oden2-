import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { approveOwnerPlan, configuredOwnerPlan, validateOwnerPlan } from "./owner-staging-plan.mjs";
import { createHash } from "node:crypto";

const repository="shawnfra2013/Thread-Private-Bridge", owner="78291932", repo="1464749309";
const branch="refs/heads/main", workflow=".github/workflows/threader-staging-orchestration.yml";
const body={ base:"a".repeat(40), workflow:"b".repeat(40), job:"c".repeat(32), run:"14",
  version:"12345678-1234-1234-1234-123456789abc" };
const now=Date.parse("2026-12-15T06:00:00Z")/1000;
const { publicKey, privateKey }=generateKeyPairSync("rsa",{modulusLength:2048});
const keys=[{...publicKey.export({format:"jwk"}),use:"sig",alg:"RS256",kid:"test-key"}];
const claims={iss:"https://token.actions.githubusercontent.com",
  sub:"repo:"+repository+":environment:thread-staging",
  aud:"threader:staging:runtime-proof:"+body.job+":"+body.run+":"+body.base+":"+body.version,
  repository, repository_id:repo, repository_owner_id:owner,repository_visibility:"private",actor_id:owner,
  ref:branch,ref_type:"branch",event_name:"workflow_dispatch",run_attempt:"1",run_id:body.run,
  sha:body.workflow,workflow_sha:body.workflow,workflow_ref:repository+"/"+workflow+"@"+branch,
  runner_environment:"github-hosted",environment:"thread-staging",iat:now-5,nbf:now-5,exp:now+60,jti:"test-runtime-proof-jti-0123"};
const enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
function token(over={}) {
  const raw=enc({alg:"RS256",kid:"test-key",typ:"JWT"})+"."+enc({...claims,...over});
  return raw+"."+sign("RSA-SHA256",Buffer.from(raw),privateKey).toString("base64url");
}
function fixture() {
  const kv=new Map(), storage={async get(k){return kv.get(k)},async put(k,v){kv.set(k,v)}};
  const deps={now,fetchKeys:async(url,opt)=>{
    assert.equal(url,"https://token.actions.githubusercontent.com/.well-known/jwks");
    assert.equal(opt.redirect,"manual");
    return Response.json({keys});
  }};
  const env={THREAD_STAGING_RUNTIME_OIDC:"1", THREAD_STAGING_VERSION:{id:body.version}};
  let calls=0;
  env.THREAD_JOBS={getByName(key){calls++;assert.equal(key,"staging-runtime-proof:14");return {
    verifyStagingRuntime:(p,jwt)=>verifyStagingRuntime(storage,env,p,jwt,deps),
  }}};
  return {env,run:(p,jwt)=>verifyStagingRuntime(storage,env,p,jwt,deps),calls:()=>calls};
}

const p={...body,candidate:"d".repeat(40),checkDigest:"e".repeat(64),expiresAt:now+600,pr:269};
const digest=p=>createHash("sha256").update(JSON.stringify([p.job,p.base,p.candidate,p.checkDigest,p.expiresAt,p.pr,p.run,p.version,p.workflow])).digest("hex");
const signPlan=(p,over={})=>token({aud:"threader:staging:owner-plan:"+[p.job,p.run,p.base,p.version,digest(p)].join(":"),...over});
const env={THREAD_STAGING_RUNTIME_OIDC:"1",THREAD_BUILDER_WATCHDOG:"1",THREAD_BUILDER_STAGING:"1",
  THREAD_STAGING_VERSION:{id:body.version},THREAD_NOTICE_GITHUB_TOKEN:"fixture-token-01234567890123456789",THREAD_BUILDER_PLAN:"old"};
function testPlanFixture(hasAck=true,fail=false){
  const kv=new Map(), storage={async get(k){return kv.get(k)},async put(k,v){kv.set(k,v)}};
  let writes=0;
  const opts={now,hasAck:async()=>hasAck,fetchKeys:async()=>Response.json({keys}),
    fetcher:async(url,opt)=>{assert.match(url,/\/issues\/2\/comments$/);writes++;if(fail)throw Error("uncertain");const {body}=JSON.parse(opt.body);return Response.json({body,id:16,user:{id:1}},{status:201});}};
  return {storage,writes:()=>writes,admit:(p,t=signPlan(p))=>approveOwnerPlan(storage,env,p,t,opts)};
}
test("signed owner plan plus exact preflight acknowledgment saves and reports one plan",async()=>{
  const f=testPlanFixture();assert.deepEqual(await f.admit(p),{status:"PLAN_ACCEPTED",job:p.job,run:p.run,digest:digest(p)});
  const ready=await configuredOwnerPlan(f.storage,env,p.run,p.workflow);
  assert.equal(JSON.parse(ready.THREAD_BUILDER_PLAN).confirmerCandidateHead,p.candidate);
  assert.equal((await configuredOwnerPlan(f.storage,env,"17",p.workflow)).THREAD_BUILDER_PLAN,"");
  assert.equal(await f.admit(p),null); assert.equal(f.writes(),1);
});
test("expired, mismatched, unsigned or unacknowledged plan cannot create a job grant",async()=>{
  assert.equal(validateOwnerPlan({...p,expiresAt:now},now,body.version),null);
  assert.equal(validateOwnerPlan(p,now,"wrong-version"),null);
  const f=testPlanFixture();assert.equal(await f.admit(p,signPlan(p,{actor_id:"17"})),null);
  assert.equal(await f.admit({...p,candidate:"f".repeat(40)},signPlan(p)),null);
  const blocked=testPlanFixture(false);assert.equal(await blocked.admit(p),null);assert.equal(blocked.writes(),0);
});
test("an uncertain mailbox write leaves the stored plan unusable and cannot be retried",async()=>{
  const f=testPlanFixture(true,true);assert.equal(await f.admit(p),null);
  assert.equal((await configuredOwnerPlan(f.storage,env,p.run,p.workflow)).THREAD_BUILDER_PLAN,"");
  assert.equal(await f.admit(p),null);assert.equal(f.writes(),1);
});
