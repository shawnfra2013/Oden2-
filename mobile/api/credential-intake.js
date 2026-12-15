"use strict";
const {protect}=require("../lib/access");
const browser=require("../lib/browser-device");
const intake=require("../lib/credential-intake");
function handler(deps={}) {
  const e=deps.env??process.env;
  return async (req,res)=>{
    if(!protect(req,res))return;
    const secret=browser.secretFrom(req);
    if(req.headers.authorization || !secret || browser.fingerprint(secret)!==e.THREAD_OWNER_BROWSER_ID)
      return res.status(403).json({status:"BLOCKED"});
    if(req.url?.includes("?") || !intake.configured(e))return res.status(503).json({status:"UNAVAILABLE"});
    const keys=Object.keys(req.body).sort().join(",");
    if(keys==="operation" && req.body.operation==="status")return res.status(200).json({status:"READY"});
    if(keys!=="operation,token" || req.body.operation!=="save")return res.status(400).json({status:"BLOCKED"});
    try{
      const result=await intake.accept(req.body.token,e,deps);
      return res.status(result.status==="STORED"?201:result.status==="ALREADY_PRESENT"?409:400).json(result);
    }catch{return res.status(503).json({status:"UNAVAILABLE"});}
    finally{delete req.body.token;}
  };
}
module.exports=handler();
module.exports.handler=handler;
