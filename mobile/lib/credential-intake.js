"use strict";
const {createCipheriv, createDecipheriv, randomBytes} = require("node:crypto");

const PURPOSE="cloudflare-build-read";
const RECORD="thread:credential-intake:v1:"+PURPOSE;
const TOKEN=/^[A-Za-z0-9._-]{20,512}$/;
const HEX=/^[a-f0-9]{64}$/;
const ID=/^[a-f0-9]{32}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SHA=/^[a-f0-9]{40}$/;
const RETENTION=3600;
const WORKER="f21a293a2eb348f197106c10801c8750";

function configured(e){
  try {
    const u=new URL(e.THREAD_CREDENTIAL_REDIS_URL);
    return e.THREAD_CREDENTIAL_INTAKE==="1" && u.protocol==="rediss:"
      && HEX.test(e.THREAD_CREDENTIAL_WRAP_KEY ?? "") && ID.test(e.THREAD_OWNER_BROWSER_ID ?? "")
      && ID.test(e.THREAD_CLOUDFLARE_ACCOUNT_ID ?? "") && UUID.test(e.THREAD_CREDENTIAL_PROBE_VERSION ?? "")
      && UUID.test(e.THREAD_CREDENTIAL_PROBE_BUILD ?? "") && SHA.test(e.THREAD_CREDENTIAL_PROBE_COMMIT ?? "");
  }catch{return false;}
}
function seal(token, wrappingKey, receipt){
  const iv=randomBytes(12);
  const c=createCipheriv("aes-256-gcm",Buffer.from(wrappingKey,"hex"),iv);
  c.setAAD(Buffer.from(RECORD+":"+receipt));
  const cipher=Buffer.concat([c.update(token,"utf8"),c.final()]);
  return JSON.stringify({version:1,receipt,iv:iv.toString("hex"),tag:c.getAuthTag().toString("hex"),cipher:cipher.toString("hex")});
}
// Internal helper for a trusted verifier; no endpoint exposes this value.
function open(record, wrappingKey){
  const r=JSON.parse(record);
  if(r.version!==1 || !ID.test(r.receipt??"")) throw Error("credential record invalid");
  const d=createDecipheriv("aes-256-gcm",Buffer.from(wrappingKey,"hex"),Buffer.from(r.iv,"hex"));
  d.setAAD(Buffer.from(RECORD+":"+r.receipt));
  d.setAuthTag(Buffer.from(r.tag,"hex"));
  const v=Buffer.concat([d.update(Buffer.from(r.cipher,"hex")),d.final()]).toString("utf8");
  if(!TOKEN.test(v))throw Error("credential record invalid");
  return v;
}
async function verify(token,e,send=fetch){
  const path="https://api.cloudflare.com/client/v4/accounts/"+e.THREAD_CLOUDFLARE_ACCOUNT_ID
    +"/builds/builds?version_ids="+e.THREAD_CREDENTIAL_PROBE_VERSION;
  const r=await send(path,{method:"GET",headers:{Authorization:"Bearer "+token,Accept:"application/json"},
    redirect:"manual",signal:AbortSignal.timeout(4500),cache:"no-store"});
  if(!r.ok || !r.body) return false;
  const stream=r.body.getReader(), parts=[];let size=0;
  try {
    for(let n=0;n<64;n++){
      const {value,done}=await stream.read();
      if(done){
        const p=JSON.parse(Buffer.concat(parts).toString("utf8"));
        const z=p?.result?.builds?.[e.THREAD_CREDENTIAL_PROBE_VERSION], m=z?.build_trigger_metadata;
        return p?.success===true && z?.build_uuid===e.THREAD_CREDENTIAL_PROBE_BUILD
          && z.build_outcome==="success" && z.trigger?.external_script_id===WORKER
          && m?.commit_hash===e.THREAD_CREDENTIAL_PROBE_COMMIT && m.branch==="staging/job-pilot-cloudflare"
          && m.repo_name==="Thread" && m.provider_account_name==="shawnfra2013";
      }
      size+=value.byteLength;if(size>65536)return false;parts.push(Buffer.from(value));
    }
    return false;
  } finally {await stream.cancel().catch(()=>{});stream.releaseLock();}
}
async function withCredentialStore(e,action){
  const {createClient}=require("redis");
  const c=createClient({url:e.THREAD_CREDENTIAL_REDIS_URL,socket:{connectTimeout:2500,reconnectStrategy:false}});
  c.on("error",()=>{});
  try{await c.connect();return await action(c);}
  finally{if(c.isOpen)await c.disconnect();}
}
async function put(record,e){
  return withCredentialStore(e,async c=>await c.set(RECORD,record,{NX:true,EX:RETENTION})==="OK");
}
async function readRecord(e){
  return withCredentialStore(e,async c=>c.get(RECORD));
}
async function confirmExactUpload(p,e,{read=readRecord,verifyToken=verify}={}){
  if(!configured(e)||!p||Object.keys(p).sort().join(",")!=="build,commit,version"
    ||p.build!==e.THREAD_CREDENTIAL_PROBE_BUILD||p.version!==e.THREAD_CREDENTIAL_PROBE_VERSION||p.commit!==e.THREAD_CREDENTIAL_PROBE_COMMIT)return null;
  const row=await read(e);
  if(!row)return null;
  const token=open(row,e.THREAD_CREDENTIAL_WRAP_KEY);
  if(!await verifyToken(token,e))return null;
  return {status:"VERIFIED",purpose:PURPOSE,receipt:JSON.parse(row).receipt,build:p.build,version:p.version,commit:p.commit};
}
async function accept(token,e,{verifyToken=verify,save=put}={}){
  if(!configured(e)||typeof token!=="string"||!TOKEN.test(token))return {status:"BLOCKED"};
  if(!await verifyToken(token,e))return {status:"UNVERIFIED"};
  const receipt=randomBytes(16).toString("hex");
  return await save(seal(token,e.THREAD_CREDENTIAL_WRAP_KEY,receipt),e)
    ? {status:"STORED",purpose:PURPOSE,receipt}
    : {status:"ALREADY_PRESENT"};
}
module.exports={accept,configured,confirmExactUpload,open,seal,verify};
