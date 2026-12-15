import test from "node:test";
import assert from "node:assert/strict";
import { consumeStagingBuildBatch, stagingBuildNotice, stagingBuildQueue } from "./staging-build-notices.mjs";
import { publishOnce } from "./preflight-mailbox-ingress.mjs";
const id="551003c2-8cca-414e-a3e0-9d88cbe64a72", now=Date.parse("2026-12-15T07:44:32.701Z");
const good={type:"cf.workersBuilds.worker.build.succeeded",source:{type:"workersBuilds.worker",workerName:"thread-supervised-job-pilot"},
 payload:{buildUuid:id,buildOutcome:"success",stoppedAt:new Date(now).toISOString(),buildTriggerMetadata:{buildTriggerSource:"push_event",providerType:"github",providerAccountName:"shawnfra2013",repoName:"Thread",branch:"staging/job-pilot-cloudflare",rootDirectory:"/cloud/job-pilot",deployCommand:"npx --yes wrangler@4.173.1 versions upload",commitHash:"a".repeat(40),commitMessage:"DO_NOT_FORWARD"}},
 metadata:{eventSubscriptionId:"e1f3edb0d1c4421e8dbc673008fc514a",eventSchemaVersion:1}};
test("staging terminal notices report the exact upload-only build without copying extra fields",()=>{
 for (const [kind,outcome] of [["succeeded","success"],["failed","failure"],["canceled","canceled"]]){
  const e=structuredClone(good);e.type=e.type.replace("succeeded",kind);e.payload.buildOutcome=outcome;
  const n=stagingBuildNotice(e);assert.equal(n.id,id);assert.match(n.marker,new RegExp(":"+outcome+":"));assert.doesNotMatch(n.marker,/DO_NOT_FORWARD|deployed/);
 }
});
test("wrong subscription, source, branch, outcome, and deployment command are not accepted",()=>{
 for (const mutate of [e=>e.metadata.eventSubscriptionId="wrong",e=>e.source.workerName="other",e=>e.payload.buildTriggerMetadata.branch="main",
 e=>e.payload.buildOutcome="failure",e=>e.payload.buildTriggerMetadata.deployCommand="wrangler deploy"]){
  const e=structuredClone(good);mutate(e);assert.equal(stagingBuildNotice(e),null);
 }
});
test("duplicate deliveries get one mailbox post; an uncertain write is not blindly repeated",async()=>{
 for(const fail of [false,true]){
 const states=new Map(), storage={get:async k=>states.get(k),put:async(k,v)=>states.set(k,v)};
 let writes=0,saved,acks=0,retries=0;
 const github=async (path,value)=>{if(!value)return saved;writes++;if(fail)throw Error("after send");return saved={id:55,user:{id:44},body:value.body};};
 const jobs={getByName(name){assert.equal(name,"cloudflare-build-notice:"+id);return{publishStagingBuildNotice:(_id,body)=>publishOnce(storage,github,body)};}};
 const message={body:good,ack:()=>acks++,retry:()=>retries++};
 for(let i=0;i<2;i++)await consumeStagingBuildBatch({queue:stagingBuildQueue,messages:[message]},jobs,()=>now);
 assert.equal(writes,1);assert.equal(acks,fail?0:2);assert.equal(retries,fail?2:0);
 }
});
