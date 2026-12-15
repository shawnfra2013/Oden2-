import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { claimBuilder, initBuilderClaims, receiveConfirmerVerdict } from "./builder-claim.mjs";
import { handleRuntimeIdentity, verifyStagingRuntime } from "./staging-runtime-oidc.mjs";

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
const request=(p,jwt)=>new Request("https://staging.example/staging/runtime-identity",{method:"POST",
  headers:{"content-type":"application/json",authorization:"Bearer "+jwt},body:JSON.stringify(p)});
test("only the exact signed owner run gets the active staging version once",async()=>{
  const f=fixture();const r=await handleRuntimeIdentity(request(body,token()),f.env);
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{status:"OBSERVED",worker:"thread-supervised-job-pilot",version:body.version});
  assert.equal((await handleRuntimeIdentity(request(body,token({jti:"test-runtime-proof-jti-9999"})),f.env)).status,404);
});
test("invalid run, scope, environment, replay context, and wrong worker version fail closed",async()=>{
  const f=fixture();
  for(const over of [{actor_id:"17"},{aud:claims.aud+"-wrong"},{ref:"refs/heads/untrusted"},{repository_visibility:"public"},
      {environment:"thread-production"},{workflow_ref:repository+"/.github/workflows/wrong.yml@"+branch},
      {event_name:"pull_request"},{exp:now-1},{run_attempt:"2"}]){
    assert.equal(await f.run(body, token(over)),null);
  }
  assert.equal(await f.run({...body,version:"22345678-1234-1234-1234-123456789abc"},token()),null);
  assert.equal((await handleRuntimeIdentity(request({...body,extra:"x".repeat(600)},token()),f.env)).status,404);
  f.env.THREAD_STAGING_RUNTIME_OIDC="0";
  assert.equal((await handleRuntimeIdentity(request(body,token()),f.env)).status,404);
  assert.equal(f.calls(),0);
});

test("enabled Builder holds a signed but unreleased job and Confirmer rejects a mismatched candidate receipt", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const storage={sql:{exec(q,...params) {
    const statement=db.prepare(q);
    if (/^SELECT|RETURNING/i.test(q) || / RETURNING /i.test(q)) {
      const data=statement.all(...params);return {toArray:()=>data};
    }
    statement.run(...params);return {toArray:()=>[]};
  }},transactionSync(fn) {
    db.exec("BEGIN");try {const result=fn(); db.exec("COMMIT"); return result;}
    catch(e){db.exec("ROLLBACK");throw e;}
  }};
  initBuilderClaims(storage.sql);
  const digest="d".repeat(64), head="e".repeat(40), wrongHead="f".repeat(40), buildRun="15", confirmRun="16";
  const buildPath=".github/workflows/threader-approved-build.yml", confirmPath=".github/workflows/threader-approved-confirm.yml";
  const pin={jobId:body.job,issue:269,purpose:"builder-claim",expiresAt:now+120,repository,repositoryId:repo,
    ownerId:owner,actorId:owner,sourceRevision:body.base,workflow:buildPath,workflowSha:body.workflow,
    runId:buildRun,confirmerRunId:confirmRun,confirmerWorkflowSha:body.workflow,confirmerActorId:owner,
    confirmerCheckDigest:digest};
  const env={THREAD_BUILDER_STAGING:"1",THREAD_BUILDER_PLAN:JSON.stringify(pin)};
  const options={now,fetchKeys:async()=>Response.json({keys})};
  const common={sub:"repo:"+repository+":ref:"+branch,environment:undefined};
  const signed=(kind,p,suffix="")=>token({...common,run_id:kind==="builder-claim"?buildRun:confirmRun,workflow_ref:repository+"/"+p+"@"+branch,
    aud:"threader:staging:"+kind+":"+body.job+":"+(kind==="builder-claim"?buildRun:confirmRun)+":"+body.base+suffix});
  const held=await claimBuilder(storage,env,body.job,signed("builder-claim",buildPath),options);
  assert.equal(held?.phase,"release_pending");
  assert.equal(storage.sql.exec("SELECT id FROM builder_claim").toArray().length,0);
  // This is a local fake candidate, not the product of an unauthorized run.
  storage.sql.exec("INSERT INTO builder_candidate (id,payload) VALUES (?,?)",body.job,
    JSON.stringify({phase:"candidate",job_id:body.job,issue:269,base_revision:body.base,candidate_head:wrongHead,workflow_run_id:buildRun}));
  let alarms=0;
  const verdict=await receiveConfirmerVerdict(storage,env,body.job,head,"PASS",digest,
    signed("confirmer-verdict",confirmPath,":"+head+":PASS:"+digest),{...options,arm:()=>{alarms++;}});
  assert.equal(verdict,null);
  assert.equal(alarms,0);
  assert.equal(storage.sql.exec("SELECT id FROM confirmer_verdict").toArray().length,0);
  t.diagnostic(JSON.stringify({seen_at:new Date().toISOString(),fixture:true,builder:"release_pending_no_claim",
    confirmer:"mismatched_receipt_rejected",release_row:false,verdict_row:false}));
});
