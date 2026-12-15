# Job Pilot staging build

This branch is for an upload-only Cloudflare Workers Builds connection. It is not the source of production deployments.

- Repository: `shawnfra2013/Thread`; branch: `staging/job-pilot-cloudflare`.
- Existing Worker: `thread-supervised-job-pilot`; root directory: `cloud/job-pilot`.
- Build command can be blank. In Cloudflare's **Deploy command** field use `npx --yes wrangler@4.173.1 versions upload`.
- Keep preview builds off. Enable builds on this selected branch only.
- Do not use `wrangler deploy` for this connection. An uploaded version is not an active deployment. Verify the upload against the exact commit and verify that the previously active version is unchanged. Activation remains a separate approved step and requires runtime parity, the expected bindings, and the Test One evidence gates.

Local verification (from the repository root): `node --test cloud/job-pilot/*.test.mjs cloud/threader-native-identity/*.test.mjs`. Run the same upload command with `--dry-run` from `cloud/job-pilot` to verify bundling without credentials or mutation.

## Upload receipt and acknowledgment (review gate)

A successful build is not an active deployment. The read-only build verifier must match the approved commit, the staging trigger and Worker, the single upload-only version reported by the build, and the version stored on that Worker. It does not request activation.

The build event handler should call `checkpointNativeStagingUpload` through the existing staging-only read connection and reuse the private mailbox outbox. A receipt is keyed by the exact build, commit, version and outcome. Preserve an authenticated delivery acknowledgment from each intended reader, Thread’s Orchestrator and the observer. Do not copy build logs into the mailbox. Before the existing deadline, a missing acknowledgment remains a wait; at the deadline it is a failed handoff. The watchdog, independent of this send, owns deadline reporting. Nobody should manually publish a receipt on Thread’s behalf during a proof run.

The module and offline checks are source-only. Wiring the provider event, read connection, outbox, acknowledgment adapter and watchdog is required before claiming that an uploaded version can be promoted automatically.

## Build-notice handoff

- The native Cloudflare terminal event carries the exact staging commit and build ID. The queue consumer posts one sanitized outcome to the existing private mailbox. It makes no deployment and never treats a successful build as a live version.
- The Orchestrator waits for the expected build ID and commit, then separately verifies the uploaded version, activation approval, and the runtime checkpoint before registration. A notification is not authorization or an acknowledgment.
- A watcher must be subscribed to the private mailbox before the build. The evidence for notification delivery is the matching actual wake, not a queue acknowledgment, GitHub comment, or manual lookup. When the expected notice is absent, keep promotion blocked under its existing gate and report the missing evidence.
- Queue duplicates reconcile against one saved mailbox comment. An uncertain write is not repeated. Do not recreate or broaden the mailbox credential; this staging consumer uses the existing Worker-only binding, which the public repository cannot access.
