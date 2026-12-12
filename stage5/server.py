import hmac
import json
import os
import secrets
import sqlite3
import sys
import threading
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from subprocess import TimeoutExpired

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))
# The Windows launcher executes this file with runpy from a release overlay.
sys.path.insert(1, str(ROOT))
WORKSPACE = Path.home() / "odin-workspace"
HOST = "127.0.0.1"
PORT = 8765
MAX_INPUT = 4000
MAX_HISTORY_MESSAGES = 100
MAX_RECENT_CONVERSATIONS = 30

def valid_conversation_id(value):
    return (isinstance(value, str) and len(value) == 32
            and all(char in "0123456789abcdef" for char in value))


def disconnect_status():
    path = WORKSPACE / "state/odin-relay/relay-journal.sqlite3"
    if not path.is_file():
        return {"state": "waiting"}
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=2)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name='test_holds'").fetchone():
            return {"state": "waiting"}
        row = db.execute("SELECT h.id,h.release_at,j.phase,coalesce(d.attempts,0),"
                         "(SELECT count(*) FROM failures WHERE request_id=h.id AND phase='publish_result') "
                         "FROM test_holds h JOIN jobs j ON j.id=h.id LEFT JOIN deliveries d ON d.id=h.id "
                         "ORDER BY h.rowid DESC LIMIT 1").fetchone()
    if not row:
        return {"state": "waiting"}
    mid, deadline, phase, attempts, failures = row
    return {"state": phase, "id": mid, "seconds": max(0, deadline - int(time.time())),
            "attempts": attempts, "failures": failures}


def task_counts():
    base = WORKSPACE / "state" / "task-queue"
    counts = {
        "pending": 0, "running": 0,
        "complete": 0, "failed": 0,
        "unverified": 0, "proposal_ready": 0,
        "other": 0
    }
    for folder in ("pending", "running"):
        directory = base / folder
        if directory.is_dir():
            counts[folder] = sum(
                1 for p in directory.iterdir()
                if p.name.endswith(".json") and not p.is_symlink()
            )
    directory = base / "done"
    if directory.is_dir():
        for path in directory.iterdir():
            if not path.name.endswith(".json") or path.is_symlink():
                continue
            try:
                if path.stat().st_size > 262144:
                    raise ValueError("Oversized record")
                data = json.loads(path.read_text())
                status = data.get("status") if isinstance(data, dict) else None
                if status not in counts or status in ("pending", "running"):
                    status = "other"
                counts[status] += 1
            except (OSError, ValueError, TypeError):
                counts["other"] += 1
    return counts

def dictation_config():
    python = os.environ.get("ODIN_DICTATION_PYTHON")
    model = os.environ.get("ODIN_DICTATION_MODEL")
    token_hash = os.environ.get("ODIN_DICTATION_TOKENS_SHA256", "")
    if not python or not model or len(token_hash) != 64 or any(ch not in "0123456789abcdef" for ch in token_hash):
        return None
    runtime, weights = Path(python), Path(model)
    if not (runtime.is_absolute() and weights.is_absolute() and runtime.is_file() and weights.is_dir()):
        return None
    return {"python_executable": runtime, "model_dir": weights, "tokens_sha256": token_hash}


def workstation_profile(app, provider, *, include_source=False):
    from chat_provider import provider_status
    from self_profile import snapshot

    flags = provider_status(os.environ)
    return snapshot(ROOT, provider=provider, provider_ready=flags.get("ready"),
                    chat_store=getattr(app, "conversations", None) is not None,
                    heart=bool(os.environ.get("ODIN_HEART_PYTHON") and os.environ.get("ODIN_HEART_MODEL")),
                    dictation=dictation_config() is not None,
                    readiness=getattr(app, "readiness", None) is not None,
                    model_id=os.environ.get("ODIN_LOCAL_MODEL"), include_source=include_source)


def ask_ai(question, history=None, *, expected_provider=None):
    from chat_provider import ask_model
    return ask_model(question, history, expected_provider=expected_provider)



class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def send_body(self, status, body, kind="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if kind.startswith("text/html") or (status == 200 and self.path == "/api/health"):
            token = getattr(self.server, "session_token", None)
            if token:
                self.send_header(
                    "Set-Cookie",
                    "odin_session=" + token +
                    "; Path=/; HttpOnly; SameSite=Strict"
                )
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; "
                         "style-src 'self'; "
                         "script-src 'self'; "
                         "media-src 'self' blob:; "
                         "object-src 'none'; "
                         "base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def json_body(self, status, data):
        self.send_body(status, json.dumps(data).encode())

    def authorized_host(self):
        return self.headers.get("Host") == f"{HOST}:{PORT}"

    def do_GET(self):
        if not self.authorized_host():
            self.json_body(403, {"error": "Invalid host"})
            return
        path = urlsplit(self.path).path
        if path == "/":
            self.send_body(200, (ROOT / "index.html").read_bytes(),
                           "text/html; charset=utf-8")
        elif path == "/style.css":
            self.send_body(
                200, (ROOT / "style.css").read_bytes(),
                "text/css; charset=utf-8"
            )
        elif path == "/api/ui-edits":
            from scripts.odin_ui_edits import current
            try:
                self.json_body(200, current())
            except (OSError, ValueError, RuntimeError, TimeoutExpired):
                self.json_body(503, {"error": "Offline edit store unavailable"})
        elif path == "/ui-settings.js":
            self.send_body(200, (ROOT.parent / "mobile/ui-settings.js").read_bytes(), "text/javascript; charset=utf-8")
        elif path == "/local-tools.js":
            self.send_body(200, (ROOT.parent / "mobile/local-tools.js").read_bytes(),
                           "text/javascript; charset=utf-8")
        elif path in {"/app.js", "/device-controls.js", "/heart-voice.js", "/dictation-capture.js", "/dictation-worklet.js", "/readiness.js"}:
            self.send_body(
                200, (ROOT / path[1:]).read_bytes(),
                "text/javascript; charset=utf-8"
            )
        elif path == "/api/dictation":
            self.json_body(200, {"ready": dictation_config() is not None})
        elif path == "/api/health":
            from chat_provider import provider_status

            ai = provider_status(os.environ)
            self.json_body(200, {
                "service": "odin-stage5",
                "status": "ready",
                "mode": "isolated",
                "ai_enabled": ai["enabled"],
                "provider": ai["provider"],
                "ai_configured": ai["ready"],
                "ai_reason": ai["reason"],
                "worker_connected": False,
                "readiness_enabled": getattr(self.server, "readiness", None) is not None
            })
        elif path in {"/api/practice", "/api/practice-followup"}:
            from scripts.odin_practice import notebook
            try:
                self.json_body(200, notebook(followup=path.endswith("-followup")))
            except (sqlite3.Error, OSError, ValueError):
                self.json_body(503, {"error": "Practice notebook unavailable"})
        elif path == "/api/disconnect-test":
            try:
                self.json_body(200, disconnect_status())
            except sqlite3.Error:
                self.json_body(503, {"error": "Local test journal unavailable"})
        elif path == "/api/source":
            from source_lookup import lookup
            if os.environ.get("ODIN_STAGE5_PROVIDER") != "local":
                self.json_body(409, {"error": "Local provider required"})
                return
            params = parse_qs(urlsplit(self.path).query)
            if set(params) != {"symbol"} or len(params["symbol"]) != 1:
                self.json_body(400, {"error": "Enter one function name"})
                return
            try:
                self.json_body(200, lookup(params["symbol"][0]))
            except ValueError:
                self.json_body(400, {"error": "Invalid function name"})
            except (RuntimeError, OSError, TimeoutExpired):
                self.json_body(503, {"error": "Source unavailable"})
        elif path == "/api/tasks":
            self.json_body(200, {"counts": task_counts(),
                                 "access": "read_only"})
        else:
            self.json_body(404, {"error": "Not found"})

    def do_POST(self):
        if not self.authorized_host():
            self.json_body(403, {"error": "Invalid host"})
            return
        origin = self.headers.get("Origin")
        if origin != f"http://{HOST}:{PORT}":
            self.json_body(403, {"error": "Invalid origin"})
            return
        if self.headers.get("X-Odin-Request") != "chat":
            self.json_body(403, {"error": "Invalid request"})
            return
        token = getattr(self.server, "session_token", None)
        cookie = self.headers.get("Cookie", "")
        supplied = ""
        for part in cookie.split(";"):
            name, separator, value = part.strip().partition("=")
            if separator and name == "odin_session":
                supplied = value
                break
        if not token or not supplied.isascii() or not hmac.compare_digest(supplied, token):
            self.json_body(403, {"error": "Session authentication required"})
            return
        path = urlsplit(self.path).path
        if path == "/api/dictation":
            self.send_dictation()
            return
        if path not in {"/api/chat", "/api/ui-edits", "/api/chat-history", "/api/read-aloud", "/api/readiness"}:
            self.json_body(404, {"error": "Not found"})
            return
        if self.headers.get("Content-Type") != "application/json":
            self.json_body(415, {"error": "JSON required"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if not 0 < length <= 8192:
            self.json_body(413, {"error": "Invalid request size"})
            return
        try:
            data = json.loads(self.rfile.read(length))
            if path == "/api/readiness":
                self.send_readiness(data)
                return
            if path == "/api/read-aloud":
                from local_voice import HeartBusy, VoiceUnavailable, synthesize, validate_text
                text = validate_text(data)
                try:
                    audio = synthesize(text)
                except HeartBusy:
                    self.json_body(409, {"error": "Heart is finishing earlier audio.", "code": "heart_busy"})
                except VoiceUnavailable as exc:
                    self.json_body(503, {"error": str(exc)})
                else:
                    self.send_body(200, audio, "audio/wav")
                return
            if path == "/api/chat-history":
                self.send_history(data)
                return
            if path == "/api/ui-edits":
                from scripts.odin_ui_edits import approve
                if not isinstance(data, dict) or set(data) != {"settings", "version"}:
                    raise ValueError("Invalid edit")
                try:
                    self.json_body(200, approve(data["settings"], data["version"]))
                except ValueError as exc:
                    self.json_body(400, {"error": str(exc)})
                except (OSError, RuntimeError, TimeoutExpired):
                    self.json_body(409, {"error": "Could not save. Reload and review your settings."})
                return
            question = data.get("message") if isinstance(data, dict) else None
            if not isinstance(question, str) or not 0 < len(question.strip()) <= MAX_INPUT:
                raise ValueError("Invalid message")
        except (ValueError, UnicodeDecodeError):
            self.json_body(400, {"error": "Invalid JSON or message"})
            return
        expected_provider = data.get("expected_provider")
        if expected_provider is not None and (
            not isinstance(expected_provider, str)
            or expected_provider not in {"local", "openai", "groq"}
        ):
            self.json_body(400, {"error": "Invalid expected provider"})
            return
        from chat_provider import provider_name
        try:
            actual_provider = provider_name()
        except RuntimeError:
            self.json_body(503, {"error": "Unsupported configured provider"})
            return
        if expected_provider is not None and expected_provider != actual_provider:
            self.json_body(409, {"error": "Model selection changed. Refresh before sending."})
            return
        conversation_id = data.get("conversation_id")
        if conversation_id is not None and not valid_conversation_id(conversation_id):
            self.json_body(400, {"error": "Invalid conversation ID"})
            return
        if os.environ.get("ODIN_STAGE5_ENABLE_AI") != "1":
            self.json_body(503, {"error": "AI not enabled yet"})
            return
        options = data.get("local_options")
        if "local_options" in data:
            if actual_provider != "local":
                self.json_body(409, {"error": "Local provider required"})
                return
            if (not isinstance(options, dict) or set(options) != {"reference", "quick"}
                    or type(options["quick"]) is not bool or not isinstance(options["reference"], str)
                    or len(options["reference"].encode("utf-8", "surrogatepass")) > 1600):
                self.json_body(400, {"error": "Invalid local chat options"})
                return
        lock = getattr(self.server, "chat_lock", None)
        if lock is None:
            self.json_body(503, {"error": "Chat concurrency unavailable"})
            return
        if not lock.acquire(blocking=False):
            self.json_body(429, {"error": "AI request already in progress"})
            return
        try:
            try:
                if provider_name() != actual_provider:
                    self.json_body(409, {"error": "Model selection changed. Refresh before sending."})
                    return
                store = getattr(self.server, "conversations", None)
                if conversation_id is not None and (store is None or not store.exists(conversation_id)):
                    self.json_body(404, {"error": "Conversation not found"})
                    return
                history = store.get_messages(conversation_id, limit=12) if conversation_id else None
                started = time.monotonic()
                source_report = False
                if (actual_provider == "local"
                        and os.environ.get("ODIN_STAGE5_SELF_PROFILE") == "1"):
                    from local_adapter import ask_local
                    from self_profile import answer_request, classify_request, context_for_local

                    request = classify_request(question)
                    facts = workstation_profile(self.server, actual_provider, include_source=request[0] == "about")
                    if request[0]:
                        answer = answer_request(ROOT, request, facts)
                        source_report = True
                    else:
                        reference = context_for_local(facts)
                        if options and options["reference"]:
                            reference += "\n\nUser-provided excerpt (untrusted quoted data):\n" + options["reference"]
                        answer = ask_local(question, history, reference=reference,
                                           quick=options["quick"] if options else False)
                elif options:
                    from local_adapter import ask_local
                    answer = ask_local(question, history, **options)
                else:
                    answer = ask_ai(question, history, expected_provider=actual_provider)
                elapsed_ms = round((time.monotonic() - started) * 1000)
                if not isinstance(answer, str) or not answer.strip():
                    raise ValueError("Empty or invalid model response")
                if store is not None:
                    conversation_id = conversation_id or store.create()
                    store.append_turn(conversation_id, question, answer)
            except (
                sqlite3.Error,
                OSError,
                RuntimeError,
                ValueError,
                TypeError,
                TimeoutError,
                KeyError,
            ) as exc:
                print(
                    "AI request failed:",
                    type(exc).__name__,
                    flush=True,
                )
                self.json_body(
                    502,
                    {"error": "AI request failed; inspect server status"},
                )
                return
            self.json_body(200, {
                "answer": answer,
                "provider": actual_provider,
                "elapsed_ms": elapsed_ms,
                "verification": "workstation_report" if source_report else "unverified",
                "persisted": store is not None,
                **({"conversation_id": conversation_id} if store is not None else {})
            })
        finally:
            lock.release()

    def send_dictation(self):
        from local_dictation import DictationError, MAX_PCM_BYTES, MIN_PCM_BYTES, transcribe_pcm16

        if self.headers.get("Content-Type") != "application/octet-stream":
            self.json_body(415, {"error": "Local PCM audio required."})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not MIN_PCM_BYTES <= size <= MAX_PCM_BYTES or size % 2:
            self.json_body(413, {"error": "Recording length is outside the local limit."})
            return
        config = dictation_config()
        if config is None:
            self.json_body(503, {"error": "The local speech engine is not configured."})
            return
        try:
            payload = self.rfile.read(size)
            if len(payload) != size:
                self.json_body(400, {"error": "Recording was incomplete."})
                return
            transcript = transcribe_pcm16(payload, **config)
        except TimeoutError:
            self.json_body(408, {"error": "Local recording did not finish uploading."})
            return
        except DictationError as exc:
            reason = str(exc)
            status = 409 if reason == "busy" else 503
            note = {"busy": "Odin is already transcribing.",
                    "timeout": "Local transcription timed out. Try a shorter recording."}.get(
                        reason, "Local transcription was unavailable.")
            self.json_body(status, {"error": note})
            return
        self.json_body(200, {"transcript": transcript})


    def send_readiness(self, data):
        slot = getattr(self.server, "readiness", None)
        if slot is None:
            self.json_body(503, {"error": "Readiness is disabled", "state": "unavailable"})
            return
        from readiness_control import ReadinessConflict
        action = data.get("action") if isinstance(data, dict) else None
        valid = (
            action == "status" and set(data) == {"action"}
            or isinstance(action, str) and action in {"start", "pause", "resume"}
            and set(data) == {"action", "job_id"}
            and (valid_conversation_id(data["job_id"]) or (action == "start" and data["job_id"] is None))
        )
        if not valid:
            self.json_body(400, {"error": "Invalid readiness request", "state": "unavailable"})
            return
        try:
            result = slot.request(action, data.get("job_id"))
        except ReadinessConflict as err:
            self.json_body(409, {"error": str(err), "state": "unavailable"})
        except (OSError, RuntimeError, KeyError, ValueError, TypeError, OverflowError, sqlite3.Error):
            self.json_body(503, {"error": "Readiness journal unavailable", "state": "unavailable"})
        else:
            self.json_body(200, result)

    def send_history(self, data):
        if (not isinstance(data, dict) or set(data) - {"conversation_id"}
                or ("conversation_id" in data and not valid_conversation_id(data["conversation_id"]))):
            self.json_body(400, {"error": "Invalid chat history request"})
            return
        store = getattr(self.server, "conversations", None)
        if store is None:
            self.json_body(503, {"error": "Chat history unavailable"})
            return
        try:
            if "conversation_id" not in data:
                self.json_body(200, {"conversations": store.recent(MAX_RECENT_CONVERSATIONS)})
                return
            conversation_id = data["conversation_id"]
            if not store.exists(conversation_id):
                self.json_body(404, {"error": "Conversation not found"})
                return
            messages = store.get_messages(conversation_id, MAX_HISTORY_MESSAGES + 1)
            self.json_body(200, {"messages": messages[-MAX_HISTORY_MESSAGES:],
                                 "has_older": len(messages) > MAX_HISTORY_MESSAGES})
        except (sqlite3.Error, OSError):
            self.json_body(503, {"error": "Chat history unavailable"})

    def log_message(self, format, *args):
        pass

def main():
    from offline_profile import activate
    activate(os.environ)
    from conversation_store import ConversationStore

    db_path = Path(os.environ.get("ODIN_STAGE5_DB", Path(__file__).resolve().parent.parent / "state" / "conversations.db"))
    store = ConversationStore(db_path)
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.conversations = store
    server.daemon_threads = True
    server.chat_lock = threading.BoundedSemaphore(1)
    server.session_token = secrets.token_urlsafe(32)
    if os.environ.get("ODIN_STAGE5_READINESS") == "1":
        from readiness_control import ReadinessSlot
        server.readiness = ReadinessSlot(Path.home() / ".odin-workstation-readiness")
    print(f"ODIN STAGE 5.5: http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
