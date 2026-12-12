"""Chromium acceptance using a loopback model fixture and private mailbox fixture."""
import base64
import json
import os
import pathlib
import secrets
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import expect, sync_playwright
from unittest.mock import patch
root = pathlib.Path.cwd()
sys.path[:0] = [str(root), str(root / 'stage5')]
from scripts import odin_encrypted_chat as crypto  # noqa: E402
t = tempfile.TemporaryDirectory()
crypto.CONFIG = pathlib.Path(t.name)
k = secrets.token_bytes(32)
p = crypto.CONFIG / 'browser.key'
p.write_bytes(k)
p.chmod(384)

class Model(BaseHTTPRequestHandler):

    def do_POST(self):
        assert self.path == '/v1/chat/completions' and 'Authorization' not in self.headers
        payload = json.loads(self.rfile.read(int(self.headers['content-length'])))
        prompt = payload["messages"][-1]["content"]
        if prompt == "use project note":
            assert payload["max_tokens"] == 128 and "Sample fact" in payload["messages"][0]["content"]
        answer = prompt.upper()
        if prompt.startswith("Update these UI settings"):
            answer = json.dumps({"heading":"Offline studio","accent":"teal","size":"large"})
        if prompt.startswith("Write one Python expression"):
            assert payload["max_tokens"] == 128
            answer = "len(text.encode())"
        data = json.dumps({'choices': [{'message': {'content': answer}}]}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(data)

class Static(SimpleHTTPRequestHandler):

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(root / 'mobile'), **kw)

def start(h):
    s = ThreadingHTTPServer(('127.0.0.1', 0), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s.server_port
port = start(Model)
site = start(Static)
os.environ.update(ODIN_STAGE5_ENABLE_AI='1', ODIN_LOCAL_MODEL='test', ODIN_LOCAL_PORT=str(port))
with sync_playwright() as w:
    browser = w.chromium.launch(executable_path=os.environ.get('ODIN_TEST_CHROMIUM'), args=['--no-sandbox'])
    page = browser.new_page()
    page.set_default_timeout(6000)
    page.add_init_script("""
      Object.defineProperty(window, "speechSynthesis", {value: {
        getVoices: () => [{localService:false,lang:"en-US"}, {localService:true,lang:"en-US"}],
        cancel: () => {}, speak: utterance => {window.spoken = utterance;}
      }});
      window.SpeechSynthesisUtterance = class {constructor(text) {this.text = text;}};
    """)
    answers = {}

    def api(r):
        body = r.request.post_data_json if r.request.method == 'POST' else {}
        out = {'authenticated': True} if r.request.url.endswith('/session') else {}
        if r.request.url.endswith('/encrypted-chat'):
            if 'sealed' in body:
                assert 'private test' not in str(body)
                answers[body['id']] = crypto.reply(body)
                out = {'queued': True}
            else:
                out = answers[body['id']]
        r.fulfill(json=out)
    page.route('**/api/**', api)
    page.goto(f'http://127.0.0.1:{site}')
    for tab in ['system', 'activity', 'overview', 'chat']:
        page.locator(f'[data-tab="{tab}"]').click()
        assert page.locator('#view-' + tab).is_visible()
    assert not page.locator("#localChatPanel").is_visible()
    page.check("#deviceBridge")
    assert page.locator("#localChatPanel").is_visible()
    page.select_option("#chatModel","cloud")
    assert page.locator("#onlineChatPanel").is_visible() and not page.locator("#localChatPanel").is_visible()
    page.select_option("#chatModel","local")
    page.select_option("#chatMode","work")
    assert page.locator("#deviceWorkPanel").is_visible()
    page.locator('summary', has_text='Pair this browser').click()
    page.fill('#sealedCode', base64.b64encode(k).decode())
    page.click('#sealedPair')
    page.wait_for_function("document.querySelector('#sealedStatus').textContent==='Browser paired'")
    page.reload()
    page.click('[data-tab=chat]')
    page.evaluate("connectPrivateAccess('browser-test-credential-only-1234567890')")
    page.locator("#sealedFile").set_input_files({"name":"note.txt", "mimeType":"text/plain", "buffer":b"private test"})
    page.locator("#sealedStatus").filter(has_text="File loaded locally").wait_for()
    assert page.input_value("#sealedQuestion").endswith("private test")
    assert not answers
    page.fill('#sealedQuestion', 'private test')
    page.click('#sealedSend')
    page.wait_for_function("document.querySelector('#sealedAnswer').textContent.endsWith('PRIVATE TEST')", timeout=8000)
    page.locator("summary", has_text="Voice and webpage excerpts").click()
    assert page.locator("#clipBookmark").get_attribute("href").startswith("javascript:")
    page.click('#readLocal')
    assert page.evaluate('window.spoken.voice.localService && window.spoken.text.endsWith("PRIVATE TEST")')
    page.evaluate('lockPrivateAccess()')
    assert page.locator('#sealedAnswer').inner_text() == ''
    print('PASS four navigation tabs, pairing survives reload, WebCrypto → device decrypt → loopback HTTP fixture → device encrypt → browser decrypt, session lock clears answer.')

    # The installed shell checks the deployed HTML itself, independently of device status.
    import re
    original = (root / "mobile/index.html").read_text()
    updated = re.sub(r'(<meta name="odin-release" content=")[0-9a-f]{16}', r'\g<1>1111222233334444', original)
    page.route("**/?odin_check=*", lambda route: route.fulfill(content_type="text/html", body=updated))
    page.route("**/?odin_release=*", lambda route: route.fulfill(content_type="text/html", body=updated))
    page.fill("#sealedQuestion", "keep draft")
    page.click("#refreshBtn")
    page.locator("#applyAppUpdate").wait_for()
    assert page.input_value("#sealedQuestion") == "keep draft"
    page.fill("#sealedQuestion", "")
    page.click("#applyAppUpdate")
    page.wait_for_url("**/?odin_release=1111222233334444*")
    assert page.locator("meta[name=odin-release]").get_attribute("content") == "1111222233334444"

    import server
    os.environ["ODIN_STAGE5_PROVIDER"] = "local"
    stage = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
    server.PORT = stage.server_port
    stage.session_token = secrets.token_urlsafe(32)
    stage.chat_lock = threading.BoundedSemaphore(1)
    from conversation_store import ConversationStore
    stage.conversations = ConversationStore(pathlib.Path(t.name) / "fixture-workstation.db")
    threading.Thread(target=stage.serve_forever, daemon=True).start()
    from scripts.odin_note_check import check
    proposal = check("1" * 32, coding=True, port=server.PORT)
    assert proposal["http_status"] == 200 and proposal["match"] and proposal["review"] == "pending"
    page.unroute("**/api/**")
    task_fixture = {"pending": 3, "running": 1, "failed": 2, "unverified": 1,
                    "proposal_ready": 4, "other": 0, "complete": 8}

    def fixture_tasks(route):
        if task_fixture is None:
            route.fulfill(status=503, json={"error": "synthetic failure"})
        else:
            route.fulfill(json={"counts": task_fixture})

    page.route("**/api/tasks", fixture_tasks)
    page.goto(f"http://127.0.0.1:{server.PORT}")
    expect(page.locator("#taskPending")).to_have_text("3")
    expect(page.locator("#taskRunning")).to_have_text("1")
    expect(page.locator("#taskFailed")).to_have_text("2")
    expect(page.locator("#taskUnverified")).to_have_text("1")
    expect(page.locator("#taskProposalReady")).to_have_text("4")
    expect(page.locator("#taskComplete")).to_have_text("8")
    expect(page.locator("#taskOtherRow")).to_be_hidden()
    assert page.locator("#tasks button").count() == 0
    assert page.locator("#taskPending").bounding_box()["y"] < page.locator("#taskComplete").bounding_box()["y"]
    assert page.locator("#taskAttention").bounding_box()["x"] < page.locator("#taskProposal").bounding_box()["x"]
    for key in task_fixture:
        task_fixture[key] = 0
    page.locator("#reconnect").click()
    expect(page.locator("#taskPending")).to_have_text("0")
    expect(page.locator("#taskRunning")).to_have_text("0")
    expect(page.locator("#taskSecondary")).to_be_hidden()
    task_fixture = None
    page.locator("#reconnect").click()
    expect(page.locator("#tasksStatus")).to_have_text("Task counts unavailable.")
    expect(page.locator("#tasks")).to_be_hidden()
    page.unroute("**/api/tasks")
    page.locator("#reconnect").click()
    page.locator("summary", has_text="Device buttons").click()
    page.select_option("#buttonAction", "editor")
    page.click("#buttonBind")
    page.keyboard.press("F8")
    page.locator("#buttonList").filter(has_text="key F8").wait_for()
    page.reload()
    page.keyboard.press("F8")
    assert page.locator("#uiEdits").get_attribute("open") is not None
    page.locator("summary", has_text="Device buttons").click()
    page.evaluate("""() => {
      window.testPad = {id:"Fixture controller", index:0, buttons:[{pressed:false}]};
      Object.defineProperty(navigator, "getGamepads", {value:()=>[window.testPad], configurable:true});
    }""")
    page.select_option("#buttonAction", "chat")
    page.click("#buttonBind")
    page.evaluate("window.testPad.buttons[0].pressed = true")
    page.locator("#buttonList").filter(has_text="Fixture controller button 0").wait_for()
    page.evaluate("window.testPad.buttons[0].pressed = false")
    page.wait_for_timeout(100)
    page.evaluate("window.testPad.buttons[0].pressed = true")
    page.locator('#message:focus').wait_for()
    page.evaluate("window.testPad.buttons[0].pressed = false")
    page.locator("#editStatus").filter(has_text="Ready for an offline edit").wait_for()
    page.fill("#editBrief", "Use a teal heading and larger text")
    page.click("#editSuggest")
    page.locator("#editStatus").filter(has_text="Model suggestion ready").wait_for()
    assert page.input_value("#editAccent") == "teal" and page.input_value("#editSize") == "large"
    page.fill("#editHeading", "Browser preview")
    assert page.locator("[data-odin-chat-heading]").inner_text() == "Browser preview"
    page.click("#editApprove")
    page.locator("#editStatus").filter(has_text="waiting for upload").wait_for()
    page.reload()
    page.locator("[data-odin-chat-heading]").filter(has_text="Browser preview").wait_for()
    page.locator("summary", has_text="Practice notebook").click()
    page.locator("#practiceSummary").filter(has_text="Keep current weights.").wait_for()
    page.locator("summary", has_text="Project note").click()
    page.locator("#noteFile").set_input_files({"name":"facts.md", "mimeType":"text/plain", "buffer":b"Sample fact"})
    page.get_by_text('Loaded. Select Include to use this note.', exact=True).wait_for()
    page.click("#saveNote")
    page.reload()
    page.locator("summary", has_text="Project note").click()
    assert page.input_value("#note") == "Sample fact" and not page.is_checked("#useNote")
    page.check("#useNote")
    page.check("#quick")
    page.fill("#message", "line one")
    page.locator("#message").press("End")
    page.locator("#message").press("Shift+Enter")
    page.keyboard.type("line two")
    assert page.input_value("#message") == "line one\nline two"
    page.locator("#message").press("Enter")
    expect(page.locator("#answer")).to_have_text("LINE ONE\nLINE TWO")
    assert page.locator("#answer").text_content() == "LINE ONE\nLINE TWO"
    assert page.locator("#sentMessage").text_content() == "line one\nline two"

    assert page.locator(".composer #dictateLocal").count() == 1
    assert page.locator("#latestReplyActions").is_visible()
    assert page.locator("#latestReplyActions").evaluate("(row) => row.previousElementSibling.id") == "answer"
    page.evaluate("""() => {
      Object.defineProperty(navigator.clipboard, 'writeText', {configurable:true,
        value: async text => {window.odinCopyFixture=text;}});
      class FixtureSpeech {
        static available(options) {
          window.odinSpeechLocal=options.processLocally;
          return Promise.resolve("available");
        }
        start() {window.odinSpeechInstance=this;}
        stop() {this.onresult({results: [[{transcript:"dictation stays a draft"}]]});}
        abort() {}
      }
      FixtureSpeech.prototype.processLocally=false;
      window.SpeechRecognition=FixtureSpeech;
    }""")
    page.locator("#latestReplyActions").get_by_role("button", name="Copy response").click()
    expect(page.locator("#latestReplyActions .reply-status")).to_have_text("Copied.")
    assert page.evaluate("window.odinCopyFixture") == "LINE ONE\nLINE TWO"
    voice_attempts = []

    def busy_heart(route):
        voice_attempts.append(1)
        if len(voice_attempts) == 1:
            route.fulfill(status=409, json={"code":"heart_busy"})
        else:
            route.fulfill(status=503, json={"error":"Voice test unavailable"})

    page.route("**/api/read-aloud", busy_heart)
    page.locator("#latestReplyActions").get_by_role("button", name="Read response with Heart").click()
    expect(page.locator("#latestReplyActions .reply-status")).to_contain_text("Finishing earlier audio")
    expect(page.locator("#latestReplyActions .reply-status")).to_have_text("Voice test unavailable")
    assert len(voice_attempts) == 2
    expect(page.locator("#latestReplyActions").get_by_role("button", name="Read response with Heart")).to_have_attribute("aria-pressed", "false")
    page.unroute("**/api/read-aloud")
    import io
    import wave
    output = io.BytesIO()
    with wave.open(output, "wb") as fixture_audio:
        fixture_audio.setparams((1, 2, 24000, 0, "NONE", "not compressed"))
        fixture_audio.writeframes(bytes(12000))
    clips = []

    def heart_clips(route):
        clips.append(route.request.post_data_json["text"])
        route.fulfill(content_type="audio/wav", body=output.getvalue())

    long_reply = "Thanks for asking! The local system is ready to help. You can ask it for the next check."
    page.locator("#answer").evaluate("(node, text) => node.textContent=text", long_reply)
    page.route("**/api/read-aloud", heart_clips)
    page.locator("#latestReplyActions").get_by_role("button", name="Read response with Heart").click()
    expect(page.locator("#latestReplyActions .reply-status")).to_have_text("Playback finished.")
    assert len(clips) >= 2 and " ".join(clips) == long_reply and len(clips[0]) <= 48
    page.unroute("**/api/read-aloud")
    page.locator("#answer").evaluate("(node, text) => node.textContent=text", "LINE ONE\nLINE TWO")
    page.locator("#dictateLocal").click()
    expect(page.locator("#dictationStatus")).to_have_text("Listening on this device…")
    assert page.evaluate("window.odinSpeechLocal && window.odinSpeechInstance.processLocally")
    page.locator("#dictateLocal").click()
    expect(page.locator("#message")).to_have_value("dictation stays a draft")
    expect(page.locator("#dictationStatus")).to_have_text("Added to draft. Review before sending.")
    expect(page.locator("#answer")).to_have_text("LINE ONE\nLINE TWO")
    page.locator("#message").fill("")
    capture_sizes = []

    def capture_endpoint(route):
        if route.request.method == "GET":
            route.fulfill(json={"ready": True})
        else:
            assert route.request.headers["content-type"] == "application/octet-stream"
            pcm = route.request.post_data_buffer
            assert 3200 <= len(pcm) <= 480000 and len(pcm) % 2 == 0 and any(pcm)
            capture_sizes.append(len(pcm))
            route.fulfill(json={"transcript": "local audio fixture"})

    page.route("**/api/dictation", capture_endpoint)
    page.evaluate("""() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {configurable:true,
        value: async () => {
          const ctx = new AudioContext({sampleRate:48000});
          await ctx.resume();
          const tone = ctx.createOscillator(), output = ctx.createMediaStreamDestination();
          tone.connect(output);
          tone.start();
          window.odinCaptureFixture = {ctx, stream:output.stream};
          return output.stream;
        }});
    }""")
    page.locator("#dictateLocal").click()
    expect(page.locator("#dictationStatus")).to_contain_text("Mic input detected")
    page.wait_for_function("""() => window.odinCaptureFixture.ctx.currentTime > 0.7""")
    page.locator("#dictateLocal").click()
    expect(page.locator("#message")).to_have_value("local audio fixture")
    assert len(capture_sizes) == 1
    assert page.evaluate("window.odinCaptureFixture.stream.getTracks().every(t=>t.readyState==='ended')")
    expect(page.locator("#answer")).to_have_text("LINE ONE\nLINE TWO")
    page.evaluate("window.odinCaptureFixture.ctx.close()")
    page.unroute("**/api/dictation")
    page.locator("#message").fill("")

    assert page.input_value("#message") == ""
    assert page.locator("aside.activity-sidebar").is_visible()
    assert page.locator("#chatStatus").get_attribute("role") == "status"
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    page.set_viewport_size({"width": 390, "height": 800})
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    page.set_viewport_size({"width": 1280, "height": 720})
    page.fill("#message", "use project note")
    page.locator("#message").press("Enter")
    page.locator('#answer').filter(has_text='USE PROJECT NOTE').wait_for()
    stored_chat = page.evaluate("sessionStorage.getItem('odin-stage5-conversation')")
    counts_before_reload = len(stage.conversations.get_messages(stored_chat))
    assert counts_before_reload == 4
    page.click("#forgetNote")
    page.reload()
    page.locator("#historyMessages .user-message").filter(has_text="line one").wait_for()
    assert page.locator("#historyMessages .assistant-message").all_text_contents() == ["LINE ONE\nLINE TWO"]
    assert page.locator("#sentMessage").text_content() == "use project note"
    assert page.locator("#answer").text_content() == "USE PROJECT NOTE"
    assert len(stage.conversations.get_messages(stored_chat)) == counts_before_reload
    page.click("#newChat")
    assert not page.locator("#sentMessage").is_visible()
    page.fill("#message", "<img src=x onerror=alert(1)>")
    page.click("#send")
    page.locator("#answer").filter(has_text="<IMG").wait_for()
    second_chat = page.evaluate("sessionStorage.getItem('odin-stage5-conversation')")
    assert second_chat != stored_chat
    for chat_id in (stored_chat, second_chat):
        expect(page.locator(f'#savedChats option[value="{chat_id}"]')).to_have_count(1)
    page.select_option("#savedChats", stored_chat)
    page.locator("#historyMessages .user-message").filter(has_text="line one").wait_for()
    assert "<img" not in page.locator("#chatThread").text_content()
    page.select_option("#savedChats", second_chat)
    page.locator("#sentMessage").filter(has_text="<img").wait_for()
    assert page.locator("#chatThread img").count() == 0
    assert len(stage.conversations.get_messages(second_chat)) == 2
    assert "line one" not in page.locator("#chatThread").text_content()
    print("PASS reload, saved chat selection, no duplicate writes, conversation isolation, and plain-text rendering.")
    assert page.input_value("#note") == ""
    page.locator("summary", has_text="Look up Odin code").click()
    page.fill("#symbol", "local_settings")
    page.click("#lookup")
    page.locator("#sourceMatches button").first.click()
    assert page.is_checked("#useNote") and 'ODIN_LOCAL_PORT' in page.input_value("#note")
    assert 'stage5/local_adapter.py:' in page.input_value("#note")
    page.fill("#symbol", "../state")
    page.click("#lookup")
    page.locator("#sourceStatus").filter(has_text="400").wait_for()
    # The real private job card is off until the trusted server enables the slot.
    page.reload()
    expect(page.locator("#readinessCard")).to_be_hidden()
    from readiness_control import ReadinessSlot
    from scripts.odin_itinerary import Itinerary
    stage.readiness = ReadinessSlot(pathlib.Path(t.name) / "fixture-readiness-slot")
    started_probe, release = threading.Event(), threading.Event()
    real_probe = Itinerary._probe

    def browser_probe(itinerary, step, receipts):
        if step == "runtime":
            started_probe.set()
            if not release.wait(10):
                raise RuntimeError("readiness pause fixture timed out")
        return real_probe(itinerary, step, receipts)

    readiness_status = page.locator("#readinessStatus")
    with patch.object(Itinerary, "_probe", browser_probe):
        try:
            page.reload()
            expect(readiness_status).to_have_text("Ready to start")
            with page.expect_response(lambda r: "/api/readiness" in r.url and r.request.post_data_json == {
                "action": "start", "job_id": None
            }) as started:
                page.locator("#readinessStart").click()
            job_id = started.value.json()["job_id"]
            assert started_probe.wait(timeout=4)
            expect(page.locator("#readinessPause")).to_be_enabled()
            page.locator("#readinessPause").click()
            expect(readiness_status).to_contain_text("Pausing after the current check")
        finally:
            release.set()
        expect(readiness_status).to_have_text("Paused · 1 of 3 recorded", timeout=8000)
    expect(page.locator("#readinessReceipts li")).to_have_count(1)
    page.reload()
    expect(readiness_status).to_have_text("Paused · 1 of 3 recorded")
    expect(page.locator("#readinessResume")).to_be_enabled()
    paused_run = stage.readiness.request("status")
    assert paused_run["job_id"] == job_id and paused_run["receipts"][0]["step"] == "runtime"
    page.locator("#readinessResume").click()
    expect(readiness_status).to_have_text("Checks complete · 3 of 3 recorded", timeout=8000)
    expect(page.locator("#readinessReceipts li")).to_have_count(3)
    page.reload()
    expect(readiness_status).to_have_text("Checks complete · 3 of 3 recorded")
    state = stage.readiness.request("status")
    assert state["job_id"] == job_id and [r["ordinal"] for r in state["receipts"]] == [0, 1, 2]
    page.route("**/api/readiness", lambda route: route.fulfill(status=503, json={"state": "unavailable"}))
    page.locator("#readinessRefresh").click()
    expect(readiness_status).to_have_text("Readiness status unavailable.")
    expect(page.locator("#readinessReceipts li")).to_have_count(0)
    page.unroute("**/api/readiness")
    page.locator("#readinessRefresh").click()
    expect(readiness_status).to_have_text("Checks complete · 3 of 3 recorded")
    page.set_viewport_size({"width": 390, "height": 800})
    assert page.evaluate("document.documentElement.scrollWidth === window.innerWidth")
    page.set_viewport_size({"width": 1280, "height": 720})
    print("PASS readiness card Start/Pause/Resume, durable reload, ordered receipts, disabled and unavailable states.")
    os.environ["ODIN_STAGE5_PROVIDER"] = "groq"
    status = page.evaluate("""async()=> (await fetch('/api/chat',{method:'POST',
      headers:{'Content-Type':'application/json','X-Odin-Request':'chat'},
      body:JSON.stringify({message:'no send',local_options:{reference:'secret',quick:true}})})).status""")
    assert status == 409
    stage.shutdown()
    stage.server_close()
    print("PASS import, save, reload, opt in, local reply limit, forget and cloud refusal.")
