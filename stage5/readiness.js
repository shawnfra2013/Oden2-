"use strict";
(() => {
 const node=id=>document.getElementById(id);
 const labels={runtime:"Runtime",capacity:"Storage and CPU",receipt_integrity:"Receipt integrity"};
 const POLL_MS=2000;
 const MAX_READS=18;
 let enabled=false;
 let loading=false;
 let snapshot=null;
 let timer;
 let reads=0;
 const names={idle:"Ready to start",pending:"Next check pending",step_claimed:"Check claimed",
  pause_pending:"Pausing after the current check",paused:"Paused",recovery_required:"Recovery required",
  complete:"Checks complete",failed:"A check failed"};
 const validId=value=>typeof value==="string"&&/^[0-9a-f]{32}$/.test(value);
 const terminal=value=>value==="complete"||value==="failed";
 const int=value=>Number.isSafeInteger(value)&&value>=0;
 const time=value=>typeof value==="string"&&Number.isFinite(Date.parse(value));
 function buttons(){
  const s=snapshot;
  node("readinessStart").disabled=loading||!s?.can_start;
  node("readinessPause").disabled=loading||s?.desired!=="run"||
   !["pending","step_claimed","recovery_required"].includes(s?.state);
  node("readinessResume").disabled=loading||!s||!(
   ["paused","pause_pending","recovery_required"].includes(s.state)||
   (s.state==="pending"&&s.dispatcher!=="active"));
  node("readinessRefresh").disabled=loading;
 }
 function assertSnapshot(s){
  if(!s||!Object.hasOwn(names,s.state)||typeof s.can_start!=="boolean"||
     !["active","idle","unavailable"].includes(s.dispatcher)||!Array.isArray(s.receipts)||
     s.receipts.length>3||s.inference_used!==false||
     (s.state==="idle"?(s.job_id!==null||s.receipts.length!==0):(!validId(s.job_id)||!time(s.checked_at)))||
     !s.receipts.every((r,index)=>r&&r.ordinal===index&&r.step===Object.keys(labels)[index]&&
      ["passed","failed"].includes(r.state)&&time(r.recorded_at)))throw Error("Invalid readiness evidence.");
 }
 function receiptText(r){
  const result=r.state==="passed"?"Passed":"Failed";
  return labels[r.step]+" · "+result+" · "+new Date(r.recorded_at).toLocaleTimeString();
 }
 function evidence(r){
  const d=r?.evidence;
  if(!d)return "";
  if(r.state==="failed")return "Last receipt: "+labels[r.step]+" reported a local probe failure.";
  if(r.step==="runtime"&&Array.isArray(d.python)&&d.python.length===3&&d.python.every(int))
   return "Last receipt: Python "+d.python.join(".")+".";
  if(r.step==="capacity"&&int(d.free_mib))return "Last receipt: "+d.free_mib.toLocaleString()+" MiB free.";
  if(r.step==="receipt_integrity"&&int(d.ordered_prior_receipts))
   return "Last receipt: "+d.ordered_prior_receipts+" prior receipts in order.";
  return "Last receipt: "+labels[r.step]+".";
 }
 function render(s){
  assertSnapshot(s);
  snapshot=s;
  node("readinessStatus").textContent=names[s.state]+(s.state==="idle"?"":" · "+s.receipts.length+" of 3 recorded");
  const parts=[];
  if(Object.hasOwn(labels,s.current_step||""))parts.push("Claimed: "+labels[s.current_step]+".");
  if(Object.hasOwn(labels,s.next_step||""))parts.push("Next: "+labels[s.next_step]+".");
  if(s.expired_claim)parts.push("The previous claim expired; no receipt was added for that attempt.");
  if(s.dispatcher==="unavailable")parts.push("Dispatcher unavailable. Refresh status or resume explicitly.");
  else if(s.state==="pending"&&s.dispatcher!=="active")parts.push("No active dispatch; select Resume.");
  else if(s.state==="step_claimed"&&s.dispatcher!=="active")parts.push("No active dispatcher observed; waiting for claim expiry.");
  if(terminal(s.state)&&!s.can_start)parts.push("A new run is available after the cooldown.");
  const last=s.receipts.at(-1);
  if(last)parts.push(evidence(last));
  if(time(s.checked_at))parts.push("Checked "+new Date(s.checked_at).toLocaleTimeString()+".");
  node("readinessDetail").textContent=parts.join(" ");
  node("readinessReceipts").replaceChildren(...s.receipts.map(r=>{
   const row=document.createElement("li");row.textContent=receiptText(r);return row;
  }));
 }
 function schedule(){
  clearTimeout(timer);
  const s=snapshot;
  if(!enabled||!s)return;
  const evolving=s.dispatcher==="active"||["step_claimed","pause_pending"].includes(s.state)||
   (terminal(s.state)&&!s.can_start);
  if(!evolving)return;
  if(reads>=MAX_READS){
   node("readinessDetail").textContent+=" Automatic status checks stopped. Refresh to check again.";
   return;
  }
  timer=setTimeout(()=>{reads++;perform("status");},POLL_MS);
 }
 async function perform(action){
  if(!enabled||loading)return;
  clearTimeout(timer);
  loading=true;buttons();
  const controller=new AbortController();
  const deadline=setTimeout(()=>controller.abort(),4500);
  try{
   const body=action==="status"?{action}:{action,job_id:snapshot?.job_id??null};
   const response=await fetch("/api/readiness",{method:"POST",cache:"no-store",
    headers:{"Content-Type":"application/json","X-Odin-Request":"chat"},
    body:JSON.stringify(body),signal:controller.signal});
   if(!enabled)return;
   if(!response.ok)throw Error(response.status===409?
    "Readiness changed. Refresh status before acting again.":"Readiness status unavailable.");
   render(await response.json());
  }catch(error){
   if(!enabled)return;
   snapshot=null;
   node("readinessStatus").textContent=error.name==="AbortError"?
    "Readiness timed out. Refresh to verify its state.":error.message;
   node("readinessDetail").textContent="No current progress confirmed.";
   node("readinessReceipts").replaceChildren();
  }finally{
   clearTimeout(deadline);loading=false;buttons();schedule();
  }
 }
 for(const [id,action] of [["readinessStart","start"],["readinessPause","pause"],
                           ["readinessResume","resume"],["readinessRefresh","status"]]){
  node(id).addEventListener("click",()=>{
   if(node(id).disabled)return;
   reads=0;perform(action);
  });
 }
 window.addEventListener("odin-readiness-feature",event=>{
  const next=event.detail===true;
  if(next===enabled)return;
  enabled=next;
  node("readinessCard").hidden=!enabled;
  if(!enabled){clearTimeout(timer);snapshot=null;buttons();return;}
  reads=0;perform("status");
 });
})();
