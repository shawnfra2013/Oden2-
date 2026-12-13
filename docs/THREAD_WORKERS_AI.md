# Thread: Workers AI pilot

For current rollout evidence across Cloudflare and device apps, see the [Thread release and app status handoff](HANDOFF.md#thread-release-and-app-status--december-13-2026).

Thread's existing providers remain unchanged. This pilot is a separate,
operator-run smoke test. It does not send chat history, files, or bridge data
to Cloudflare. It does not deploy a Worker or enable automatic requests.

## Run once on Workers Free

1. In an existing Cloudflare Free account, open **Workers AI → REST API**.
   Use an account-scoped **Workers AI Read** token; the model endpoint lists
   Read as sufficient. The general setup guide's template may also grant Edit.
   Load the token securely into the process environment as
   `CLOUDFLARE_AUTH_TOKEN` and the account ID as `CLOUDFLARE_ACCOUNT_ID`.
   Do not put either into the command, repository, bridge, or CI logs.
2. Set `THREAD_WORKERS_AI_FREE=1` only for a Workers Free account. This is
   an operator assertion, not an API proof of the plan. Do not upgrade or
   attach AI Gateway billing for the pilot.
3. Run `python -B -m scripts.thread_workers_ai_probe --run` from this checkout.
   The request is a synthetic arithmetic check to IBM Granite 4.0 H Micro, at most 32
   output tokens. At the published rates, even 256 input tokens plus 32 output
   tokens is about 0.72 of the 10,000 free Neurons per day. No retry, redirect
   or fallback is permitted.
4. Record UTC time, checkout revision, and the sanitized receipt in issue #220.
   Only a real, complete response of `5` is a PASS for this probe. Missing usage is unknown,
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

## Hosted Worker (no Samsung or REST token)

The separate `cloud/worker` module uses Cloudflare's native AI binding. GitHub
Actions runs offline tests only; neither GitHub nor CI is the runtime. This
is a private smoke endpoint, not the chat UI or a bridge deployment.

For an approved Free deployment, upload the reviewed revision to the intended
Cloudflare account with the supplied Wrangler config (or the equivalent
dashboard settings). The code defaults to disabled with no public Worker URL
or preview. In Cloudflare, install a new random 32+ character URL-safe
`THREAD_PROBE_SECRET` as a Worker **secret**. Do not reuse the REST token or an
account password. Set `THREAD_FREE_PILOT=1` only on Workers Free and use an
authorized test route. Before the live test, prove a missing bearer returns 401
and causes no inference. Then send one authenticated POST to `/probe` with no
body or query. HTTP 200 with the PASS receipt proves a real binding reply;
503 or 502 is not a pass. Log the revision and sanitized outcome in #220.
After the pilot, remove the test route or turn the flag off. No scheduled
calls, account credentials, or task execution are necessary.

[AI binding documentation](https://developers.cloudflare.com/workers-ai/configuration/bindings/)
· [Endpoint permissions](https://developers.cloudflare.com/api/ai/methods/run-model/)


## Observed provider response

On December 13, a real Free-tier REST request returned `5` to the synthetic
question, reporting 44 input tokens and 2 output tokens. The observed output
was `choices[0].message.content` with `finish_reason=stop`, not the
`response` field in the model docs. The probe accepts the documented direct
text or a single completed chat choice and rejects wrong or truncated
answers. This REST result is not a live Worker or GitHub orchestration result.


## Probe receipts and logs

Once the logging revision is deployed, a request that passes the guard logs
one record containing its generated receipt ID, status, and fixed reason
if relevant. The same ID appears in the HTTP response. The handler never
logs authorization, prompts, provider messages, or raw exceptions. Unauthenticated
and malformed requests are not logged by the handler. Worker invocation
logging and traces are off for this short pilot. If ingress never reaches the
Worker, expect no application receipt; diagnose that separately rather than
reporting that the logs prove zero failures.


## What Thread knows about this runtime

Authenticated `GET /about` reads actual runtime switches and binding
availability without spending inference. `configured_not_verified` is not a
live reply. It reports that the Cloudflare pilot is device-independent and
does not yet run general chat, write to GitHub, edit memory, change its own
source, or train. The local Workstation and iPhone remain separate surfaces.

For future self-improvement, reuse the [supervised collaboration framework](COLLABORATION_FRAMEWORK.md)
against the current GitHub checkout. Start by having an authorized worker
propose a narrow patch on an isolated branch; an independent verifier must
record exact-revision checks. Thread should never auto-merge, deploy, change
permissions or train live weights as a consequence of a proposal.

Live ingress regression: the deployed Worker returned HTTP 401 to the
anonymous POST, then HTTP 400 to the authenticated bodyless POST because
Cloudflare exposed it as an empty stream. The repair reads only enough
to prove EOF and still rejects any bytes, including whitespace. This
failure never reached the inference binding. The [protected hosted reply and matching log](https://github.com/shawnfra2013/Oden2-/issues/220#issuecomment-7668624135)
then passed on the recorded deployment revision. This does not prove job
execution; see the separate supervised-job staging record.
