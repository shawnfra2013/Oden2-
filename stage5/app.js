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
let shownTurns=[];
let historyLoading=false;
let recentVersion=0;
let hasOlder=false;
function historyStatus(extra=""){
 el("historyStatus").textContent=extra||(hasOlder?"Showing the latest 50 completed turns.":"");
}
function syncComposer(){
 el("newChat").disabled=sending||historyLoading;
 el("savedChats").disabled=sending||historyLoading||el("savedChats").options.length<=1;
 el("send").disabled=sending||historyLoading||!aiReady;
}
function paintTurns(turns){
 document.dispatchEvent(new Event("odin-chat-paint"));
 const older=turns.slice(0,-2).map(turn=>{
  const bubble=document.createElement(turn.role==="user"?"div":"pre");
  bubble.className=turn.role==="user"?"user-message":"assistant-message";
  bubble.textContent=turn.content;
  if(turn.role==="user")return bubble;
  const reply=document.createElement("div");
  const actions=el("latestReplyActions").cloneNode(true);
  actions.removeAttribute("id");
  actions.hidden=false;
  for(const button of actions.querySelectorAll("button")){
   button.setAttribute("aria-pressed","false");
   if(button.dataset.replyAction==="read"){
    button.textContent="Read aloud";
    button.setAttribute("aria-label","Read response with Heart");
   }else button.removeAttribute("aria-pressed");
  }
  actions.querySelector(".reply-status").textContent="";
  reply.append(bubble,actions);
  return reply;
 });
 el("historyMessages").replaceChildren(...older);
 el("sentMessage").textContent=turns.at(-2)?.content||"";
 el("sentMessage").hidden=turns.length===0;
 el("answer").textContent=turns.at(-1)?.content||"";
 el("latestReplyActions").hidden=!el("answer").textContent.trim();
 el("chatThread").scrollTop=el("chatThread").scrollHeight;
}
async function readHistory(body){
 const response=await fetch("/api/chat-history",{
  method:"POST",cache:"no-store",
  headers:{"Content-Type":"application/json","X-Odin-Request":"chat"},
  body:JSON.stringify(body)
 });
 if(!response.ok){
  const error=Error("Saved chats unavailable.");
  error.status=response.status;
  throw error;
 }
 return response.json();
}
async function refreshChats(){
 const version=++recentVersion;
 try{
  const result=await readHistory({});
  if(version!==recentVersion)return;
  const current=new Option("Recent chats…","");
  current.disabled=true;
  el("savedChats").replaceChildren(current,...result.conversations.map(chat=>
   new Option(chat.title.replace(/\s+/g," ").trim()||"Saved conversation",chat.id)));
  el("savedChats").value=conversationId||"";
  if(el("savedChats").selectedIndex<0)el("savedChats").value="";
 }catch{
  if(version===recentVersion)historyStatus("Saved chats unavailable.");
 }finally{syncComposer();}
}
async function restoreChat(id){
 if(sending||historyLoading||!id)return;
 historyLoading=true;
 syncComposer();
 historyStatus("Loading conversation…");
 try{
  const data=await readHistory({conversation_id:id});
  selectConversation(id);
  shownTurns=data.messages;
  hasOlder=data.has_older;
  paintTurns(shownTurns);
  historyStatus();
 }catch(error){
  if(error.status===404&&id===conversationId&&shownTurns.length===0)selectConversation(undefined);
  historyStatus(error.status===404?"Conversation not found.":"Saved conversation unavailable.");
 }finally{
  el("savedChats").value=conversationId||"";
  if(el("savedChats").selectedIndex<0)el("savedChats").value="";
  historyLoading=false;
  syncComposer();
 }
}
el("savedChats").addEventListener("change",()=>restoreChat(el("savedChats").value));
el("newChat").addEventListener("click",()=>{
 selectConversation(undefined);
 shownTurns=[];
 hasOlder=false;
 paintTurns(shownTurns);
 el("message").value="";
 el("savedChats").value="";
 historyStatus();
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
  window.dispatchEvent(new CustomEvent("odin-readiness-feature",{detail:health.readiness_enabled===true}));
  el("health").textContent="Backend: "+health.status+
    " | "+(health.provider==="local"?"On-device model · zero OpenAI usage":health.provider)+" | AI: "+(health.ai_enabled?"enabled":"disabled");
  activeProvider=["local","groq","openai"].includes(health.provider)?health.provider:null;
  el("localOptions").hidden=health.provider!=="local";
  aiReady=health.ai_configured===true && activeProvider!==null;
  syncComposer();
  if(!sending)el("chatStatus").textContent=({
    configured_not_tested:"Model configured. Send a message to check inference.",
    ai_disabled:"AI is disabled on Odin.",
    credential_missing:"The selected provider needs a credential on Odin.",
    model_missing:"The selected model needs configuration on Odin.",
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
el("message").addEventListener("keydown",event=>{
 if(event.key!=="Enter"||event.shiftKey||event.ctrlKey||event.altKey||event.metaKey||event.isComposing)return;
 event.preventDefault();
 if(!event.repeat&&!el("send").disabled)el("send").click();
});
el("send").addEventListener("click",async()=>{
 const draft=el("message").value;
 const message=draft.trim();
 if(!message||sending||historyLoading||!aiReady||!activeProvider)return;
 sending=true;
 syncComposer();
 el("chatStatus").textContent="Waiting for AI response...";
 try{
  const body={message,conversation_id:conversationId,expected_provider:activeProvider};
  if(!el("localOptions").hidden){
   const reference=el("useNote").checked?el("note").value:"";
   if(noteSize(reference)>1600)throw Error("Shorten the project excerpt.");
   body.local_options={reference,quick:el("quick").checked};
  }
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
    shownTurns=[];
    hasOlder=false;
    paintTurns(shownTurns);
    refreshChats();
    throw Error("Conversation expired. Send again to start a new chat.");
   }
   throw Error(result.error||"Request failed");
  }
  selectConversation(result.conversation_id);
  shownTurns.push({role:"user",content:message},{role:"assistant",content:result.answer});
  if(shownTurns.length>100){shownTurns=shownTurns.slice(-100);hasOlder=true;historyStatus();}
  paintTurns(shownTurns);
  if(el("message").value===draft)el("message").value="";
  if(result.persisted)refreshChats();
  el("chatStatus").textContent=(result.verification==="workstation_report" ?
   "Workstation report · " : "Response received · Unverified · ")+
   (result.persisted?"Saved":"Not saved")+" · "+(result.elapsed_ms/1000).toFixed(1)+" s";
 }catch(e){
  if(e instanceof TypeError){aiReady=false;retry=setTimeout(refreshHealth,1000);}
  el("chatStatus").textContent=e.message;
 }finally{
  sending=false;
  syncComposer();
 }
});
const queueFields={
 pending:"taskPending",running:"taskRunning",failed:"taskFailed",unverified:"taskUnverified",
 proposal_ready:"taskProposalReady",other:"taskOther",complete:"taskComplete"
};
function renderTaskCounts(counts){
 const valid=counts&&Object.keys(queueFields).every(key=>Number.isSafeInteger(counts[key])&&counts[key]>=0);
 el("tasks").hidden=!valid;
 el("tasksStatus").textContent=valid?"":"Task counts unavailable.";
 if(!valid)return;
 Object.entries(queueFields).forEach(([key,id])=>{el(id).textContent=String(counts[key]);});
 el("taskFailedRow").hidden=counts.failed===0;
 el("taskUnverifiedRow").hidden=counts.unverified===0;
 el("taskOtherRow").hidden=counts.other===0;
 const attention=counts.failed>0||counts.unverified>0||counts.other>0;
 const proposals=counts.proposal_ready>0;
 el("taskAttention").hidden=!attention;
 el("taskProposal").hidden=!proposals;
 el("taskSecondary").hidden=!attention&&!proposals;
}
let queueRefresh=0;
async function refreshTasks(){
 const refresh=++queueRefresh;
 try{
  const tasks=await getJSON("/api/tasks");
  if(refresh===queueRefresh)renderTaskCounts(tasks.counts);
 }catch{
  if(refresh===queueRefresh)renderTaskCounts(null);
 }
}
el("reconnect").addEventListener("click",()=>{
 refreshHealth();refreshTasks();refreshChats();
 if(!el("message").value)restoreChat(conversationId);
});
window.addEventListener("online",refreshHealth);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshHealth();});
restoreChat(conversationId).then(refreshChats);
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
    let text="Waiting for /ping-disconnect-test in the private Odin Device Inbox.";
    if(r.state==="sent")text="Delivered. Attempts: "+r.attempts+". Failed deliveries: "+r.failures+".";
    else if(r.seconds>0)text="Reply saved. Turn Odin Wi-Fi OFF now. Delivery unlocks in "+r.seconds+" seconds.";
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
