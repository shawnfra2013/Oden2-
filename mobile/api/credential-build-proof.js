"use strict";
const {createHash,timingSafeEqual}=require("node:crypto");
const {configureResponse,validBody}=require("../lib/access");
const {confirmExactUpload}=require("../lib/credential-intake");
const sha=x=>createHash("sha256").update(x).digest();
function handler(deps={}){
 const e=deps.env??process.env;
 return async(req,res)=>{
   configureResponse(res);
   const expected=e.THREAD_CREDENTIAL_VERIFIER_TOKEN??"";
   const actual=/^Bearer ([A-Za-z0-9._~-]{32,128})$/.exec(req.headers.authorization??"")?.[1];
   if(req.method!=="POST"||req.url?.includes("?")||req.headers.origin||!/^[A-Za-z0-9._~-]{32,128}$/.test(expected)
     ||!actual||!timingSafeEqual(sha(expected),sha(actual)))return res.status(404).json({status:"BLOCKED"});
   if(!validBody(req,512))return res.status(400).json({status:"BLOCKED"});
   try{
     const proof=await confirmExactUpload(req.body,e,deps);
     return proof?res.status(200).json(proof):res.status(404).json({status:"UNVERIFIED"});
   }catch{return res.status(503).json({status:"UNAVAILABLE"});}
 };
}
module.exports=handler();
module.exports.handler=handler;
