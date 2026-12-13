# Thread: Workers AI pilot

Thread's existing providers remain unchanged. This pilot is a separate,
operator-run smoke test. It does not send chat history, files, or bridge data
to Cloudflare. It does not deploy a Worker or enable automatic requests.

## Run once on Workers Free

1. In an existing Cloudflare Free account, open **Workers AI → REST API**.
   Use its account-scoped token template with **Workers AI Read and Edit**.
   Load the token securely into the process environment as
   `CLOUDFLARE_AUTH_TOKEN` and the account ID as `CLOUDFLARE_ACCOUNT_ID`.
   Do not put either into the command, repository, bridge, or CI logs.
2. Set `THREAD_WORKERS_AI_FREE=1` only for a Workers Free account. This is
   an operator assertion, not an API proof of the plan. Do not upgrade or
   attach AI Gateway billing for the pilot.
3. Run `python -B -m scripts.thread_workers_ai_probe --run` from this checkout.
   The request is a synthetic marker to IBM Granite 4.0 H Micro, at most 32
   output tokens. At the published rates, even 256 input tokens plus 32 output
   tokens is about 0.72 of the 10,000 free Neurons per day. No retry, redirect
   or fallback is permitted.
4. Record UTC time, checkout revision, and the sanitized receipt in issue #220.
   Only a real exact-marker response is a live PASS. Missing usage is unknown,
   not zero. Fixture tests are not live evidence. Do not enable general chat,
   background inference or bridge routing based on fixtures alone.

A missing flag or invalid configuration is BLOCKED without a request.
Authentication, quota/rate, transport and invalid-text failures are nonzero
and never trigger another model. If a request times out, check usage before
manually trying again. Unset the temporary environment variables after the test.
The script makes no persistent configuration changes.

References: [Cloudflare REST API](https://developers.cloudflare.com/workers-ai/get-started/rest-api/),
[Granite model](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/),
[Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).
