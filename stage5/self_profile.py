"""Bounded, deterministic description of the running Odin Workstation."""
from __future__ import annotations

import ast
import os
import platform
from pathlib import Path
import re
import stat

VISIBLE_SOURCES = {
    "server.py": "local HTTP endpoints, authentication and chat routing",
    "app.js": "chat interface, saved-chat picker and task grid",
    "conversation_store.py": "private local chat history",
    "readiness_control.py": "the fixed Start/Pause/Resume readiness job",
    "local_voice.py": "Heart read-aloud with a temporary warm worker",
    "heart-voice.js": "per-reply Copy and Read/Stop controls",
    "local_dictation.py": "offline speech-to-text",
    "dictation-capture.js": "push-to-talk capture and editable drafts",
    "source_lookup.py": "committed Python lookup when a Git checkout is available",
    "self_profile.py": "this limited capability and file report",
}

_CAPABILITY = re.compile(
    r"^(?:what (?:can|can t|cannot|are) (?:you|odin) (?:actually )?(?:do|do and not do|do here|capable of)"
    r"|(?:what are|show|list|describe|explain|review) (?:me )?(?:your|odin s|the workstation s) "
    r"(?:capabilities|limitations|(?:own )?file structure(?: code)?(?: and (?:capabilities|limitations))?|"
    r"files and capabilities|code and capabilities)"
    r"|(?:show|tell me about) (?:your|odin s) (?:own )?(?:code|setup|files)"
    r"|who are you|what are you|about odin)$"
)
_UPGRADES = re.compile(
    r"^(?:list 5 (?:useful )?upgrades|what upgrades (?:would|could) help you(?: most)?"
    r"|what upgrades do you think will (?:eve|help|serve|give) you best)(?: list 5)?$"
)
_DICTATION = frozenset({
    "what does the dictation button do", "what does your dictation button do",
    "can you dictate", "does dictation work here",
})
_ASK_LIMITS = re.compile(r"^what (?:are your (?:limits|limitations)|(?:can t|cannot) you do)$")
_INSPECT = re.compile(r"^/inspect ([a-z0-9_-]+\.(?:py|js))$", re.I)


def classify_request(text):
    phrase = text.strip()
    if phrase.lower() == "/about":
        return ("about", None)
    if phrase.lower() == "/upgrades":
        return ("upgrades", None)
    match = _INSPECT.fullmatch(phrase)
    if match:
        return ("inspect", match.group(1).lower())
    compact = " ".join(re.sub(r"[^a-z0-9 ]+", " ", phrase.lower()).split())
    if _UPGRADES.fullmatch(compact):
        return ("upgrades", None)
    if compact in _DICTATION:
        return ("dictation", None)
    if _CAPABILITY.fullmatch(compact) or _ASK_LIMITS.fullmatch(compact):
        return ("about", None)
    return (None, None)


def scoped_source(root, name):
    if name not in VISIBLE_SOURCES:
        return None
    source_root = Path(root).resolve(strict=True)
    path = source_root / name
    try:
        data = path.lstat()
        if (not stat.S_ISREG(data.st_mode)
                or getattr(data, "st_file_attributes", 0) & 0x400
                or data.st_nlink != 1
                or data.st_size > 100_000
                or path.resolve(strict=True).parent != source_root):
            return None
        with path.open("rb") as file:
            raw = file.read(100_001)
        if len(raw) > 100_000:
            return None
        symbols = []
        if name.endswith(".py"):
            tree = ast.parse(raw, filename=name)
            for member in tree.body:
                if isinstance(member, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and not member.name.startswith("_"):
                    symbols.append(f"{member.name} (line {member.lineno})")
            symbols = symbols[:8]
        return {"file": f"stage5/{name}", "role": VISIBLE_SOURCES[name], "symbols": symbols}
    except (OSError, SyntaxError, ValueError):
        return None


def snapshot(root, *, provider, provider_ready, chat_store, heart, dictation, readiness, model_id, include_source=True):
    model = model_id if isinstance(model_id, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", model_id) else None
    names = ("server.py", "app.js", "conversation_store.py", "readiness_control.py",
             "local_voice.py", "local_dictation.py", "self_profile.py")
    return {
        "host": platform.system() or "unknown OS",
        "cpu": os.cpu_count(),
        "provider": provider if provider in ("local", "openai", "groq") else "unknown",
        "model_id": model if provider == "local" else None,
        "provider_configured": bool(provider_ready),
        "saves_chats": bool(chat_store),
        "heart_configured": bool(heart),
        "dictation_configured": bool(dictation),
        "readiness_enabled": bool(readiness),
        "source": [item for name in names if (item := scoped_source(root, name))] if include_source else [],
    }


def _mode(value):
    return "configured" if value else "not enabled or not verified"


def dictation_summary(status):
    if not status["dictation_configured"]:
        return "Local dictation is not reported as configured in this session."
    return ("The Dictate locally button turns speech into an editable, unsent draft. "
            "You choose when to Send. Configured is not a live microphone test "
            "and this is not a two-way voice call.")


def upgrade_summary(status):
    if status["saves_chats"]:
        restore = "Restore a saved chat from a backup in an isolated test copy."
    else:
        restore = "Offer opt-in local chat history before testing backup and restore."
    if status["dictation_configured"] and status["heart_configured"]:
        voice = "Reuse dictation and Heart for two-way voice with an interrupt control."
    else:
        voice = "Prove the missing local voice input or output before building two-way voice."
    return "\n".join([
        "Five proposed upgrades, not enabled features:",
        "1. Show real Thread jobs and explicitly mark a stale or disconnected feed.",
        "2. Verify one supervised GitHub build with an exact-commit result and a matching receipt.",
        f"3. {restore}",
        f"4. {voice}",
        "5. Show which controls are configured and which have passed a fresh check.",
        "",
        "Current dictation: " + dictation_summary(status),
        "The existing readiness checks are not a chat restore test. /about and /inspect are commands.",
    ])


def answer_request(root, request, status):
    kind, name = request
    if kind == "dictation":
        return dictation_summary(status)
    if kind == "upgrades":
        return upgrade_summary(status)
    if kind == "inspect":
        item = scoped_source(root, name)
        if item is None:
            return "I can’t inspect that file here. I can only read the fixed Workstation files listed in /about."
        lines = [f"{item['file']}: {item['role']}."]
        if item["symbols"]:
            lines.append("Top-level names: " + ", ".join(item["symbols"]) + ".")
        lines.append("This is a local source summary, not a test result. I did not execute the file.")
        return "\n".join(lines)
    model = f" ({status['model_id']})" if status["model_id"] else ""
    cpu = f", {status['cpu']} logical CPUs" if isinstance(status["cpu"], int) else ""
    basics = (f"I’m Odin Workstation on {status['host']}{cpu}. "
              f"Chat provider: {status['provider']}{model}, {_mode(status['provider_configured'])}.")
    roles = [f"• {m['file']}: {m['role']}." for m in status["source"]]
    return "\n".join([basics, "", "What I can do here:",
        f"• Saved chats: {_mode(status['saves_chats'])}.",
        f"• Heart read-aloud: {_mode(status['heart_configured'])}.",
        f"• Local dictation into an unsent draft: {_mode(status['dictation_configured'])}.",
        f"• Start/Pause/Resume for three fixed local checks: {_mode(status['readiness_enabled'])}.",
        "", "Code I can describe in this installed Workstation:", *roles,
        "", "What I can’t do from this chat:",
        "• Browse personal folders, use your other apps, take account actions, send mail, or run arbitrary commands.",
        "• Browse the web or inspect GitHub without a separate, connected tool. I can’t assume one is connected.",
        "• Retrain the running model or rewrite my own code. Dictation is not a two-way voice call.",
        "", "Use /inspect server.py or /inspect readiness_control.py for a bounded source summary.",
        "This report is generated locally. Configured features are not a health check."])


def context_for_local(status):
    identity = f"Odin Workstation on {status['host']}, local model {status['model_id'] or 'configured separately'}."
    return (f"Runtime facts: {identity} Saved chats {_mode(status['saves_chats'])}; "
            f"Heart read-aloud of replies {_mode(status['heart_configured'])}; "
            f"{dictation_summary(status)} "
            f"fixed readiness checks {_mode(status['readiness_enabled'])}. Local source map: /about and /inspect. "
            "No general file, shell, GitHub, web, account, mail, self-edit or training access in this chat. "
            "Do not recommend enabling a feature already configured. "
            "Do not imply a configuration was tested or an action was performed.")
