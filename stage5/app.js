"use strict";
const el=id=>document.getElementById(id);
const storageKey="odin-stage5-conversation";
const noteKey="odin-local-project-note";
const noteSize=value=>new TextEncoder().encode(value).byteLength;
try { el("note").value=localStorage.getItem(noteKey)||""; } catch {}
el("saveNote").onclick=()=>{
 try {
  if(noteSize(el("note").value)>1600)throw Error("Use a shorter excerpt.");
  localStorage.setItem(noteKey,el("note").value);
  el("noteStatus").textContent="Saved on this browser.";
 } catch(e){el("noteStatus").textContent=e.message;}
};
el("forgetNote").onclick=()=>{
 try {
  localStorage.removeItem(noteKey);el("note").value="";el("useNote").checked=false;
  el("noteFile").value="";el("noteStatus").textContent="Saved note removed.";
 } catch(e){el("noteStatus").textContent=e.message;}
};
el("noteFile").onchange=async event=>{
 const file=event.target.files[0];
 if(!file)return;
 try {
  if(file.size>1600)throw Error("Paste a shorter excerpt (up to 1,600 UTF-8 bytes).");
  el("note").value=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
  el("noteStatus").textContent="Loaded. Select Include to use this note.";
 } catch(e){el("noteStatus").textContent=e.message;}
};
el("lookup").onclick=async()=>{
 const name=el("symbol").value.trim();
 el("sourceMatches").replaceChildren();el("lookup").disabled=true;
 try{
  const data=await getJSON("/api/source?symbol="+encodeURIComponent(name));
  el("sourceStatus").textContent=data.matches.length?"Select an excerpt to preview.":"No matching function in the indexed Python modules.";
  for(const item of data.matches){
   const button=document.createElement("button");
   button.type="button";button.textContent=item.label;
   button.onclick=()=>{
    el("note").value=item.reference;el("notePanel").open=true;el("useNote").checked=true;
    el("noteStatus").textContent="Selected source excerpt. Review before sending.";
   };
   el("sourceMatches").append(button);
  }
 }catch(e){el("sourceStatus").textContent=e.message;}
 finally{el("lookup").disabled=false;}
};
let conversationId;
try{
 const saved=sessionStorage.getItem(storageKey);
 if(/^[0-9a-f]{32}$/.test(saved||""))conversationId=saved;
}catch{}
function selectConversation(id){
 conversationId=id;
 try{
  if(id)sessionStorage.setItem(storageKey,id);
  else sessionStorage.removeItem(storageKey);
 }catch{}
}
el("newChat").addEventListener("click",()=>{
 selectConversation(undefined);
 el("answer").textContent="";
 el("message").value="";
 el("chatStatus").textContent="New conversation.";
});
async function getJSON(path){
 const response=await fetch(path,{cache:"no-store"});
 if(!response.ok)throw Error("HTTP "+response.status);
 return response.json();
}
let checking=false;
let sending=false;
let aiReady=false;
let activeProvider=null;
let retry;
async function refreshHealth(){
 if(checking)return;
 checking=true;
 clearTimeout(retry);
 try{
  const health=await getJSON("/api/health");
  el("health").textContent="Backend: "+health.status+
    " | "+(health.provider==="local"?"On-device model · zero OpenAI usage":health.provider)+" | AI: "+(health.ai_enabled?"enabled":"disabled");
  activeProvider=["local","groq","openai"].includes(health.provider)?health.provider:null;
  el("localOptions").hidden=health.provider!=="local";
  aiReady=health.ai_configured===true && activeProvider!==null;
  el("send").disabled=sending||!aiReady;
  if(!sending)el("chatStatus").textContent=({
    configured_not_tested:"Model configured. Send a message to check inference.",
    ai_disabled:"AI is disabled in Thread Workstation.",
    credential_missing:"The selected provider needs a credential in Thread Workstation.",
    model_missing:"The selected model needs configuration in Thread Workstation.",
    invalid_provider:"The configured AI provider is unsupported."
  }[health.ai_reason] || "Model status unavailable.");
 }catch(e){
  aiReady=false;
  activeProvider=null;
  el("health").textContent="Backend unavailable: "+e.message;
  el("send").disabled=true;
  if(!sending)el("chatStatus").textContent="Connection lost. Retrying in 5 seconds.";
  retry=setTimeout(refreshHealth,5000);
 }finally{
  checking=false;
 }
}
function workstationStatusContext(){
 const allowedLocal=/^Local: (?:no verified check yet|check needs attention|[0-3] of 3 checks passed|[0-3] of 3 passed · Paused or pausing|checking (?:Runtime|Storage and CPU|Receipt integrity)|Resume to check (?:Runtime|Storage and CPU|Receipt integrity))$/u;
 const allowedBridge=/^Bridge: (?:no fresh update|No jobs in this feed|(?:[1-9]|1[0-9]|20) (?:running|queued|blocked|failed|completed)(?: · (?:[1-9]|1[0-9]|20) (?:running|queued|blocked|failed|completed)){0,4})$/u;
 const local=el("threadBuddyLocalSummary")?.textContent||"";
 const bridge=el("threadBuddyBridgeSummary")?.textContent||"";
 return "Workstation status from the last screen update, read-only:\n"+
  (allowedLocal.test(local)?local:"Local: no verified check yet")+"\n"+
  (allowedBridge.test(bridge)?bridge:"Bridge: no fresh update")+"\n"+
  "A local check does not verify a bridge ping. Do not claim to start work or send notifications.";
}
let threadReplyPoseData=null,threadReplyPoseDecoded=null,threadReplyPoseActive=null,threadReplyPoseSerial=0;
function installThreadReplyPoseFrames(frames){
 if(!Array.isArray(frames)||frames.length!==2||!frames.every(value=>typeof value==="string"&&
    value.length<=18000&&/^[A-Za-z0-9+/]+={0,2}$/.test(value)))return;
 threadReplyPoseData=frames.slice();
 threadReplyPoseDecoded=null;
}
function updateThreadReplyPose(character,phase){
 const serial=++threadReplyPoseSerial;
 if(threadReplyPoseActive){
  for(const timer of threadReplyPoseActive.timers)clearTimeout(timer);
  threadReplyPoseActive.sprite.removeAttribute("data-reply-acting");
  threadReplyPoseActive.canvas.remove();
  threadReplyPoseActive=null;
 }
 if(document.documentElement?.dataset.threadMascotMotion==="off"||phase!=="reply"||!character?.hasAttribute("data-linked-sprite")||!threadReplyPoseData||
    typeof createImageBitmap!=="function"||typeof matchMedia!=="function"||
    matchMedia("(prefers-reduced-motion: reduce)").matches)return;
 const sprite=character.querySelector(".thread-buddy-sprite");
 if(!sprite)return;
 threadReplyPoseDecoded??=Promise.all(threadReplyPoseData.map(value=>
  createImageBitmap(new Blob([Uint8Array.from(atob(value),c=>c.charCodeAt(0))],{type:"image/webp"}))
 )).then(list=>list.every(frame=>frame.width===160&&frame.height===160)?list:null).catch(()=>null);
 void threadReplyPoseDecoded.then(frames=>{
  if(!frames||serial!==threadReplyPoseSerial||!sprite.isConnected||
     matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const canvas=document.createElement("canvas");canvas.width=160;canvas.height=160;
  canvas.className="thread-reply-pose";canvas.setAttribute("aria-hidden","true");
  const context=canvas.getContext("2d");if(!context)return;
  const draw=(index)=>{
   context.clearRect(0,0,160,160);context.drawImage(frames[index],0,0);
   canvas.dataset.pose=index?"nod":"neutral";
  };
  draw(0);sprite.append(canvas);sprite.setAttribute("data-reply-acting","");
  const scene={sprite,canvas,timers:[]};threadReplyPoseActive=scene;
  scene.timers.push(setTimeout(()=>draw(1),110),setTimeout(()=>draw(0),455),setTimeout(()=>{
   if(threadReplyPoseActive!==scene)return;
   sprite.removeAttribute("data-reply-acting");canvas.remove();threadReplyPoseActive=null;
  },635));
 });
}
function createThreadPromptTracker(panel, character){
 let waiting=0,replies=0,errors=0,sequence=0,current=null,motionTimer;
 function show(phase){
  if(panel)panel.textContent="This tab: "+waiting+" waiting · "+replies+" replies · "+errors+" errors";
  clearTimeout(motionTimer);
  if(typeof updateThreadReplyPose==="function")updateThreadReplyPose(character,phase);
  if(!character)return;
  if(typeof matchMedia==="function"&&matchMedia("(prefers-reduced-motion: reduce)").matches){
   delete character.dataset.promptPhase;
   return;
  }
  character.dataset.promptPhase=phase;
  if(phase!=="waiting")motionTimer=setTimeout(()=>{
   if(character.dataset.promptPhase===phase)delete character.dataset.promptPhase;
  },850);
 }
 return {
  begin(){
   if(current!==null)return null;
   current=++sequence;
   waiting=1;
   show("waiting");
   return current;
  },
  finish(id,outcome){
   if(id===null||current!==id)return;
   current=null;
   waiting=0;
   if(outcome==="reply") replies++; else errors++;
   show(outcome==="reply"?"reply":"error");
  }
 };
}
const threadPromptTracker=createThreadPromptTracker(el("threadPromptTicker"),el("threadBuddy"));
el("send").addEventListener("click",async()=>{
 const message=el("message").value.trim();
 if(!message||sending||!aiReady||!activeProvider)return;
 sending=true;
 el("send").disabled=true;
 el("newChat").disabled=true;
 el("chatStatus").textContent="Waiting for AI response...";
 let promptTurn=null;
 try{
  const body={message,conversation_id:conversationId,expected_provider:activeProvider};
  if(!el("localOptions").hidden){
   const note=el("useNote").checked?el("note").value:"";
   const status=el("includeWorkstationStatus")?.checked?workstationStatusContext():"";
   const reference=[note,status].filter(Boolean).join("\n\n");
   if(noteSize(reference)>1600)throw Error("Shorten the project excerpt or uncheck Workstation status.");
   body.local_options={reference,quick:el("quick").checked};
  }
  promptTurn=threadPromptTracker.begin();
  const response=await fetch("/api/chat",{
   method:"POST",
   headers:{"Content-Type":"application/json","X-Odin-Request":"chat"},
   body:JSON.stringify(body)
  });
  const result=await response.json();
  if(!response.ok){
   if(response.status===409){
    aiReady=false;
    refreshHealth();
   }
   if(response.status===404&&conversationId){
    selectConversation(undefined);
    throw Error("Conversation expired. Send again to start a new chat.");
   }
   throw Error(result.error||"Request failed");
  }
  if(typeof result.answer!=="string"||!result.answer.trim())throw Error("No reply was returned.");
  selectConversation(result.conversation_id);
  if(el("includeWorkstationStatus"))el("includeWorkstationStatus").checked=false;
  el("answer").textContent=result.answer;
  el("chatStatus").textContent="Response received · Unverified · "+
   (result.persisted?"Saved":"Not saved")+" · "+(result.elapsed_ms/1000).toFixed(1)+" s";
  threadPromptTracker.finish(promptTurn,"reply");
 }catch(e){
  threadPromptTracker.finish(promptTurn,"error");
  if(e instanceof TypeError){aiReady=false;retry=setTimeout(refreshHealth,1000);}
  el("chatStatus").textContent=e.message;
 }finally{
  el("newChat").disabled=false;
  sending=false;
  el("send").disabled=!aiReady;
 }
});
const THREAD_JOB_STATES = ["running","queued","blocked","failed","completed"];
const THREAD_JOB_LABELS = {running:"Running",queued:"Queued",blocked:"Blocked",failed:"Failed",completed:"Completed"};
const THREAD_JOB_ICONS = {running:"▶️",queued:"⏳",blocked:"⚠️",failed:"❌",completed:"✅"};
function describeThreadFeed(feed){
 if(feed?.state==="stale" && Number.isSafeInteger(feed.observed_at)){
  const checked=new Date(feed.observed_at*1000).toLocaleString();
  return {mood:"stale",status:"⏸️ Updates paused · Live counts unknown",checked:"Last checked "+checked,
          ping:feed.receipt?"History only · Delivery not confirmed.":"No verified ping in the last snapshot.",
          jobs:[],receipt:feed.receipt};
 }
 if(feed?.state!=="fresh") return {mood:"unavailable",status:"⚪ Feed unavailable · Live counts unknown",
   ping:"No current ping evidence. Refresh status to check again.",jobs:[]};
 const counts=feed.counts;
 const checked=new Date(feed.observed_at*1000).toLocaleTimeString();
 const summary=THREAD_JOB_STATES.filter(state=>counts[state]>0)
   .map(state=>counts[state]+" "+state).join(" · ");
 let next="No action shown for this snapshot.";
 if(counts.blocked||counts.failed) next="Open the affected job’s run log if available.";
 else if(counts.running||counts.queued) next="Watch for the next verified update.";
 const ping=feed.receipt?"🔔 Ping receipt saved. Delivery not confirmed.":"No verified ping yet.";
 const mood=["blocked","failed","running","queued","completed"].find(state=>counts[state]>0)||"empty";
 return {mood,status:(THREAD_JOB_ICONS[mood]||"⚪")+" "+(summary||"No jobs in this feed"),checked:"Checked "+checked,
         ping:ping+" "+next,jobs:[...feed.jobs].sort((left,right)=>
           THREAD_JOB_STATES.indexOf(left.state)-THREAD_JOB_STATES.indexOf(right.state)),
         receipt:feed.receipt};
}
function appendThreadRun(target,runId,label){
 if(typeof runId!=="string"||!/^[1-9][0-9]{0,19}$/.test(runId)) return;
 const log=document.createElement("a");
 log.href="https://github.com/shawnfra2013/Thread-Private-Bridge/actions/runs/"+runId;
 log.textContent=label;
 log.target="_blank";
 log.rel="noopener noreferrer";
 target.append(" · ",log);
}
function renderThreadFeed(feed,status,list,ping){
 const view=describeThreadFeed(feed);
 const changed=status.dataset.mood!==view.mood;
 status.dataset.mood=view.mood;
 const compact=el("threadBuddyBridgeSummary");
 if(compact){
  const line=feed?.state==="fresh"?"Bridge: "+view.status.replace(/^\S+ /,""):"Bridge: no fresh update";
  if(compact.textContent!==line)compact.textContent=line;
 }
 if(status.textContent!==view.status) status.textContent=view.status;
 if(changed&&typeof status.animate==="function"&&typeof matchMedia==="function"
    &&!matchMedia("(prefers-reduced-motion: reduce)").matches){
  status.animate([{opacity:.7},{opacity:1}],{duration:200,easing:"ease-out"});
 }
 const meta=el("threadQueueMeta");
 if(meta) meta.textContent=view.checked||"No current check recorded.";
 list.replaceChildren();
 if(ping.textContent!==view.ping) ping.textContent=view.ping;
 if(view.receipt){
  const when=new Date(view.receipt.at*1000).toLocaleString();
  const receipt=document.createElement("li");
  receipt.textContent="Saved receipt "+view.receipt.id+" · "+when;
  appendThreadRun(receipt,view.receipt.run_id,"Receipt run");
  list.append(receipt);
 }
 for(const job of view.jobs){
  const item=document.createElement("li");
  item.textContent=THREAD_JOB_LABELS[job.state]+" · Job "+job.id.slice(0,8);
  appendThreadRun(item,job.run_id,"Run log");
  list.append(item);
 }
}
let refreshingThread = false;
async function refreshThreadJobs(){
 const status=el("threadQueueStatus"), list=el("threadQueueJobs"), ping=el("threadPingActivity");
 if(!status||!list||!ping||refreshingThread||document.hidden) return;
 refreshingThread=true;
 try{
  const response=await fetch("/api/thread-status",{
   method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-Odin-Request":"chat"},
   body:"{}",signal:AbortSignal.timeout(4000)
  });
  if(!response.ok) throw Error("Feed unavailable");
  renderThreadFeed(await response.json(),status,list,ping);
 }catch{
  renderThreadFeed(null,status,list,ping);
 }finally{refreshingThread=false;}
}
el("threadQueueRefresh")?.addEventListener("click",refreshThreadJobs);
document.addEventListener("visibilitychange",refreshThreadJobs);
setInterval(refreshThreadJobs,15000);
refreshThreadJobs();

async function refreshTasks(){
 try{
  const tasks=await getJSON("/api/tasks");
  el("tasks").textContent=JSON.stringify(tasks.counts,null,2);
 }catch(e){
  el("tasks").textContent="Task counts unavailable: "+e.message;
 }
}
el("reconnect").addEventListener("click",()=>{refreshHealth();refreshTasks();});
window.addEventListener("online",refreshHealth);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshHealth();});
refreshHealth();
refreshTasks();

async function watchDisconnectTest(){
 const panel=el("disconnectTest");
 if(!panel.open||panel.dataset.watching)return;
 panel.dataset.watching="1";
 try{
  while(panel.open){
   try{
    const r=await getJSON("/api/disconnect-test");
    let text="Waiting for /ping-disconnect-test in the private Odin 2 Device Inbox.";
    if(r.state==="sent")text="Delivered. Attempts: "+r.attempts+". Failed deliveries: "+r.failures+".";
    else if(r.seconds>0)text="Reply saved. Turn Odin 2 Wi-Fi OFF now. Delivery unlocks in "+r.seconds+" seconds.";
    else if(r.failures>0)text="Failed delivery recorded. Turn Wi-Fi ON now.";
    else if(r.id)text="Waiting for the first delivery attempt. Keep Wi-Fi off.";
    el("disconnectStatus").textContent=text+(r.id?" Request "+r.id.slice(-8):"");
   }catch{el("disconnectStatus").textContent="Local status unavailable. Keep Wi-Fi on or restore it.";}
   await new Promise(resolve=>setTimeout(resolve,1000));
  }
 }finally{delete panel.dataset.watching;}
}
el("disconnectTest").addEventListener("toggle",watchDisconnectTest);

let practiceView = 0;
async function showPractice() {
 const view = ++practiceView;
 if (!el("practicePanel").open) return;
 try {
  const followup = el("practiceSeries").value === "followup";
  const book = await getJSON(followup ? "/api/practice-followup" : "/api/practice");
  if (view !== practiceView) return;
  el("practiceSummary").textContent = (book.passed || 0) + " passed, " + (book.missed || 0) +
    " missed. " + (book.review_skills?.length ? "Review repeated errors in " + book.review_skills.join(", ") :
    "Keep current weights.");
  el("practiceNotes").replaceChildren(...book.notes.map(note => {
   const item = document.createElement("li");
   const grade = note.reviewed_state === "pass" && note.state === "miss" ? "Pass after capitalization review" : note.state;
   item.textContent = [note.question, grade, note.answer === undefined ? "" : "Answer: " + note.answer,
     note.expected === undefined ? "" : "Expected: " + note.expected, grade === note.state ? note.note : "Meaning matches the action key."].filter(Boolean).join(" · ");
   return item;
  }));
 } catch { el("practiceSummary").textContent = "Practice notebook unavailable."; }
}
el("practicePanel").addEventListener("toggle", showPractice);
el("practiceSeries").addEventListener("change", showPractice);

(() => {
 const watch = document.getElementById("threadBuildWatch");
 if (!watch) return;
 const node = id => document.getElementById(id);
 const form = node("threadBuildForm"), input = node("threadBuildId");
 const stop = node("threadBuildStop"), state = node("threadBuildState"), log = node("threadBuildLog");
 let generation = 0, timer, controller, lastPhase;
 const names = {queued:"Queued", pending:"Pending", requested:"Requested", waiting:"Waiting", in_progress:"Running"};
 function settle(text) {
  generation++; clearTimeout(timer); controller?.abort(); stop.hidden = true;
  watch.removeAttribute("data-build-state");
  state.textContent = text;
 }
 async function read(id, turn, remaining) {
  const cutoff = new AbortController(); controller = cutoff;
  const deadline = setTimeout(() => cutoff.abort(), 6500);
  try {
   const response = await fetch("/api/thread-build", {
    method:"POST", cache:"no-store", signal:cutoff.signal,
    headers:{"Content-Type":"application/json","X-Odin-Request":"chat"},
    body:JSON.stringify({run_id:id})
   });
   if (turn !== generation) return;
   if (response.status === 429 && remaining > 1) {
    state.textContent = "Waiting to check GitHub. No current run state confirmed.";
    watch.removeAttribute("data-build-state");
    timer = setTimeout(() => read(id, turn, remaining - 1), 6500);
    return;
   }
   if (!response.ok) throw Error("No verified public run. The run may be missing, private, or GitHub unavailable.");
   const job = await response.json();
   if (turn !== generation) return;
   if (job.run_id !== id || !/^[a-f0-9]{40}$/.test(job.revision) || !Number.isSafeInteger(job.attempt)) {
    throw Error("GitHub run evidence did not match.");
   }
   const stamp = new Date().toLocaleTimeString();
   const suffix = " · Attempt " + job.attempt + " · Checked " + stamp;
   log.href = "https://github.com/shawnfra2013/Thread/actions/runs/" + id;
   log.hidden = false;
   if (job.status === "completed") {
    const observed = lastPhase !== undefined;
    settle("Finished: " + job.conclusion.replaceAll("_"," ") + suffix);
    if (observed && job.conclusion === "success") watch.dataset.buildState = "success";
    else if (observed && ["failure","timed_out","startup_failure"].includes(job.conclusion)) watch.dataset.buildState = "failure";
    return;
   }
   if (!Object.hasOwn(names, job.status)) throw Error("GitHub did not report a recognized run state.");
   if (remaining <= 1) {
    settle("Watch ended. Last confirmed: " + names[job.status] + suffix);
    return;
   }
   const phase = job.status === "in_progress" ? "in_progress" : "waiting";
   if (lastPhase !== phase || phase === "in_progress") watch.dataset.buildState = phase;
   lastPhase = phase;
   state.textContent = names[job.status] + suffix;
   timer = setTimeout(() => read(id, turn, remaining - 1), 6500);
  } catch (error) {
   if (turn === generation) settle(error.name === "AbortError" ? "GitHub check timed out. No current state confirmed." : error.message);
  } finally { clearTimeout(deadline); }
 }
 form.addEventListener("submit", event => {
  event.preventDefault();
  const id = input.value.trim();
  if (!/^[1-9][0-9]{0,17}$/.test(id)) return settle("Enter a numeric Thread run ID.");
  settle("Checking GitHub…");
  lastPhase = undefined;
  log.hidden = true;
  stop.hidden = false;
  read(id, generation, 28);
 });
 stop.addEventListener("click", () => settle("Watch stopped. Use the log for the latest status."));
})();
