"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const app = require("../api/status.js");
const {sanitize, sanitizeRequest, requestId} = app._test;
const id = "0123456789abcdef0123456789abcdef";
const now = "2026-11-19T00:00:00Z";

test("only recognized, structurally valid responses are presented", () => {
  assert.equal(sanitize({id:"other",action:"ping",status:"complete",checked_at:now,result:{}},id), null);
  assert.equal(sanitize({id,action:"exec",status:"complete",checked_at:now,result:{}},id), null);
  assert.equal(sanitize({id,action:"ping",status:"complete",checked_at:"bogus",result:{}},id), null);
  assert.equal(sanitize({id,action:"ping",status:"complete",checked_at:now,result:{alive:true}},id).result.alive,true);
});

test("private strings and unknown values are not leaked", () => {
  const received=sanitize({id,action:"repo_status",status:"complete",checked_at:now,result:{
    alive:true, secret:"sk-proj-test", transcript:"private message",
    head:"a".repeat(40),branch:"main",untracked_count:9,
    device_path:"/data/data/com.termux",object:{private:"hello"}
  }}, id);
  assert.deepEqual(received.result,{
    alive:true,head:"a".repeat(40),branch:"main",untracked_count:9
  });
  assert.equal(JSON.stringify(received).includes("sk-proj"),false);
  assert.equal(JSON.stringify(received).includes("private message"),false);
});

test("nested checks are restricted to boolean results", () => {
  const received=sanitize({id,action:"verify_release",status:"complete",checked_at:now,result:{
    verified:true,
    checks:{stage4_passed:true,stage5_passed:false,ruff_passed:true,
      raw_logs:"secret", extra:"more secret"}
  }},id);
  assert.deepEqual(received.result.checks,{
    stage4_passed:true,stage5_passed:false,ruff_passed:true
  });
});

test("request metadata cannot carry full conversation messages", () => {
  const r=sanitizeRequest({
    id,action:"checks",created_at:now,expires_at:"2026-11-19T00:30:00Z",
    message:"please print my key",api_key:"private"
  },id);
  assert.deepEqual(r,{
    id,action:"checks",created_at:now,expires_at:"2026-11-19T00:30:00Z"
  });
});

test("commit message IDs are read safely", () => {
  assert.equal(requestId("Odin bridge response "+id),id);
  assert.equal(requestId("unrelated commit"),null);
});

test("dashboard has gated conversation and controls", () => {
  const root=path.resolve(__dirname,"..");
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
  const js=fs.readFileSync(path.join(root,"app.js"),"utf8");
  assert.match(html, /id="accessForm"/);
  assert.match(html, /id="cloudChatForm"/);
  assert.match(html, /id="deviceActions"/);
  assert.match(html, /id="cloudMessage"[^>]*disabled/);
  assert.match(js, /fetch\("\/api\/status"/);
  assert.match(js, /authenticatedPost\("\/api\/command"/);
  assert.doesNotMatch(js, /OPENAI_API_KEY|sk-proj|exec\(/);
});

test("API only permits GET",async()=>{
  let status=null,body=null,allow=null;
  const req={method:"PATCH"};
  const res={
    setHeader(key,value){if(key==="Allow")allow=value;},
    status(value){status=value;return this;},
    json(value){body=value;return value;}
  };
  await app(req,res);
  assert.equal(status,405);
  assert.equal(allow,"GET, POST");
  assert.equal(body.error,"Method not allowed");
});

test("combined health drops arbitrary service data and updater messages", () => {
  const result = sanitize({id, action:"odin_health", status:"complete", checked_at:now,
    result:{sync_reason:"untrusted text", services:{
      "odin-git-sync":{state:"running",pid:42,uptime_s:15,log:"discard"},
      "sshd":{state:"running",pid:1}
    }}},id).result;
  assert.deepEqual(result, {services:{"odin-git-sync":{state:"running",pid:42,uptime_s:15}}});
});

test("public status reads only source; authenticated status keeps source and mailbox keys separate", async (t) => {
  const seen = [];
  let repoId = 1414399089, isPrivate=false, testingAnonymous=false;
  const src = "https://api.github.com/repositories/1414399089";
  const mailbox = "https://api.github.com/repositories/1464749309";
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    seen.push(url);
    assert.equal(options.redirect,"error");
    const box=url.startsWith(mailbox+"/");
    assert.ok(box || url===src || url.startsWith(src+"/"));
    assert.equal(options.headers.Authorization,box?"Bearer bridge-fixture":isPrivate&&!testingAnonymous?"Bearer source-fixture":undefined);
    const u=new URL(url);
    let body;
    if (url===src) body={id:repoId,full_name:"shawnfra2013/Thread",private:isPrivate};
    else if (u.pathname.endsWith("/branches/main")) body={commit:{sha:"b".repeat(40)}};
    else if (u.pathname.endsWith("/actions/runs")) body={workflow_runs:[
      {id:11,html_url:"https://github.com/shawnfra2013/Thread/actions/runs/11"},
      {id:12,html_url:"https://github.com/shawnfra2013/Thread/actions/runs/13"}]};
    else if (u.pathname.endsWith("/commits")) {
      assert.ok(box);body=u.searchParams.get("sha")==="odin-bridge-outbox"?
        [{commit:{message:"Odin bridge response "+id}}]:[];
    } else {
      assert.equal(u.pathname,"/repositories/1464749309/contents/bridge/responses/"+id+".json");
      body={encoding:"base64",content:Buffer.from(JSON.stringify({id,action:"ping",status:"complete",checked_at:now,result:{alive:true}})).toString("base64")};
    }
    return {ok:true,json:async()=>body};
  });
  const pub=await app._test.loadStatus();
  assert.deepEqual(pub.receipts,[]);
  assert.deepEqual(pub.requests,[]);
  assert.ok(seen.every(x=>x===src||x.startsWith(src+"/")));
  isPrivate=true;
  const lockedCount=seen.length;
  testingAnonymous=true;
  await assert.rejects(app._test.loadStatus(),/repository identity/);
  testingAnonymous=false;
  assert.equal(seen.length,lockedCount+1);
  const result=await app._test.loadStatus({sourceToken:"source-fixture",mailboxToken:"bridge-fixture"});
  assert.equal(result.receipts[0].result.alive,true);
  assert.equal(result.checks[0].url,"https://github.com/shawnfra2013/Thread/actions/runs/11");
  assert.equal(result.checks[1].url,null);
  const num=seen.length;
  repoId=1;
  await assert.rejects(app._test.loadStatus({sourceToken:"source-fixture",mailboxToken:"bridge-fixture"}),/repository identity/);
  assert.equal(seen.length,num+1);
});

test("private telemetry cannot be read without the authenticated same-origin POST", async (t)=>{
  t.mock.method(globalThis,"fetch",async()=>assert.fail("No upstream fetch on an unauthorized request"));
  let status,cache;
  const res={setHeader(k,v){if(k==="Cache-Control")cache=v;},status(n){status=n;return this;},json(){}};
  await app({method:"POST",headers:{origin:"https://untrusted.example"},body:{}},res);
  assert.equal(status,403);
  assert.equal(cache,"no-store, private");
});
