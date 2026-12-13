"""One operator-initiated Workers AI smoke test; never called by Thread chat."""
import argparse
import json
import os
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

MODEL = "@cf/ibm-granite/granite-4.0-h-micro"
PROMPT = "What is 2 + 3? Reply with just the number."
MAX_BYTES = 65536
MAX_TOKENS = 32
TIMEOUT_SECONDS = 12


class ProbeError(RuntimeError):
    """A fixed reason safe to print without provider output or credentials."""

    def __init__(self, reason, *, blocked=False, http_status=None):
        super().__init__(reason)
        self.blocked = blocked
        self.http_status = http_status


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _send(request):
    with build_opener(_NoRedirect()).open(request, timeout=TIMEOUT_SECONDS) as response:
        return response.read(MAX_BYTES + 1)


def run(env):
    """Perform one request, with no write to disk and no provider fallback."""
    if env.get("THREAD_WORKERS_AI_FREE") != "1":
        raise ProbeError("workers_free_not_enabled", blocked=True)
    account = env.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = env.get("CLOUDFLARE_AUTH_TOKEN", "").strip()
    if not re.fullmatch(r"[0-9a-fA-F]{32}", account):
        raise ProbeError("account_id_missing_or_invalid", blocked=True)
    if not re.fullmatch(r"[A-Za-z0-9._~-]{1,256}", token):
        raise ProbeError("token_missing_or_invalid", blocked=True)

    request = Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{MODEL}",
        data=json.dumps({"messages": [{"role": "user", "content": PROMPT}],
                         "max_tokens": MAX_TOKENS, "temperature": 0.1, "stream": False}).encode(),
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        body = _send(request)
    except HTTPError as exc:
        exc.close()
        reason = {401: "authentication", 403: "permission_or_plan",
                  404: "model_unavailable", 429: "quota_or_rate_limit"}
        if 300 <= exc.code < 400:
            raise ProbeError("redirect_refused", http_status=exc.code) from None
        raise ProbeError(reason.get(exc.code, "provider_http_error"),
                         http_status=exc.code) from None
    except (URLError, OSError, TimeoutError):
        raise ProbeError("network_error") from None

    if len(body) > MAX_BYTES:
        raise ProbeError("response_too_large")
    try:
        data = json.loads(body)
    except (ValueError, RecursionError):
        raise ProbeError("invalid_response") from None
    if not isinstance(data, dict):
        raise ProbeError("invalid_response")
    if data.get("success") is not True:
        raise ProbeError("provider_rejected")
    result = data.get("result")
    if not isinstance(result, dict):
        raise ProbeError("invalid_response")
    answer = result.get("response")
    if "choices" in result:
        choices = result["choices"]
        choice = choices[0] if isinstance(choices, list) and len(choices) == 1 else None
        if not isinstance(choice, dict) or choice.get("finish_reason") != "stop":
            raise ProbeError("incomplete_reply")
        message = choice.get("message")
        answer = message.get("content") if isinstance(message, dict) else None
    if not isinstance(answer, str):
        raise ProbeError("invalid_response")
    if answer.strip() != "5":
        raise ProbeError("unexpected_reply")

    usage = result.get("usage")
    receipt = {"status": "PASS", "provider": "workers_ai", "model": MODEL}
    if isinstance(usage, dict):
        counts = {key: usage[key] for key in ("prompt_tokens", "completion_tokens")
                  if type(usage.get(key)) is int and 0 <= usage[key] <= 1_000_000}
        if counts:
            receipt["usage"] = counts
    return receipt


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run", action="store_true", help="Allow exactly one live API request")
    args = parser.parse_args(argv)
    try:
        if not args.run:
            raise ProbeError("explicit_run_required", blocked=True)
        receipt = run(os.environ)
    except ProbeError as exc:
        receipt = {"status": "BLOCKED" if exc.blocked else "FAIL",
                   "provider": "workers_ai", "reason": str(exc)}
        if exc.http_status is not None:
            receipt["http_status"] = exc.http_status
        print(json.dumps(receipt, sort_keys=True))
        return 2 if exc.blocked else 1
    print(json.dumps(receipt, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
