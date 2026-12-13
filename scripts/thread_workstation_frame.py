"""Pure patch for the Samsung chat-first overlay, not the classic index."""
import argparse
import re
from pathlib import Path

CSS = "\n/* Thread framed Workstation overlay */\nhtml:has(>body.thread-framed){height:100%;overflow:hidden}\nbody.thread-framed{height:100vh;height:100dvh;display:grid;grid-template-rows:auto minmax(0,1fr);overflow:hidden}\n.thread-framed .workspace,.thread-framed .chat{min-height:0;overflow:hidden}\n.thread-framed .chat-thread{min-height:0;overflow:auto;overscroll-behavior:contain}\n.thread-framed .compose-area{min-width:0;max-height:min(36dvh,18rem);overflow:auto;overscroll-behavior:contain}\n.thread-framed :is(.session-sidebar,.activity-sidebar){min-height:0;overflow:auto;overscroll-behavior:contain}\n.thread-progress{padding:.55rem .65rem;margin:0 0 .55rem;border:1px solid var(--line);border-radius:.65rem;font-size:.82rem}\n.thread-progress[hidden]{display:none}\n.thread-progress label{display:flex;justify-content:space-between;gap:.4rem;align-items:baseline;flex-wrap:wrap}\n.thread-progress progress{display:block;width:100%;height:.45rem;margin-top:.25rem;accent-color:var(--accent)}\n@media(max-width:820px){\n .thread-framed .workspace{grid-template-rows:auto minmax(0,1fr) minmax(2.75rem,min(22dvh,9rem))}\n .thread-framed .session-sidebar{max-height:12dvh}\n .thread-framed .activity-sidebar{padding:.4rem .7rem}\n .thread-framed .activity-sidebar .sidebar-title{display:none}\n .thread-framed .thread-progress{margin-bottom:.4rem}\n}\n@media(max-height:550px) and (max-width:820px){\n .thread-framed .workspace{grid-template-rows:auto minmax(0,1fr) minmax(2.5rem,16dvh)}\n .thread-framed .compose-area{max-height:35dvh}\n}\n\n.thread-framed .chat{grid-template-rows:auto minmax(0,1fr) auto}\n.thread-buddy{overflow:auto;max-height:clamp(7.125rem,23dvh,9rem);padding:.1rem max(.7rem,calc((100% - 760px)/2));min-width:0}\n.thread-buddy summary{display:inline-grid;place-items:center;min-width:44px;min-height:44px;list-style:none;cursor:pointer;border-radius:.6rem}\n.thread-buddy summary::-webkit-details-marker{display:none}\n.thread-buddy summary:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}\n.thread-buddy-details{display:flex;align-items:baseline;flex-wrap:wrap;gap:.2rem .55rem;padding:0 .3rem .3rem;font-size:.78rem;color:var(--ink)}\n.thread-buddy-details a{color:inherit;text-decoration:underline}\n@media(prefers-reduced-motion:no-preference){\n .thread-buddy summary:hover svg,.thread-buddy[open] summary svg{animation:thread-buddy-nod .32s ease-out 1}\n @keyframes thread-buddy-nod{40%{transform:translateY(-2px) rotate(-3deg)}}\n}\n\n.thread-buddy summary{position:relative;isolation:isolate}\n.thread-buddy summary::before{content:\"\";position:absolute;inset:.2rem .3rem;border:2px solid transparent;border-radius:50%;pointer-events:none}\n@media(prefers-reduced-motion:no-preference){\n .thread-buddy[data-mood=\"checking\"] summary::before{animation:thread-portal .5s ease-out 1}\n .thread-buddy[data-mood=\"blocked\"] .thread-morty{transform-origin:50px 27px;animation:thread-nervous .43s ease-out 1}\n .thread-buddy[data-mood=\"slow\"] .thread-rick{transform-origin:21px 26px;animation:thread-wobble .48s ease-out 1}\n @keyframes thread-portal{20%{border-color:#74e7ab;opacity:.9;transform:scale(.72)}\n  85%{border-color:#63af91;opacity:0;transform:scale(1)}}\n @keyframes thread-nervous{25%,65%{transform:translateX(-1.2px)}47%,82%{transform:translateX(1px)}}\n @keyframes thread-wobble{25%{transform:rotate(-7deg)}65%{transform:rotate(6deg)}}\n}\n\n.thread-drool{opacity:0}\n.thread-buddy[data-mood=\"slow\"] .thread-drool{opacity:1}\n.thread-buddy{text-align:center}\n.thread-buddy-details{justify-content:center}\n.thread-buddy-names{font-size:.72rem;line-height:1.15;color:var(--ink)}\n\n.thread-buddy-sprite{position:relative;display:block;width:104px;height:88px;background:none}\n.thread-buddy-sprite::before,.thread-buddy-sprite::after{content:\"\";position:absolute;inset:0;background:var(--thread-sprite) center/contain no-repeat}\n.thread-buddy-sprite::before{clip-path:inset(0 45% 0 0);transform-origin:30% 68%}\n.thread-buddy-sprite::after{clip-path:inset(0 0 0 55%);transform-origin:77% 68%}\n.thread-buddy-sprite .thread-drool{position:absolute;left:35%;top:54%;width:4px;height:10px;border-radius:4px;background:#85dbab;z-index:1}\n@media(prefers-reduced-motion:no-preference){\n .thread-buddy[data-mood=\"blocked\"] .thread-buddy-sprite::after{animation:thread-nervous .43s ease-out 1}\n .thread-buddy[data-mood=\"slow\"] .thread-buddy-sprite::before{animation:thread-wobble .48s ease-out 1}\n}\n"
MARKUP = " <div id=\"threadReadinessProgress\" class=\"thread-progress\" hidden>\n  <label for=\"threadReadinessBar\"><strong>Local readiness</strong><span id=\"threadReadinessCount\"></span></label>\n  <progress id=\"threadReadinessBar\" max=\"3\" value=\"0\"></progress>\n </div>"
BUDDY = " <details class=\"thread-buddy\" id=\"threadBuddy\">\n  <summary title=\"Rick and Morty · Thread status\" aria-label=\"Rick and Morty: Thread status\">\n   <svg aria-hidden=\"true\" viewBox=\"0 0 64 44\" width=\"44\" height=\"34\" fill=\"none\">\n    <g class=\"thread-rick\">\n    <path d=\"M5 22 2 12l8 2L9 5l8 5 5-8 4 8 7-4v9l5 1-5 8z\" fill=\"#a3e0f5\" stroke=\"#253247\" stroke-width=\"1.8\" stroke-linejoin=\"round\"/>\n    <path d=\"M9 22c0-8 5-12 12-12s12 6 12 14-5 14-12 14-12-7-12-16Z\" fill=\"#efcfad\" stroke=\"#453c4a\" stroke-width=\"1.5\"/>\n    <path d=\"M13 21c4-2 13-2 16 0\" stroke=\"#79b8d6\" stroke-width=\"2.1\" stroke-linecap=\"round\"/>\n    <ellipse cx=\"17\" cy=\"25\" rx=\"3.3\" ry=\"2.8\" fill=\"#fff\"/><ellipse cx=\"25\" cy=\"25\" rx=\"3.3\" ry=\"2.8\" fill=\"#fff\"/>\n    <circle cx=\"18\" cy=\"25\" r=\"1\" fill=\"#283146\"/><circle cx=\"26\" cy=\"25\" r=\"1\" fill=\"#283146\"/>\n    <path d=\"M18 32h7M12 40l5-4 4 4 4-4 5 4\" stroke=\"#ebfafc\" stroke-width=\"1.6\" stroke-linecap=\"round\"/>\n    <path class=\"thread-drool\" d=\"M24 32q2 1 2 4t2 1\" stroke=\"#80df9d\" stroke-width=\"1.5\" stroke-linecap=\"round\"/>\n    </g><g class=\"thread-morty\">\n    <path d=\"M36 24c0-10 6-15 14-15 8 0 12 6 12 14l-5 12-17-2Z\" fill=\"#915b48\" stroke=\"#43374a\" stroke-width=\"1.5\"/>\n    <path d=\"M39 23c0-6 4-9 10-9 7 0 10 4 10 11 0 8-4 13-10 13s-10-6-10-15Z\" fill=\"#f0ccab\" stroke=\"#614754\" stroke-width=\"1.3\"/>\n    <ellipse cx=\"46\" cy=\"25\" rx=\"3.2\" ry=\"3.4\" fill=\"#fff\"/><ellipse cx=\"54\" cy=\"25\" rx=\"3.2\" ry=\"3.4\" fill=\"#fff\"/>\n    <circle cx=\"47\" cy=\"25\" r=\"1\" fill=\"#283146\"/><circle cx=\"55\" cy=\"25\" r=\"1\" fill=\"#283146\"/>\n    <path d=\"M47 33q3-3 6 0\" stroke=\"#5e444e\" stroke-width=\"1.4\" stroke-linecap=\"round\"/>\n    <path d=\"M42 42l4-4h8l5 4\" stroke=\"#f7db65\" stroke-width=\"2\" stroke-linecap=\"round\"/>\n    </g>\n   </svg>\n  </summary>\n  <div class=\"thread-buddy-details\">\n   <strong>Thread status</strong>\n   <span id=\"threadBuddyReadiness\">No verified local readiness progress yet.</span>\n   <a href=\"#readinessCard\">See local readiness</a>\n  </div>\n </details>"
HANDLER = " function readinessReaction(s, labels){\n  if(!s||s.state===\"idle\") return {beat:\"quiet\",text:\"Nado: No local check running.\"};\n  const passed=s.receipts.filter(r=>r.state===\"passed\").length;\n  if(s.state===\"failed\"||s.state===\"recovery_required\")\n   return {beat:\"blocked\",text:\"Tato: Uh, that hit a snag. \"+passed+\" of 3 passed.\"};\n  if(s.expired_claim) return {beat:\"waiting\",text:\"Nado: The previous check timed out. No new result.\"};\n  if(s.state===\"step_claimed\"&&s.dispatcher===\"active\"){\n   const step=Object.hasOwn(labels,s.current_step)?labels[s.current_step]:\"the next step\";\n   return {beat:\"active\",text:\"Tato: Okay, checking \"+step+\".\"};\n  }\n  if(s.state===\"complete\"&&passed===3) return {beat:\"done\",text:\"Nado: Three of three passed.\"};\n  if(s.state===\"paused\"||s.state===\"pause_pending\") return {beat:\"waiting\",text:\"Nado: \"+passed+\" of 3 passed. \"+(s.state===\"paused\"?\"Paused.\":\"Pausing.\")};\n  return {beat:\"quiet\",text:\"Nado: \"+passed+\" of 3 passed. No new result yet.\"};\n }\n" + " function showFramedProgress(s){\n  const box=node(\"threadReadinessProgress\"), bar=node(\"threadReadinessBar\"), count=node(\"threadReadinessCount\");\n  if(!box||!bar||!count)return;\n  const show=!!s&&s.state!==\"idle\";\n  const buddy=node(\"threadBuddyReadiness\"), character=node(\"threadBuddy\");\n  const mood=!s?\"idle\":s.state===\"failed\"||s.state===\"recovery_required\"?\"blocked\":\n   s.expired_claim||s.state===\"step_claimed\"&&s.dispatcher!==\"active\"?\"slow\":\n   s.state===\"step_claimed\"&&s.dispatcher===\"active\"?\"checking\":\"idle\";\n  if(character&&character.dataset.mood!==mood)character.dataset.mood=mood;\n  const bubble=node(\"threadBuddyBubble\");\n  if(bubble&&character){\n   const reaction=readinessReaction(s,labels);\n   if(character.dataset.beat!==reaction.beat)character.dataset.beat=reaction.beat;\n   if(bubble.textContent!==reaction.text)bubble.textContent=reaction.text;\n  }\n  const compact=node(\"threadBuddyLocalSummary\");\n  if(compact){\n   const next=s&&Object.hasOwn(labels,s.next_step||\"\")?labels[s.next_step]:null;\n   const passed=s?s.receipts.filter(r=>r.state===\"passed\").length:0;\n   let line=\"Local: no verified check yet\";\n   if(s&&s.state!==\"idle\"){\n    if(s.state===\"step_claimed\"&&s.dispatcher===\"active\"&&Object.hasOwn(labels,s.current_step||\"\"))\n     line=\"Local: checking \"+labels[s.current_step];\n    else if(s.state===\"complete\"&&passed===3) line=\"Local: 3 of 3 checks passed\";\n    else if(s.state===\"failed\"||s.state===\"recovery_required\") line=\"Local: check needs attention\";\n    else if(s.state===\"paused\"||s.state===\"pause_pending\") line=\"Local: \"+passed+\" of 3 passed · Paused or pausing\";\n    else if(next&&s.state===\"pending\"&&s.dispatcher!==\"active\")line=\"Local: Resume to check \"+next;\n    else line=\"Local: \"+passed+\" of 3 checks passed\";\n   }\n   if(compact.textContent!==line)compact.textContent=line;\n  }\n  box.hidden=!show;\n  if(!show){bar.removeAttribute(\"value\");count.textContent=\"\";if(buddy)buddy.textContent=\"No verified local readiness progress yet.\";return;}\n  const passed=s.receipts.filter(r=>r.state===\"passed\").length;\n  bar.value=passed;\n  count.textContent=passed+\" of 3 verified\"+(s.state===\"failed\"?\" · Failed\":\n   s.state===\"paused\"?\" · Paused\":s.state===\"recovery_required\"?\" · Recovery needed\":\"\");\n  if(buddy){\n   const next=Object.hasOwn(labels,s.next_step||\"\")?\" · Next: \"+labels[s.next_step]:\"\";\n   buddy.textContent=(mood===\"slow\"?\"Still waiting\":names[s.state])+\" · \"+count.textContent+next;\n  }\n }\n"


ZOOM_CSS = "\n.thread-buddy-enlarge,.thread-buddy-zoom{display:none}\n@supports selector(:popover-open){\n .thread-buddy[open] .thread-buddy-enlarge{display:inline-block}\n .thread-buddy-zoom:popover-open{display:grid;justify-items:center;gap:.5rem;padding:.8rem;\n  max-width:calc(100vw - 2rem);max-height:calc(100dvh - 2rem);overflow:auto;\n  color:var(--ink);background:var(--panel,Canvas);border:1px solid var(--line);border-radius:.8rem}\n .thread-buddy-artwork{display:block;width:min(286px,72vw);height:min(254px,60dvh);\n  background:var(--thread-sprite) center/contain no-repeat}\n}\n"
ZOOM_MARKUP = "   <button class=\"thread-buddy-enlarge\" type=\"button\" popovertarget=\"threadBuddyZoom\">View larger</button>\n   <div id=\"threadBuddyZoom\" class=\"thread-buddy-zoom\" popover role=\"dialog\" aria-labelledby=\"threadBuddyZoomTitle\">\n    <strong id=\"threadBuddyZoomTitle\">Nado and Tato</strong>\n    <div class=\"thread-buddy-artwork thread-duo-stage\">\n     <span id=\"threadNadoLayer\" class=\"thread-duo-layer thread-duo-nado\" aria-hidden=\"true\"></span>\n     <span id=\"threadTatoLayer\" class=\"thread-duo-layer thread-duo-tato\" aria-hidden=\"true\"></span>\n     <span id=\"threadNadoFlash\" class=\"thread-duo-flash\" aria-hidden=\"true\"></span>\n     <button id=\"threadNadoAction\" type=\"button\" class=\"thread-duo-nado-action\" aria-label=\"Rouse Nado\">Nado</button>\n    </div>\n    <p class=\"thread-buddy-bubble\" id=\"threadBuddyBubble\" role=\"status\">Nado: No local check running.</p>\n    <button type=\"button\" popovertarget=\"threadBuddyZoom\" popovertargetaction=\"hide\">Close</button>\n   </div>\n"


CLICK_ART_CSS = "\n.thread-buddy-artwork.thread-duo-stage{position:relative;isolation:isolate;\n background:radial-gradient(ellipse closest-side,#a3b9dc5c,transparent 96%)}\n.thread-duo-layer{position:absolute;inset:0;pointer-events:none;\n background:var(--thread-sprite) center/contain no-repeat}\n.thread-duo-nado{clip-path:inset(0 45% 0 0);transform-origin:30% 75%}\n.thread-duo-tato{clip-path:inset(0 0 0 55%);transform-origin:77% 78%}\n.thread-duo-flash{position:absolute;left:43%;top:68%;width:.62rem;height:.16rem;border-radius:50%;\n background:#dce7f2;opacity:0;pointer-events:none;transform:rotate(-40deg)}\n.thread-duo-nado-action{position:absolute;bottom:.15rem;left:.15rem;min-height:2.1rem}\n.thread-duo-nado-action:focus-visible{outline:2px solid var(--accent)}\n"
CLICK_ART_JS = " const nadoAction=node(\"threadNadoAction\");\n let nadoWinkActive=false;\n nadoAction?.addEventListener(\"click\",()=>{\n  if((typeof document!==\"undefined\"&&document.documentElement?.dataset.threadMascotMotion===\"off\")||nadoWinkActive||typeof matchMedia!==\"function\"||matchMedia(\"(prefers-reduced-motion: reduce)\").matches) return;\n  const nado=node(\"threadNadoLayer\"),tato=node(\"threadTatoLayer\"),flash=node(\"threadNadoFlash\");\n  if(![nado,tato,flash].every(el=>typeof el?.animate===\"function\")) return;\n  nadoWinkActive=true;\n  const n=nado.animate([{transform:\"none\"},{transform:\"translateX(3px) rotate(3deg)\",offset:.42},{transform:\"none\"}],{duration:360,iterations:1});\n  const f=flash.animate([{opacity:0},{opacity:.95,offset:.35},{opacity:0}],{duration:170,delay:90,iterations:1});\n  const t=tato.animate([{transform:\"none\"},{transform:\"translateX(8px) rotate(5deg)\",offset:.32},{transform:\"none\"}],{duration:230,delay:125,iterations:1});\n  Promise.allSettled([n.finished,f.finished,t.finished]).then(()=>{nadoWinkActive=false;});\n });\n"


PAIRED_MARKUP = "    <div class=\"thread-buddy-artwork thread-duo-stage\">\n     <img id=\"threadDuoNeutral\" class=\"thread-duo-still\" src=\"/thread-duo.webp?frame=11\" alt=\"\" draggable=\"false\">\n     <img id=\"threadDuoFlinch\" class=\"thread-duo-pose\" src=\"/thread-duo-flinch.webp?frame=11\" alt=\"\" draggable=\"false\">\n     <button id=\"threadNadoAction\" type=\"button\" class=\"thread-duo-nado-action\" aria-label=\"Rouse Nado\">Nado</button>\n    </div>\n"
PAIRED_CSS = "\n.thread-duo-still,.thread-duo-pose{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}\n.thread-duo-pose{opacity:0}\n.thread-buddy[data-linked-sprite] .thread-buddy-sprite::before,.thread-buddy[data-linked-sprite] .thread-buddy-sprite::after{animation:none!important}\n" + "\n@media(prefers-reduced-motion:no-preference){\n .thread-buddy[data-linked-sprite][data-beat=\"active\"] .thread-buddy-sprite{animation:thread-pair-working 800ms ease-in-out infinite}\n @keyframes thread-pair-working{50%{transform:translateY(-4px)}}\n}\n"
PAIRED_JS = " let pairedReadinessSeen=false, pairedDoneJob=null;\n function observePairedReadiness(s, character){\n  if(!s||!character?.hasAttribute(\"data-linked-sprite\"))return;\n  const canReact=pairedReadinessSeen;\n  pairedReadinessSeen=true;\n  if(s.state!==\"complete\"||s.receipts.length!==3||!s.receipts.every(r=>r.state===\"passed\")||pairedDoneJob===s.job_id)return;\n  pairedDoneJob=s.job_id;\n  if((typeof document!==\"undefined\"&&document.documentElement?.dataset.threadMascotMotion===\"off\")||!canReact||typeof matchMedia!==\"function\"||matchMedia(\"(prefers-reduced-motion: reduce)\").matches)return;\n  const sprite=character.querySelector(\".thread-buddy-sprite\");\n  if(typeof sprite?.animate!==\"function\")return;\n  sprite.animate([{transform:\"translateY(0)\"},{transform:\"translateY(-5px)\"},{transform:\"translateY(0)\"}],{duration:900,easing:\"ease-out\",iterations:1});\n }\n" + " const nadoAction=node(\"threadNadoAction\");\n let pairedGesture=false;\n nadoAction?.addEventListener(\"click\",()=>{\n  const still=node(\"threadDuoNeutral\"),pose=node(\"threadDuoFlinch\");\n  if((typeof document!==\"undefined\"&&document.documentElement?.dataset.threadMascotMotion===\"off\")||pairedGesture||typeof matchMedia!==\"function\"||matchMedia(\"(prefers-reduced-motion: reduce)\").matches\n   ||!pose?.complete||!pose.naturalWidth||![still,pose].every(el=>typeof el?.animate===\"function\"))return;\n  pairedGesture=true;\n  const a=still.animate([{opacity:0},{opacity:0}],{duration:180,iterations:1});\n  const b=pose.animate([{opacity:1},{opacity:1}],{duration:180,iterations:1});\n  Promise.allSettled([a.finished,b.finished]).then(()=>{pairedGesture=false;});\n });\n"


def once(source, before, after):
    if source.count(before) != 1:
        raise ValueError("Unrecognized Workstation overlay anchor")
    return source.replace(before, after, 1)


def validate_sprite(sprite):
    if (not isinstance(sprite, bytes) or not 30 <= len(sprite) <= 12288
            or sprite[:4] != b"RIFF" or sprite[8:16] != b"WEBPVP8X"
            or not (sprite[20] & 16) or (sprite[20] & 2)
            or int.from_bytes(sprite[24:27], "little") + 1 > 160
            or int.from_bytes(sprite[27:30], "little") + 1 > 160
            or int.from_bytes(sprite[4:8], "little") + 8 != len(sprite)):
        raise ValueError("Expected a small, nonanimated, transparent WebP sprite")


def patch_frame(index, css, readiness, sprite=None, flinch=None):
    if flinch is not None:
        validate_sprite(sprite)
        validate_sprite(flinch)
    if "thread-framed" in index or "thread-framed" in css or "showFramedProgress" in readiness:
        raise ValueError("Frame already applied or partially staged")
    if 'id="chatThread"' not in index or 'id="readinessCard"' not in index:
        raise ValueError("Expected the Samsung chat-first readiness overlay")
    index = once(index, "<body>", '<body class="thread-framed">')
    index = once(index, 'id="readinessCard"', 'id="readinessCard" tabindex="-1"')
    chat_anchor = ' <div class="chat-thread" id="chatThread">'
    buddy = BUDDY
    if sprite is not None:
        validate_sprite(sprite)
        css += '\n.thread-buddy{--thread-sprite:url("/thread-duo.webp?frame=5")}\n'
        buddy = re.sub(r"<svg\b.*?</svg>",
                       '<span class="thread-buddy-sprite" aria-hidden="true"><i class="thread-drool"></i></span>',
                       buddy, count=1, flags=re.DOTALL)
        buddy = buddy.replace("Rick and Morty", "Nado and Tato")
        buddy = once(buddy, '   <a href="#readinessCard">See local readiness</a>\n',
                     '   <a href="#readinessCard">See local readiness</a>\n' + ZOOM_MARKUP)
        css += ZOOM_CSS + "\n.thread-buddy .thread-buddy-sprite{background:radial-gradient(ellipse closest-side,#9fb6d647,transparent 94%)}\n.thread-buddy-artwork{background:var(--thread-sprite) center/contain no-repeat,\n radial-gradient(ellipse closest-side,#a3b9dc5c,transparent 96%) center/100% 100% no-repeat}\n.thread-buddy-bubble{max-width:28ch;margin:0;padding:.36rem .6rem;border-radius:.7rem;\n border:1px solid var(--line);text-align:center;font-size:.85rem}\n@media(prefers-reduced-motion:no-preference){\n .thread-buddy[data-beat=\"active\"] .thread-buddy-sprite::after{animation:tato-ready .28s ease-out 1}\n .thread-buddy[data-beat=\"done\"] .thread-buddy-sprite::before{animation:nado-nod .26s ease-out 1}\n @keyframes tato-ready{45%{transform:translateY(-4px) rotate(3deg)}}\n @keyframes nado-nod{45%{transform:translateY(2px) rotate(-3deg)}}\n}\n"
        buddy = once(buddy, "  </summary>", '   <span class=\"thread-buddy-readout\">\n    <span id=\"threadBuddyLocalSummary\">Local: no verified check yet</span>\n    <span id=\"threadBuddyBridgeSummary\">Bridge: no current update</span>\n   </span>\n  </summary>')
    if flinch is not None:
        buddy = once(buddy, "    <div class=\"thread-buddy-artwork thread-duo-stage\">\n     <span id=\"threadNadoLayer\" class=\"thread-duo-layer thread-duo-nado\" aria-hidden=\"true\"></span>\n     <span id=\"threadTatoLayer\" class=\"thread-duo-layer thread-duo-tato\" aria-hidden=\"true\"></span>\n     <span id=\"threadNadoFlash\" class=\"thread-duo-flash\" aria-hidden=\"true\"></span>\n     <button id=\"threadNadoAction\" type=\"button\" class=\"thread-duo-nado-action\" aria-label=\"Rouse Nado\">Nado</button>\n    </div>\n", PAIRED_MARKUP)
        buddy = once(buddy, 'id="threadBuddy"', 'id="threadBuddy" data-linked-sprite')
    index = once(index, chat_anchor, buddy + "\n" + chat_anchor)
    anchor = ' <div class="sidebar-title">Activity</div>'
    index = once(index, anchor, anchor + "\n" + MARKUP)
    index = once(index, 'href="/style.css"', 'href="/style.css?frame=12"')
    index = once(index, 'src="/readiness.js"', 'src="/readiness.js?frame=5"')
    readiness = once(readiness, " function render(s){", HANDLER + " function render(s){")
    readiness = once(readiness, "  assertSnapshot(s);\n  snapshot=s;",
                     "  assertSnapshot(s);\n  snapshot=s;\n  showFramedProgress(s);")
    readiness = once(readiness, "   snapshot=null;\n   node(\"readinessStatus\")",
                     "   snapshot=null;\n   showFramedProgress(null);\n   node(\"readinessStatus\")")
    readiness = once(readiness, "  if(!enabled){clearTimeout(timer);snapshot=null;buttons();return;}",
                     "  if(!enabled){clearTimeout(timer);snapshot=null;showFramedProgress(null);buttons();return;}")
    if sprite is not None:
        readiness = once(readiness, " function readinessReaction(s, labels){",
                         (PAIRED_JS if flinch is not None else CLICK_ART_JS)
                         + " function readinessReaction(s, labels){")
        css += CLICK_ART_CSS
        if flinch is not None:
            readiness = once(readiness, "   const reaction=readinessReaction(s,labels);",
                             "   observePairedReadiness(s,character);\n   const reaction=readinessReaction(s,labels);")
            css += PAIRED_CSS
    return index, css.rstrip() + "\n" + CSS + "\n.thread-buddy summary{display:inline-flex;align-items:center;max-width:100%;gap:.55rem;text-align:left}\n.thread-buddy .thread-buddy-sprite{width:88px;height:76px;flex:0 0 auto}\n.thread-buddy-readout{display:grid;gap:.12rem;font-size:.75rem;line-height:1.2;min-width:0}\n.thread-buddy-readout strong{font-size:.85rem}\n@media(min-width:900px) and (min-height:680px){.thread-buddy[data-linked-sprite] .thread-buddy-sprite{width:168px;height:144px}}\n", readiness



def patch_sprite_server(server, sprite, flinch=None):
    """Add allowlisted immutable local image routes without changing the CSP."""
    # Reuse sprite validation by checking the WebP header shape in a single helper.
    validate_sprite(sprite)
    if flinch is not None:
        validate_sprite(flinch)
    if '"/thread-duo.webp"' in server or '"/thread-duo-flinch.webp"' in server:
        raise ValueError("Sprite route already staged")
    lines = [line for line in server.splitlines(keepends=True)
             if line.startswith('        elif path in {"/app.js"') and '"/readiness.js"' in line]
    if len(lines) != 1:
        raise ValueError("Unrecognized Workstation static asset route")
    route = ('        elif path == "/thread-duo.webp":\n'
             '            self.send_body(200, bytes.fromhex("' + sprite.hex() + '"), "image/webp")\n')
    if flinch is not None:
        route += ('        elif path == "/thread-duo-flinch.webp":\n'
                  '            self.send_body(200, bytes.fromhex("' + flinch.hex() + '"), "image/webp")\n')
    return once(server, lines[0], route + lines[0])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("candidate", type=Path, help="New directory; existing directories are rejected")
    parser.add_argument("--sprite", type=Path, help="Optional small transparent WebP")
    parser.add_argument("--flinch-sprite", type=Path, help="Optional complete linked-art reaction pose")
    a = parser.parse_args()
    names = ("index.html", "style.css", "readiness.js")
    sprite = None
    if a.sprite:
        with a.sprite.open("rb") as file:
            sprite = file.read(12289)
    flinch = None
    if a.flinch_sprite:
        with a.flinch_sprite.open("rb") as file:
            flinch = file.read(12289)
    outputs = patch_frame(*(a.source.joinpath(n).read_text(encoding="utf-8") for n in names),
                          sprite=sprite, flinch=flinch)
    if sprite is not None:
        server = a.source.joinpath("server.py").read_text(encoding="utf-8")
        names += ("server.py",)
        outputs += (patch_sprite_server(server, sprite, flinch),)
    a.candidate.mkdir(exist_ok=False)
    for name, value in zip(names, outputs, strict=True):
        a.candidate.joinpath(name).write_text(value, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
