"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const vm=require("node:vm");
const intake=require("../lib/credential-intake");
const browse=require("../lib/browser-device");
const owner="1".repeat(64), workerVersion="7a40fcee-e051-415f-8ba3-942ba630cb93", build="81703664-1376-4fa1-9288-5014e745fea0";
const token="fixture-token-that-must-not-be-logged", origin="https://thread-mobile.test";
const cfg={THREAD_CREDENTIAL_INTAKE:"1",THREAD_CREDENTIAL_REDIS_URL:"rediss://fixture.test",
 THREAD_CREDENTIAL_WRAP_KEY:"a".repeat(64),THREAD_OWNER_BROWSER_ID:browse.fingerprint(owner),
 THREAD_CLOUDFLARE_ACCOUNT_ID:"2".repeat(32),THREAD_CREDENTIAL_PROBE_VERSION:workerVersion,
 THREAD_CREDENTIAL_PROBE_BUILD:build,THREAD_CREDENTIAL_PROBE_COMMIT:"b".repeat(40),
 THREAD_CREDENTIAL_VERIFIER_TOKEN:"c".repeat(40)};
function response(){
 const res={headers:{},setHeader(k,v){this.headers[k]=v},status(v){this.code=v;return this},json(v){this.body=v;return this}};
 return res;
}
test("token is verified before one encrypted store and never returned",async()=>{
 let sealed;
 const rejected=await intake.accept(token,cfg,{verifyToken:async()=>false,save:async()=>{throw Error("save called")}});
 assert.equal(rejected.status,"UNVERIFIED");
 const ok=await intake.accept(token,cfg,{verifyToken:async t=>t===token,save:async x=>{sealed=x;return true}});
 assert.equal(ok.status,"STORED");assert.match(ok.receipt,/^[a-f0-9]{32}$/);
 assert.doesNotMatch(sealed,/fixture-token/);assert.doesNotMatch(JSON.stringify(ok),/fixture-token/);
 assert.equal(intake.open(sealed,cfg.THREAD_CREDENTIAL_WRAP_KEY),token);
 assert.throws(()=>intake.open(sealed,"d".repeat(64)));
 const proof=await intake.confirmExactUpload({build,version:workerVersion,commit:"b".repeat(40)},cfg,
  {read:async()=>sealed,verifyToken:async t=>t===token});
 assert.equal(proof.receipt,ok.receipt);assert.equal(proof.status,"VERIFIED");assert.doesNotMatch(JSON.stringify(proof),/fixture-token/);
 const wrong=await intake.confirmExactUpload({build,version:workerVersion,commit:"f".repeat(40)},cfg,
  {read:async()=>{throw Error("read called")}});
 assert.equal(wrong,null);
 assert.equal((await intake.accept(token,cfg,{verifyToken:async()=>true,save:async()=>false})).status,"ALREADY_PRESENT");
});
test("owner-only intake refuses unapproved browser, cross-origin requests and disabled storage",async(t)=>{
 const old={origin:process.env.ODIN_CONTROL_ORIGIN,trusted:process.env.ODIN_TRUSTED_BROWSER_ID};
 t.after(()=>{for(const [k,v] of [["ODIN_CONTROL_ORIGIN",old.origin],["ODIN_TRUSTED_BROWSER_ID",old.trusted]]) {
  if(v===undefined)delete process.env[k];else process.env[k]=v;
 }});
 process.env.ODIN_CONTROL_ORIGIN=origin;
 process.env.ODIN_TRUSTED_BROWSER_ID=[browse.fingerprint(owner),browse.fingerprint("9".repeat(64))].join(",");
 let writes=0;
 const deps={env:cfg,verifyToken:async()=>true,save:async()=>{writes++;return true}};
 const H=require("../api/credential-intake").handler;
 const call=async(cookie,from,env=cfg)=>{
  const payload={operation:"save",token};
  const req={url:"/api/credential-intake",method:"POST",body:payload,headers:{origin:from,
      cookie:"__Host-odin-device="+cookie,"content-type":"application/json","content-length":String(JSON.stringify(payload).length)}};
  const r=response();await H({...deps,env})(req,r);return r;
 };
 assert.equal((await call("9".repeat(64),origin)).code,403);
 assert.equal((await call(owner,"https://elsewhere.invalid")).code,403);
 assert.equal((await call(owner,origin,{...cfg,THREAD_CREDENTIAL_INTAKE:"0"})).code,503);
 const r=await call(owner,origin);assert.equal(r.code,201);assert.equal(writes,1);
 assert.match(r.headers["Cache-Control"],/no-store/);assert.doesNotMatch(JSON.stringify(r.body),/fixture-token/);
});
test("service proof rejects browsers and non-matching service authorization",async()=>{
 const H=require("../api/credential-build-proof").handler;
 const req={method:"POST",body:{build,version:workerVersion,commit:"b".repeat(40)},headers:{"content-type":"application/json","content-length":"300"}};
 const h=H({env:cfg,read:async()=>intake.seal(token,cfg.THREAD_CREDENTIAL_WRAP_KEY,"e".repeat(32)),verifyToken:async v=>v===token});
 for(const headers of [{},{authorization:"Bearer "+"q".repeat(40)},{origin,authorization:"Bearer "+cfg.THREAD_CREDENTIAL_VERIFIER_TOKEN}]){
  const r=response();await h({...req,headers:{...req.headers,...headers}},r);assert.equal(r.code,404);
 }
 const r=response();await h({...req,headers:{...req.headers,authorization:"Bearer "+cfg.THREAD_CREDENTIAL_VERIFIER_TOKEN}},r);
 assert.equal(r.code,200);assert.doesNotMatch(JSON.stringify(r.body),/fixture-token/);
});
test("Toker is visible, but only enables the masked field after a private readiness check",async()=>{
 const html=readFileSync(join(__dirname,"../index.html"),"utf8");
 assert.match(html,/<section id="cloudBuildCredential" class="vault-save-form" aria-label="Toker">/);
 assert.match(html,/<input id="cloudBuildToken" type="password"[^>]*disabled>/);
 assert.doesNotMatch(html,/<input id="cloudBuildToken"[^>]*\sname=/);
 const js=readFileSync(join(__dirname,"../credential-intake.js"),"utf8"), hooks={}, posted=[];
 const field={value:"",disabled:true},btn={disabled:true},note={textContent:""};
 const form={querySelector:()=>btn,addEventListener:(k,f)=>hooks[k]=f};
 const nodes={cloudBuildCredential:{},cloudBuildToken:field,cloudBuildCredentialForm:form,cloudBuildCredentialStatus:note};
 await vm.runInNewContext(js,{document:{getElementById:k=>nodes[k]},window:{isSecureContext:true,addEventListener:()=>{}},
  fetch:async(url,req)=>{posted.push([url,JSON.parse(req.body),field.value]);return posted.length===1?
    {ok:true,json:async()=>({status:"READY"})}:{status:201,json:async()=>({status:"STORED",receipt:"f".repeat(32)})};}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(field.disabled,false);
 field.value=token;await hooks.submit({preventDefault(){}});
 assert.equal(field.value,"");assert.equal(posted[1][0],"/api/credential-intake");
 assert.equal(posted[1][2],"");assert.equal(note.textContent,"Token verified and saved encrypted.");
});
