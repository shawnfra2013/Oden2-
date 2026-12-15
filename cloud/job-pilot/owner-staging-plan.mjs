import { verifyGitHubRun } from "../threader-native-identity/github-oidc.mjs";
import { githubClient, publishOnce } from "./preflight-mailbox-ingress.mjs";

const MAIN_REPO = "shawnfra2013/Thread-Private-Bridge";
const WORKFLOW = ".github/workflows/threader-staging-orchestration.yml";
const OWNER = "78291932", REPO = "1464749309";
const key = "owner-start:approved-plan:v1";
const id = /^[1-9][0-9]{0,15}$/, sha = /^[a-f0-9]{40}$/, jobId = /^[a-f0-9]{32}$/;
const version = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex = a => Array.from(new Uint8Array(a),x=>x.toString(16).padStart(2,"0")).join("");
export function validateOwnerPlan(p, now, activeVersion) {
  if (!p || typeof p !== "object" || Object.keys(p).sort().join(",") !== "base,candidate,checkDigest,expiresAt,job,pr,run,version,workflow"
      || typeof p.job !== "string" || !jobId.test(p.job) || typeof p.run !== "string" || !id.test(p.run)
      || ![p.base,p.candidate,p.workflow].every(x=>typeof x==="string" && sha.test(x))
      || p.base === p.candidate || typeof p.version !== "string" || !version.test(p.version)
      || p.version !== activeVersion || typeof p.checkDigest !== "string" || !/^[a-f0-9]{64}$/.test(p.checkDigest)
      || !Number.isSafeInteger(p.pr) || p.pr < 1 || !Number.isSafeInteger(p.expiresAt)
      || p.expiresAt <= now || p.expiresAt - now > 900) return null;
  return {jobId:p.job, issue:p.pr, purpose:"builder-claim", repository:MAIN_REPO, repositoryId:REPO,
    ownerId:OWNER, actorId:OWNER, releaseActorId:OWNER, confirmerActorId:OWNER,
    sourceRevision:p.base, expiresAt:p.expiresAt, workflowRegistration:"github-action", registration:"release-action",
    releaseMode:"owner-enrollment", orchestration:"owner-parent-v1", confirmerCandidateHead:p.candidate, confirmerCheckDigest:p.checkDigest};
}
export async function approveOwnerPlan(storage, env, p, jwt, opts = {}) {
  const now=opts.now??Math.floor(Date.now()/1000);
  const plan=validateOwnerPlan(p,now,env.THREAD_STAGING_VERSION?.id);
  if (!plan || env.THREAD_STAGING_RUNTIME_OIDC!=="1" || env.THREAD_BUILDER_WATCHDOG!=="1"
      || env.THREAD_BUILDER_STAGING!=="1" || typeof opts.hasAck!=="function" || await storage.get(key)) return null;
  const digest=hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(
     [p.job,p.base,p.candidate,p.checkDigest,p.expiresAt,p.pr,p.run,p.version,p.workflow]))));
  const auth=await verifyGitHubRun(jwt,{purpose:"staging-owner-plan", repository:MAIN_REPO, repositoryId:REPO,
    ownerId:OWNER, actorId:OWNER, workflow:WORKFLOW, runId:p.run, workflowSha:p.workflow,
    sourceRevision:p.base, jobId:p.job, version:p.version, planDigest:digest},{
    now,fetchKeys:opts.fetchKeys,claimOnce:async(k,jti,exp)=>{
      if(await storage.get(k))return false;
      await storage.put(k,{jti,exp});return (await storage.get(k))?.jti===jti;
    }});
  if(!auth || !await opts.hasAck(p))return null;
  const saved={run:p.run,workflow:p.workflow,digest,plan};
  await storage.put(key,saved);
  if((await storage.get(key))?.digest!==digest)return null;
  const github=githubClient(env.THREAD_NOTICE_GITHUB_TOKEN,opts.fetcher??fetch);
  const notice={get:k=>storage.get("owner-plan:"+k),put:(k,v)=>storage.put("owner-plan:"+k,v)};
  try {
  if(!await publishOnce(notice,github,["threader-owner-plan:v1",p.job,p.base,p.run,"1",digest,"registered"].join(":")))return null;
  } catch { return null; }
  await storage.put(key,{...saved,reported:true});
  return (await storage.get(key))?.reported===true?{status:"PLAN_ACCEPTED",job:p.job,run:p.run,digest}:null;
}
export async function configuredOwnerPlan(storage, env, run = null, workflow = null) {
  const p=await storage.get(key);
  if(!p)return env;
  // A perceived or partial plan write is never permission to fall back or start.
  if(p.reported!==true || (run!==null && p.run!==run) || (workflow!==null && p.workflow!==workflow))
    return {...env,THREAD_BUILDER_PLAN:""};
  return {...env,THREAD_BUILDER_PLAN:JSON.stringify(p.plan)};
}

export const ownerPlanPath="/staging/owner-plan";
export async function handleOwnerPlan(req,env){
  const result=(h,b)=>Response.json(b,{status:h,headers:{"Cache-Control":"no-store"}});
  const denied=()=>result(404,{status:"BLOCKED"});
  if(req.method!=="POST"||new URL(req.url).search||req.headers.get("content-type")!=="application/json"
      ||!req.body||env.THREAD_STAGING_RUNTIME_OIDC!=="1")return denied();
  const jwt=/^Bearer ([A-Za-z0-9_.-]{1,12288})$/.exec(req.headers.get("authorization")??"")?.[1];
  if(!jwt || typeof env.THREAD_JOBS?.getByName!=="function")return denied();
  const reader=req.body.getReader();
  try {
    let size=0,chunks=[];
    for(let i=0;i<32;i++){
      const {value,done}=await reader.read();
      if(done){
        const bytes=new Uint8Array(size);let n=0;
        for(const c of chunks){bytes.set(c,n);n+=c.length;}
        const p=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
        if(!validateOwnerPlan(p,Math.floor(Date.now()/1000),env.THREAD_STAGING_VERSION?.id))return denied();
        const accepted=await env.THREAD_JOBS.getByName("builder-claim:"+p.job).acceptOwnerPlan(p,jwt);
        return accepted?result(200,accepted):denied();
      }
      size+=value.byteLength;
      if(size>1024)break;
      chunks.push(value);
    }
  } catch { /* No token, raw input, or response body in logs. */ }
  finally { await reader.cancel().catch(()=>{});reader.releaseLock(); }
  return denied();
}
