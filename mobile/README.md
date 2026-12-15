# Thread Mobile for iPhone

The source of truth for supported transports is [current Thread runtime](../docs/ODIN_RUNTIME.md). To replace an old saved URL or Home Screen shortcut, follow [iPhone shortcut cutover](../docs/SHORTCUT_CUTOVER.md). The public dashboard status is **not** a private-device heartbeat. The iPhone over-cellular test remains open in [issue #69](https://github.com/shawnfra2013/Thread/issues/69); verify the private network and HTTPS route before considering a Home Screen shortcut complete.

The dashboard shows sanitized GitHub status and keeps optional device chat and
online chat in separate routes. For device checks without setting up a dashboard,
open the [private GitHub mailbox](https://github.com/shawnfra2013/Thread-Private-Bridge/actions/workflows/odin-private-mailbox.yml) in Safari and sign in to GitHub.

## Serve the dashboard

Run `npm ci --prefix mobile` and `npm start --prefix mobile` with Node 22 or
newer. The Node process listens on `127.0.0.1:8780` by default. Set
`ODIN_MOBILE_PORT` to override the port. Serve that listener behind the
operator's authenticated network or HTTPS reverse proxy. Use the actual
HTTPS address with no trailing slash for `ODIN_CONTROL_ORIGIN`.

Open the HTTPS address in Safari, then use Share → Add to Home Screen.
Open the installed shortcut and select **Remember this browser** there to obtain its browser ID. Approve it
on the host using `ODIN_TRUSTED_BROWSER_ID` to reuse the browser's session
across visits. Alternatively, unlock private access with the configured
`ODIN_CONTROL_ACCESS_TOKEN`, which has an encrypted browser vault option.
On reopen, the viewer tries its approved browser cookie automatically. If that fails and a vault was previously saved at this origin, enter its local unlock password. Clearing website data removes both. Repeat browser approval on the same HTTPS address if needed. Never paste the token into chat.

An approval belongs to its origin. Set up the new origin once when moving
from the old dashboard.

| Feature | Host configuration |
| --- | --- |
| Private access | `ODIN_CONTROL_ORIGIN`, plus `ODIN_TRUSTED_BROWSER_ID` or `ODIN_CONTROL_ACCESS_TOKEN` |
| Encrypted on-device model chat | `ODIN_PRIVATE_MAILBOX_TOKEN`, and the [Thread model and key setup](../docs/OFFLINE_CHAT.md) |
| Optional public diagnostic mailbox submission | `ODIN_GITHUB_TOKEN`, and an explicitly enrolled public diagnostic service |
| Optional paid online chat | `OPENAI_API_KEY`, `ODIN_OPENAI_MODEL`, positive `ODIN_CLOUD_CHAT_DAILY_LIMIT`, and a durable TLS Redis ledger configured as `ODIN_CHAT_REDIS_URL` |

**Offline-first encrypted chat (source behavior):** After the user approves a send, the browser saves its sealed request ID and ciphertext in IndexedDB before submitting. If the connection drops, the same request may be checked again after reconnect without creating a new ID; the browser's online event retries only an existing saved request while unlocked and in local-device mode. An expired or rejected receipt now reports a fixed failure state, retaining the encrypted draft until the user explicitly dismisses it. No automatic new prompt, plaintext transfer, repeated paid call or device command is introduced. This is browser/source behavior, not proof of the iPhone cellular route; verify it with a real paired phone and [issue #78](https://github.com/shawnfra2013/Thread/issues/78).

Phone refresh reads dashboard and GitHub data. Open the private workflow to
request a new device receipt. The legacy message composer, service restart
buttons and wake endpoint are retired. A mobile host is optional for Thread
local chat, private GitHub checks, and normal updates.

## Toker: private credential intake

Toker stays visible in private controls. The masked input is disabled until the HTTPS origin is configured, the browser is already approved, and it also matches the explicitly designated owner browser. This is separate from the device access-token field and never calls a model or uses browser storage.

The first destination is Cloudflare Build Reader. The server verifies the token against one configured Thread staging build and exact version, then saves it encrypted with AES-256-GCM in a dedicated TLS Redis store for one hour. A second token cannot replace an existing record. Verification does not enumerate the token's permissions; the owner must choose only Workers CI Read. Ordinary chat, generic bearer sessions and cross-origin requests cannot store a token.

Disabled by default. Backend bindings are `THREAD_CREDENTIAL_INTAKE`, `THREAD_OWNER_BROWSER_ID`, `THREAD_CREDENTIAL_REDIS_URL`, `THREAD_CREDENTIAL_WRAP_KEY`, `THREAD_CLOUDFLARE_ACCOUNT_ID`, and the three exact `THREAD_CREDENTIAL_PROBE_*` identifiers. Use an independent 256-bit wrapping key and a separate secure vault Redis endpoint. Never put any of these secret values into Git. Do not configure request-body collection on this route.

The separate service-only proof endpoint verifies the same exact build and returns a receipt, never the token, using a dedicated `THREAD_CREDENTIAL_VERIFIER_TOKEN`. A successful save receipt is not a promotion approval or an Orchestrator acknowledgment. Before live use, verify the private handler configuration, consumer authentication and receipt acknowledgment, and verify usability on the iPhone with dummy data. No runtime deployment is implied by this source change.
