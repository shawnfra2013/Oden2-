"use strict";
const {randomBytes} = require("node:crypto");
const {protect} = require("../lib/access");
const API = "https://api.github.com/repositories/1464749309";
const ACTIONS = new Set(["ping","stage5_health"]);
const iso=date=>date.toISOString().replace(/\.\d{3}Z$/,"Z");
function parseAction(body){
  if (!body || typeof body!=="object" || Array.isArray(body)
    || Object.keys(body).sort().join(",")!=="action"
    || !ACTIONS.has(body.action)) return null;
  return body.action;
}
function buildRequest(action, now=new Date()){
  const id=randomBytes(16).toString("hex");
  const body={version:1,id,action,
    created_at:iso(now),expires_at:iso(new Date(now.getTime()+15*60*1000))};
  return body;
}
module.exports = async function handler(req,res) {
  if (!protect(req,res))return;
  const token=process.env.ODIN_PRIVATE_MAILBOX_TOKEN;
  if(!token)return res.status(503).json({error:"Private GitHub diagnostics are not configured"});
  const action=parseAction(req.body);
  if(!action)return res.status(400).json({error:"Unsupported action"});
  const headers={
    "Authorization":"Bearer "+token,
    "Accept":"application/vnd.github+json",
    "X-GitHub-Api-Version":"2022-11-28",
    "Content-Type":"application/json",
    "User-Agent":"Odin-Control-Verified-Diagnostics"
  };
  try {
    const request=buildRequest(action);
    const path="bridge/requests/"+request.id+".json";
    const payload={
      branch:"odin-bridge-inbox",
      message:"Odin mobile diagnostic "+action+" "+request.id,
      content:Buffer.from(JSON.stringify(request,null,2)+"\n").toString("base64")
    };
    const submitted=await fetch(API+"/contents/"+path,{
      method:"PUT",headers,redirect:"error",body:JSON.stringify(payload),
      signal:AbortSignal.timeout(12000)
    });
    if(submitted.status!==201)throw Error("GitHub submission failed");
    return res.status(202).json({
      accepted:true,id:request.id,action:request.action,
      created_at:request.created_at,expires_at:request.expires_at,
      status:"waiting_for_odin",device_completed:false
    });
  } catch {
    return res.status(502).json({error:"Request could not be submitted; no device operation confirmed"});
  }
};
module.exports._test={buildRequest,parseAction};