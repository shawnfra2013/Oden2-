# Threader native run identity: review-only verifier

GitHub-hosted check jobs already use GitHub's built-in short-lived token to
post a private completion. This separate component verifies a GitHub-issued
OIDC proof for one approved staging request. It does not create an App PEM,
enable an endpoint, request token permissions, or replace the receipt/wake
check. GitHub Actions issues OIDC identity to the Actions runner, not to an
unrelated Cloudflare process.

The staging operator supplies pins independently of the request: numeric
repository, owner and actor IDs, workflow path and exact revision, run ID, and
source-check revision. The expected audience ties the request to that run and
source revision. The verifier uses only the fixed GitHub public keys endpoint,
verifies the signature, checks freshness and rejects out-of-scope claims before
calling the replay guard.

The staging consumer must provide shared durable storage enforcing one claim
per approved run and unique nonce in one transaction. Keep the run claim
through the proof's lifetime and until that approval can no longer accept a
fresh token; do not delete it just because the first token expired. A safety
block or uncertain result is reported, not retried. Never persist or log the
raw token. The supplied tests use disposable fixture keys, not reusable
credentials.

Before adoption: separately approve a single owner-triggered private staging
test with `id-token: write` only on the specific job. Match the accepted proof
to the intended run and result, then verify a wrong run and a replay are
rejected. Keep all production and GitHub App permissions unchanged. This
module is not wired to any runtime.

## GitHub-only integration proof

The isolated private proof branch may opt into the fixed staging workflow
and push event. No other branch or workflow is admitted by that mode. Both
GitHub default subject encodings are supported only when the independently
pinned numeric repo and owner claims match. The integration runner requests
one short-lived identity, checks the matching and wrong audience cases, then
rejects a repeat claim before posting one private bot receipt. The receiver
checks the exact workflow run and comment independently. This does not prove
a Cloudflare deployment or durable cross-process claim in that runtime.
