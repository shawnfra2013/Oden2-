"""Read one public Thread Actions run; never use credentials or dispatch work."""
import json
import re
import threading
import time
from urllib.error import URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

REPO = "shawnfra2013/Thread"
REPO_ID = 1414399089
ACTIVE = {"queued", "in_progress", "pending", "requested", "waiting"}
TERMINAL = {"success", "failure", "cancelled", "timed_out", "action_required",
            "neutral", "skipped", "stale", "startup_failure"}
BYTE_LIMIT = 256 * 1024
RATE_SECONDS = 5


class BuildUnavailable(Exception):
    """No verified public build status."""


class BuildRateLimited(BuildUnavailable):
    """Wait before checking a different run."""


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def build_run_id(value):
    if not isinstance(value, str) or re.fullmatch(r"[1-9][0-9]{0,17}", value) is None:
        raise ValueError("Enter a numeric GitHub run ID.")
    return value


def verified_public_run(run_id, obj):
    run_id = build_run_id(run_id)
    if not isinstance(obj, dict) or type(obj.get("id")) is not int or obj["id"] != int(run_id):
        raise BuildUnavailable()
    for name in ("repository", "head_repository"):
        repo = obj.get(name)
        if (not isinstance(repo, dict) or repo.get("id") != REPO_ID
                or repo.get("private") is not False
                or str(repo.get("full_name", "")).casefold() != REPO.casefold()):
            raise BuildUnavailable()
    sha = obj.get("head_sha")
    state, conclusion, attempt = obj.get("status"), obj.get("conclusion"), obj.get("run_attempt")
    if (not isinstance(sha, str) or re.fullmatch(r"[0-9a-f]{40}", sha) is None
            or type(attempt) is not int or attempt < 1
            or not isinstance(state, str)):
        raise BuildUnavailable()
    if state in ACTIVE and conclusion is None:
        pass
    elif state == "completed" and isinstance(conclusion, str) and conclusion in TERMINAL:
        pass
    else:
        raise BuildUnavailable()
    return {"run_id": run_id, "revision": sha, "status": state,
            "conclusion": conclusion, "attempt": attempt,
            "url": f"https://github.com/{REPO}/actions/runs/{run_id}"}


def _fetch(run_id):
    request = Request(f"https://api.github.com/repos/{REPO}/actions/runs/{run_id}",
                      headers={"Accept": "application/vnd.github+json",
                               "User-Agent": "Thread-Workstation-Public-Status"})
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=4) as response:
            if response.headers.get_content_type() != "application/json":
                raise BuildUnavailable()
            body = response.read(BYTE_LIMIT + 1)
            if len(body) > BYTE_LIMIT:
                raise BuildUnavailable()
            return json.loads(body)
    except (OSError, URLError, ValueError, UnicodeError, RecursionError) as exc:
        raise BuildUnavailable() from exc


class PublicBuildWatch:
    """One bounded request at a time, with a small per-process cooldown."""
    def __init__(self, fetch=_fetch, clock=time.monotonic):
        self.fetch, self.clock = fetch, clock
        self.lock = threading.Lock()
        self.last_at = float("-inf")
        self.cache = None

    def read(self, run_id):
        run_id = build_run_id(run_id)
        if not self.lock.acquire(blocking=False):
            raise BuildRateLimited()
        try:
            now = self.clock()
            if now - self.last_at < RATE_SECONDS:
                if self.cache is not None and self.cache["run_id"] == run_id:
                    return dict(self.cache)
                raise BuildRateLimited()
            self.cache = None
            self.last_at = now
            self.cache = verified_public_run(run_id, self.fetch(run_id))
            return dict(self.cache)
        finally:
            self.lock.release()


public_build_watch = PublicBuildWatch()
