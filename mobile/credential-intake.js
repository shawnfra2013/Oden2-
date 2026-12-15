"use strict";
(()=>{
 const panel=document.getElementById("cloudBuildCredential"), field=document.getElementById("cloudBuildToken");
 const form=document.getElementById("cloudBuildCredentialForm"), note=document.getElementById("cloudBuildCredentialStatus");
 if(!panel||!field||!form||!note||!window.isSecureContext)return;
 const button=form.querySelector("button");
 let ready=false;
 const enable=ok=>{ready=ok;field.disabled=!ok;button.disabled=!ok;if(!ok)field.value="";};
 const ask=(payload)=>fetch("/api/credential-intake",{
   method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
   cache:"no-store",redirect:"error",body:JSON.stringify(payload),
 });
 const open=()=>ask({operation:"status"}).then(async r=>{
   const allowed=r.ok&&(await r.json()).status==="READY";
   enable(allowed);
   note.textContent=allowed?"Ready for a Workers CI Read token.":"Unlock private controls and connect the handler to use Toker.";
 }).catch(()=>enable(false));
 open();
 window.addEventListener("focus",open);
 form.addEventListener("submit",async e=>{
   e.preventDefault();
   const btn=form.querySelector("button");if(!ready||btn.disabled)return;
   const value=field.value;
   field.value="";
   field.disabled=true;btn.disabled=true;note.textContent="Verifying Cloudflare build access…";
   try{
     const r=await ask({operation:"save",token:value});
     const proof=await r.json();
     if(r.status===201&&proof.status==="STORED"&&/^[a-f0-9]{32}$/.test(proof.receipt??"")){
       note.textContent="Token verified and saved encrypted.";
       return;
     }
     note.textContent=proof.status==="ALREADY_PRESENT"?"A token is already saved. It was not replaced."
       :proof.status==="UNVERIFIED"?"Cloudflare build access could not be verified. The token was not saved."
       :"Secure storage is unavailable. The token was not confirmed saved.";
   }catch{note.textContent="Secure storage is unavailable. The token was not confirmed saved.";}
   field.disabled=false;btn.disabled=false;
 });
 document.getElementById("disconnectButton")?.addEventListener("click",()=>{
  enable(false);
 });
})();
