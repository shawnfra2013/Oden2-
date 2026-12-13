# Current changes

> Historical record: names, commands, and links reflect the date of the evidence. See [Thread naming history](docs/THREAD_NAMING.md) for current terminology.


For historical changes, see [the archived changelog](docs/archive/CHANGELOG_before_2026-11-22.md). Historical records are not current deployment instructions.

## November 23, 2026 — protected `ai` portal and verified mailbox auditor repair

- Merged [PR #153](https://github.com/shawnfra2013/Oden2-/pull/153) at `312a075fab3a931af3d68d39c6b708bd7c300f28` with Odin Checks, browser and CodeQL source PASS: optional `ai`/`AI`/`Ai`/`aI` Bash hook, preserving the original executable and reusing existing colorful dashboard [#149](https://github.com/shawnfra2013/Oden2-/pull/149). Offline chat and explicit hosted mode are separate; no automatic paid call, service, or shell-profile installation occurred. Duplicate [PR #150](https://github.com/shawnfra2013/Oden2-/pull/150) was closed unmerged.
- Merged [PR #152](https://github.com/shawnfra2013/Oden2-/pull/152), correcting the existing mailbox auditor's failure to recognize its own allowlisted action. **Physical after-update audit** `b7102026112315194000000000000004` at 15:20:36 UTC reported 5 matched, 1 pending, 0 malformed and 0 incidents on device-reported SHA `15e0c09...`.
- Merged [PR #154](https://github.com/shawnfra2013/Oden2-/pull/154) source-only for a safe, allowlisted `mailbox_migration_preview`; no arbitrary commands, state copy or service change. It cannot be invoked until the new code is actually loaded on the handheld. Source passing and device migration remain independent.


## November 23, 2026 — read-only colorful terminal and live mailbox evidence

- Merged [issue #148 terminal dashboard](https://github.com/shawnfra2013/Oden2-/issues/148) in [PR #149](https://github.com/shawnfra2013/Oden2-/pull/149) (source commit `a692b5fe9a63da045a104ade9dcc56920d440777`, exact-head CI PASS): dependency-free ANSI read-only Termux status/watch, runit/PIDs, canonical mailbox PID/cwd preflight, task queue, local trace and exact-main public GitHub CI/issues, with controlled refresh rate. No installer, alias replacement or service restart.
- Physical issue #71 private transport independently returned `ping` request `b7102026112314520000000000000001`, status complete and alive=true at **14:53:18 UTC**, reporting PID 31499 and source `0a9538a0a02576a70faaf4c4691c276ab1d338ad`. A distinct `mailbox_audit` request `b7112026112314552400000000000001` completed at **14:56:39 UTC** with one matched and one pending, zero recorded incidents and stalls. These prove bounded device responses, not a canonical launcher's current filesystem path or installed terminal dashboard.
- The expired earlier ping `3c63d6ac4953bba8df7c5f66aa18bda0` was recorded at 14:48:25 UTC, not a liveness PASS. A physical state-preserving migration remains subject to fresh read-only preflight and separate operator approval.

## November 23, 2026 — five free-first agentic upgrades (source-only)

- **Communication:** [PR #143](https://github.com/shawnfra2013/Oden2-/pull/143) adds a matching, freshness-gated private ping verifier; the existing private manual workflow remains the trigger. Live Odin remained UNVERIFIED after a pending request, so no physical liveness claim is made.
- **Coding delegation:** [PR #144](https://github.com/shawnfra2013/Oden2-/pull/144) adds a contract/SHA/clean-checkout preflight for an expressly attached coding agent. It cannot launch Codespaces or execute a task.
- **Proof timeline:** [PR #135](https://github.com/shawnfra2013/Oden2-/pull/135) validates event/run correlation; [#138](https://github.com/shawnfra2013/Oden2-/pull/138) gates supervision evidence on timestamp freshness; [#146](https://github.com/shawnfra2013/Oden2-/pull/146) renders a claimed-stage timeline without calling it authenticated agent action.
- **Measurable learning:** [#136](https://github.com/shawnfra2013/Oden2-/pull/136) checks two-round repair and changed SHAs; [#137](https://github.com/shawnfra2013/Oden2-/pull/137) compares bounded held-out pass counts; [#146](https://github.com/shawnfra2013/Oden2-/pull/146) presents the counts. No independently measured Odin improvement or weight update is claimed.
- **Offline-first phone:** [#145](https://github.com/shawnfra2013/Oden2-/pull/145) preserves a previously approved encrypted request across a network dropout, retries it after reconnect and displays explicit expired/rejected response states without exposing private content. Real iPhone cellular test pending.
- All related PR-head source checks passed before merge; verify the final exact-main-SHA push checks separately. Source changes do not reload Termux processes or approve device deployment.

## November 23, 2026 — consolidated agent operating instructions (merged PR #142)

- Established one [read-first collaboration guide](docs/WORK_WITH_ODIN.md), linked from the coding agent entry point, README, workflow, architecture, memory, runtime, and handoff. The guide states the verified GitHub ↔ private mailbox ↔ Odin path, bounded command receipts, current ChatGPT watcher/event limitations, source/agent/device evidence stages, and free-first Codespaces delegation. This documentation and its SQLite source allowlist were merged after source review, but are not an Odin device install or permanent ChatGPT terminal.
- Reconciled prior communication-handoff proposal [PR #139](https://github.com/shawnfra2013/Oden2-/pull/139) under the single [PR #142](https://github.com/shawnfra2013/Oden2-/pull/142). Historical failure and request IDs remain preserved in existing dated audits. GitHub exact-head CI validates the documentation; live mailbox/phone/agent action requires separate evidence.

## November 23, 2026 — live device-to-GitHub testing and supervised source fixes

- Coding critic lessons now produce fixed-category, target-bound advisory feedback, loaded on the next authorized proposal with no additional inference request. The immutable full review stays separate; the lesson cache is local and not weight fine-tuning.

- Added evidence-bound coding critique for isolated model proposals (no-op changes, broken public APIs, changed signatures, newly introduced risky APIs). The task worker now records the immutable, metadata-only critique and blocks routine `proposal_ready` for flagged work; it makes no inference call or model-weight update. The existing reviewed `train_adapter.py` can create a **candidate** LoRA adapter but cannot prove better coding without unseen functional tests and separate approval. See [coding/training gates](docs/ODIN_CODER_TRAINING.md).

- Added an operator-controlled private mailbox state and launcher migration utility with dry-run gates, exclusive migration lock, full state preservation, and service-only rollback behavior; device execution requires a separate explicit command and acceptance.
- [PR #128](https://github.com/shawnfra2013/Oden2-/pull/128) merged: fix the physical SQLite test connection warning and improve retrieved incident relevance, preserving code-fence and word boundaries; physical retest pending.
- [PR #123](https://github.com/shawnfra2013/Oden2-/pull/123): SQLite FTS5 search of approved Git project-memory notes plus automatic, bounded **untrusted background context** in the existing orchestrator. No extra model request; real Android recall not yet checked.
- [PR #124](https://github.com/shawnfra2013/Oden2-/pull/124): read-only Actions artifact for immutable ODIN-HOUR GitHub PR-event head SHA. First live test failed on an old PR base checkout ([run 45147217823](https://github.com/shawnfra2013/Oden2-/actions/runs/45147217823)); [PR #125](https://github.com/shawnfra2013/Oden2-/pull/125) corrected the trusted checkout to `main`. Retest [run 45148206068](https://github.com/shawnfra2013/Oden2-/actions/runs/45148206068) captured the exact event SHA and uploaded the redacted artifact. Work event-delivery SHA remains separate.
- [PR #126](https://github.com/shawnfra2013/Oden2-/pull/126): best-effort, bounded, append-only **local private bridge response trace**, keyed by request ID and local SHA with redacted timing and status. Existing reply delivery remains independent of trace logging. Physical service reload/acceptance pending.
- [PR #104](https://github.com/shawnfra2013/Oden2-/pull/104): terminal-only source test runner for Termux and optional GitHub Codespaces; local structured source receipts, no editor dependency.
- [PR #109](https://github.com/shawnfra2013/Oden2-/pull/109): offline-to-private GitHub receipt synchronization with durable local preservation, idempotent replay and bounded validation. **Real Odin acceptance:** source receipts `8642f52105aa4508830d906c6cbc472d` and `f0935b4308f74c51a32a014bbec3390b` arrived in the private outbox, one after an offline interval.
- The physical private bridge also accepted a newly issued read-only `ping` and returned a matching response (request `6bd037ac91e44aa09cb831f1d75e8f02`). These observations prove bounded messaging at their receipt times, not an interactive remote terminal.
- [PR #110](https://github.com/shawnfra2013/Oden2-/pull/110): fix disposable mailbox integration tests that accidentally inherited the live offline receipt directory. The physical `regression_details` request identified one failing recovery assertion, while source CI had passed with an empty queue.
- [PR #112](https://github.com/shawnfra2013/Oden2-/pull/112): accept a single paired Markdown backtick wrapper around a valid local coding expression; Odin had returned the correct expression with HTTP 200 but the older parser classified it as a mismatch.
- [PR #111](https://github.com/shawnfra2013/Oden2-/pull/111): first coordination module, exclusive local source task leases with SQLite transactions, stale SHA detection, path and branch conflicts, and concurrency tests. Cross-machine coordination and agent-authenticated work remain separate.
- [PR #116](https://github.com/shawnfra2013/Oden2-/pull/116) merged: explicit local feedback-tool presentation receipts and private mailbox metadata uploader, preserving immutable IDs, offline retry and a strict separation between tool display and authenticated agent action. Physical usage remains pending.
- [PR #115](https://github.com/shawnfra2013/Oden2-/pull/115) merged: a private-only fixed `mailbox_audit` request for redacted read-only diagnostics without arbitrary terminal access. Reviewed source CI passed; physical invocation requires an approved device rollout.
- [PR #114](https://github.com/shawnfra2013/Oden2-/pull/114) merged: bounded read-only mailbox incident auditor and append-only local snapshots; detects stale, orphaned, mismatched, malformed, unexpected-completion and future-timestamp cases without printing private content.
- Recorded the eight-request stress test (8/8 completed over two 60-second polling cycles) in the [collaboration trial ledger](docs/audits/ODIN_COLLABORATION_TRIAL_2026-11-23.md). The current ChatGPT review watch is hourly; no instant wake-on-push is claimed.
- Following an actual Termux diagnostic, confirmed the private mailbox launcher and live process cwd pointed to temporary `odin-pr45-test.iwGRYw` despite a clean/current canonical checkout. Added a device-preflight guard requiring both launcher and running process to use the canonical repository; separate approval and migration of private state remain required.
- Live private `staging_probe` and workstation health passed. Local-source query matched. A bounded `shell` action was rejected. Private review feedback was **stored and acknowledged, not executed**. The nine-case practice set reported finished, not a new coding session.
- **Open:** install the reviewed fixes on the actual handheld with the operator's approval; rerun the device regression and coding challenge; prove feedback read by the local coding agent and subsequent agent-produced PR; separately validate remote shell permissions and iPhone cellular connectivity.

## November 22, 2026 — operating-system and documentation reset

- Established [the canonical runtime guide](docs/ODIN_RUNTIME.md), [decisions](docs/DECISIONS.md), [issue-based task board](docs/TASK_BOARD.md), [release gates](docs/RELEASE_GATES.md), [status](docs/PROJECT_STATUS.md), and [handoff](docs/HANDOFF.md).
- Archived previous milestones and dated progress snapshots without deleting audit evidence.
- Added active-document consistency checks and a GitHub Actions status/handoff artifact workflow.
- Retained internal compatibility identifiers. User-facing name: **Odin Local Workstation**.
- A reviewed GitHub commit does not itself verify handheld installation or the iPhone viewer.

The canonical runtime and rollout instructions are in [the current runtime guide](docs/ODIN_RUNTIME.md).
