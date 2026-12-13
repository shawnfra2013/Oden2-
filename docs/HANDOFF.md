# Odin — current session handoff

## Thread Workers AI pilot — December 13

[Issue #220](https://github.com/shawnfra2013/Oden2-/issues/220) tracks the
[one-request probe](THREAD_WORKERS_AI.md) and the separate
[supervised cloud job](THREAD_SUPERVISED_JOB.md). The protected inference
Worker returned a real reply and a matching log; the Workers AI binding
does not require a device or REST token. [Hosted staging recovery and
rollback](https://github.com/shawnfra2013/Oden2-/issues/220#issuecomment-7669617224)
passed on source `fd48a365df6da8c75f9b932d91c6272d19ab7960`: one fixed
job, discarded acknowledgment, replay reconciliation and two preserved
receipts after rollback. Staging access is off. This is not general chat,
production job deployment, autonomous execution, or proof of iPhone use.

## Thread release and app status — December 13, 2026

This is the cross-surface handoff for the current cloud and snapshot work.
Earlier sections below are historical checkpoints, not current install claims.
No desktop, handheld, or mobile deployment was made as part of this update.

| Surface | Verified evidence | Still not verified or not changed |
| --- | --- | --- |
| GitHub source | [Draft #221](https://github.com/shawnfra2013/Oden2-/pull/221) at `cbaf560b68ad6e9e5350453adb87e19444c183e5` passed project, browser, CodeQL and project snapshot checks. | Draft only; not merged. Validate the provenance and freshness of each new artifact before use. |
| Cloudflare inference | The protected inference pilot [returned a real reply with a matching log](https://github.com/shawnfra2013/Oden2-/issues/220#issuecomment-7668624135). Active version `ba5461d5-910b-48cf-a474-3259d0634c88` was checked again on December 13; preview URLs are off. | Fixed probe only. No general chat, no new model default, no device dependency. |
| Cloudflare supervised jobs | [Hosted One-Start and live delivery](THREAD_SUPERVISED_JOB.md#verified-staged-delivery) used real exact-revision evidence. One job finished without manual Advance, and one private notification arrived and matched its report 2.6 seconds later. The route, previews and switches were turned off after the test. | Hosted mid-job interruption and production use remain unverified. This did not prove automatic wake by every sender or GitHub App access. |
| Samsung Windows Workstation | Dated [local acceptance in #201](https://github.com/shawnfra2013/Oden2-/issues/201#issuecomment-7653213525) recorded a fixed readiness job completing with three ordered receipts. Use [Samsung's separate open-items register](https://github.com/shawnfra2013/Oden2-/pull/179) for Windows work. | No installation, fresh process check, or cloud-job integration was performed for #221. |
| AYN Odin 2 handheld | The historical Termux mailbox receipts are documented below and in the [private mailbox runbook](ODIN_GITHUB_BRIDGE.md). This is a device path, not the cloud runtime. | No fresh handheld receipt or install was part of #221. |
| iPhone | The separate iPhone-oriented local-chat Site is published with restricted access; hosting metadata was checked December 13. [Repository mobile guide](../mobile/README.md) covers a separate mobile surface. | No new publication, physical iPhone acceptance, or shared cloud-job status was verified for this release. |

Source checks, staging evidence, installation and real target acceptance stay
distinct. See [the evidence trail and staged roadmap](https://github.com/shawnfra2013/Oden2-/issues/220).
### Next gate: Thread's own GitHub identity
Reuse [#190](https://github.com/shawnfra2013/Oden2-/issues/190) for the
GitHub App, not another bridge. Start with a private, owner-installed App
on only the private bridge repo, **Pull requests: Read and write**, and no
additional repository permissions beyond required Metadata. Use the
[installation token exchange](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app)
outside model context. Keep the App signing key in a server-side secret,
not in Git, chat or receipts; minted tokens expire after an hour. Pin the
installation and repository IDs and the expected bot identity. The current
relay accepts the owner's identity, so prove both the new sender's comment
and that the receiver actually accepts an event from that bot before removing
the temporary token. An expired or revoked credential must produce a visible
block, not a fallback or a second send. Source repo write access is a separate
gate: supervised work branch and draft PR only, protected main, no auto-merge.
No App registration or grant is implied by this plan.

### Response contract for workers
On a direct request, acknowledge as soon as intake accepts or rejects it,
without waiting for the whole job. Report **running**, **done**, **blocked**
or **failed**, with the next action and evidence or a clear unknown. Track
request ID, verified target, revision, accepted time and last observation.
Acknowledge intake separately from completion; a received message is not
proof of task execution. If the intake or delivery deadline passes, make it
visible as unverified and reconcile the same ID before any retry. Send a
notification only for an actionable blocker or an agreed outcome. Test a
successful request, a dead worker and a duplicate before calling this behavior
supported for a new worker.

Keep changes to the deployable artifacts and the table above synchronized on
future approved releases. Do not copy private service URLs or credentials here.

The November checkpoint below is historical. Use the current Git revision and the timestamped snapshot workflow for new sessions.

## November 23 — Verified GitHub repair merges (source only)

At public `main` **`4cc3dcd0e1b267c3a8f0741ba071ca913b8f9385`** the following independent source repairs were merged after exact PR-head GitHub Actions `Odin Checks`, `Offline chat browser acceptance` and `Odin CodeQL Security Scan` each completed **success**: [#165](https://github.com/shawnfra2013/Oden2-/pull/165) (`f1328903fbc1caedaa69d263041b426b9a4316f3`, reject padded milestone evidence references), [#166](https://github.com/shawnfra2013/Oden2-/pull/166) (`13a0a9c1236516151126ccdd6152ee5d61dda381`, keep valid Unicode feedback readable and reject invalid Unicode), and [#168](https://github.com/shawnfra2013/Oden2-/pull/168) (`4cc3dcd0e1b267c3a8f0741ba071ca913b8f9385`, correct #79 local inference task-board evidence). The event-evidence workflow was skipped on these heads and is not counted as a pass. **These are source merges, not Odin installation or physical agent-read verification.**

**Still open:** [#140](https://github.com/shawnfra2013/Oden2-/pull/140) FTS5 cache-integrity work needs rebasing/independent current-base tests; [#167](https://github.com/shawnfra2013/Oden2-/pull/167) Full Sweep documentation is based on older source and needs reconciliation with later receipt observations before merge. The historical `full_sweep` receipt `b710202611231906400000000000000f` at **2026-11-23T19:07:21Z** reported `alive=true`, but `result.overall=FAIL` due to one expired earlier ping. Do not erase that failure or repeat the completed mailbox migration. No new physical receipt for the merged source revisions was obtained in this source-only repair session. Exact current installed Odin SHA, disconnected local inference, iPhone cellular and authenticated coding-agent action remain **UNVERIFIED**.

## November 23 — Full Sweep physical round trip verified; expired request retained

**Live Full Sweep acceptance at GitHub main `e2c8db406959913388100682247e3403ff52786a`:** Owner's Termux read-only output reported matching local SHA, mailbox service PID **9135** and GitHub HTTP **200**. Existing private ping `b710202611231853200000000000000e` completed **2026-11-23T19:05:03Z**, `alive=true`, PID 9135, same revision. One new private `full_sweep` request `b710202611231906400000000000000f` returned its exact matching `status=complete` receipt **2026-11-23T19:07:21Z**, `alive=true`, PID 9135, matching revision, no device changes, duration 4591 ms. Four reported supervised services, canonical mailbox cwd, local workstation, local model TCP and source consistency all **PASS**; queue **0 pending / 0 running**. Exact main's four CI checks also passed. **The one-action device round trip is VERIFIED.** However its audit found **one historical expired ping** (`b710202611231830350000000000000d`, expired at 18:45:35Z and answered as `status=expired` at 19:05:01Z), so `mailbox.status=FAIL` and `result.overall=FAIL` are correct and must not be hidden. Audit `considered=3`, `matched=1`, `pending=1` (the current unresponded self-request when audited), `expired=1`, `incident_count=1`. The later ping and Full Sweep both completed after service recovery. The snapshot does not independently verify a model response, Wi-Fi-disabled offline inference, Tailscale HTTPS, iPhone cellular, reboot persistence or agent action. A one-click Full Sweep option in the existing **private GitHub workflow UI** remains a separate integration task. [Full evidence: issue #148](https://github.com/shawnfra2013/Oden2-/issues/148), [release context #71](https://github.com/shawnfra2013/Oden2-/issues/71).


## November 23 physical local-model success and Issue #148 one-action sweep

**Operator-submitted device result:** `ODIN_STAGE5_PROVIDER=local ODIN_STAGE5_ENABLE_AI=1 python -B scripts/odin_chat.py --once "Reply with exactly ODIN_LOCAL_OK."` returned `Odin AI CLI | provider=local` and `Odin: ODIN_LOCAL_OK`. **Real local-provider inference PASS**, unlike prior readiness-only checks. This turn was not observed with Wi-Fi/mobile network disconnected; disconnected-network acceptance, encrypted phone route and the separate original `ai` orchestrator's actual conversation remain **UNVERIFIED**. The preceding original `ai` startup/exit and memory-import regression test passed physically on the same date, as recorded in [#71](https://github.com/shawnfra2013/Oden2-/issues/71).

**Full Sweep source initiative:** [#148](https://github.com/shawnfra2013/Oden2-/issues/148) now tracks one fixed private `full_sweep` round-trip action, not a new relay. Review exact-head CI and obtain a separately approved physical source rollout before treating a merged action as available on Odin. The old ping and audit remain valid. No model invocation, service changes or phone acceptance are implicit.


## November 23 — Issue #71 physically migrated and independently verified

**Approved physical action:** The owner ran the guarded local `scripts/odin_mailbox_migrate.py` at canonical `~/odin-workspace` for exact target `1e3f309e6b7b3f84b1a9dc96524b9ace0b369dc2` with explicit `--apply --confirm MIGRATE-ODIN-MAILBOX`. Termux reported `status=MIGRATED`, new PID **9200**, `old_private_state_preserved=true`, and a launcher backup under the private local `~/.odin-preservation/` directory. The local `sv status` reported PID 9200 running. Physical `odin_preflight.py --mode device` returned **11 PASS, 0 FAIL, 5 UNVERIFIED**, including `private_mailbox_runtime_checkout=PASS` (both launcher and live process use canonical checkout), all four reported runit services, local HTTP and local model TCP. Its five UNVERIFIED gates were Tailscale CLI state, remote main comparison, actual model inference, Tailscale HTTPS, and iPhone cellular. Local inference and smartphone routing remain untested.

**Post-migration independently matched private receipts (all November 23 UTC):**
- Ping request `b710202611231656320000000000000a` responded **16:57:01Z** with `action=ping`, `status=complete`, `alive=true`, **PID 9200**, `revision=1e3f309e6b7b3f84b1a9dc96524b9ace0b369dc2`. This matched the observed GitHub main SHA with all four exact-main source CI checks successful.
- Read-only migration-preview request `b710202611231657000000000000000b` responded **16:58:07Z** with `preflight_status=ALREADY_CANONICAL`, `canonical_checkout_confirmed=true`, `pid=9200`, matching exact revision and `device_change_performed=false`. This independently proves the *current running* mailbox process now uses the canonical checkout.
- Metadata audit request `b710202611231657130000000000000c` responded **16:58:15Z** `status=complete`, revision `1e3f309...`, with **6 matched, 1 pending, 0 malformed, 0 stalled, 0 expired, 0 rejected, 0 audit incidents** among 7 considered. The one pending request was part of the audit snapshot; do not mark it failed or infer future status. `agent_read_verified=false`, `device_phone_verified=false`.

**Issue #71 migration acceptance:** **PASS** for exact running source SHA, preserved state/backup, canonical launcher/live cwd, post-restart fresh ping and metadata audit. The broader release/phone acceptance issue remains **OPEN**, because full reboot persistence, actual local model reply, Tailscale HTTPS, real iPhone cellular, and a complete one-action sweep are not verified. Do not repeat the migration or touch the preserved old checkout. Follow the existing task board for remaining separately approved work.


## November 23 fresh read-only device inventory — current evidence supersedes older pings

**Exact-source verification:** public GitHub main was `cc9b588b572dadeabf62c30ad7e8467bec928840` with exact-main Odin validation, browser and CodeQL Python/JavaScript PASS. This contains the direct-script `ai` memory import repair from merged [PR #156](https://github.com/shawnfra2013/Oden2-/pull/156). Git source does **not** establish that an interactive AI answer succeeds.

**Bidirectional private transport (16:37 UTC):** request `b7102026112316364200000000000006` was submitted to the private inbox and returned matching `action=ping`, `status=complete`, `result.alive=true` at **2026-11-23T16:37:40Z**, PID **23216**, running source SHA `cc9b588b572dadeabf62c30ad7e8467bec928840`. This is one verified device response and source revision, not proof of mailbox launcher cwd.

**#71 migration read-only preview (16:38 UTC):** request `b7102026112316375500000000000007` returned matching `action=mailbox_migration_preview` and `status=complete` at **2026-11-23T16:38:49Z**. Result: `preflight_status=READY`, `migration_candidate=true`, `canonical_checkout_confirmed=false`, `reason=none`, PID **23216**, `expected_sha=runtime_sha=cc9b588...`, `device_change_performed=false`. Source `odin_mailbox_migrate.check` confirms a clean canonical main SHA, existing launcher/PID cwd agreement at the **noncanonical** checkout, preserved old private state and no destination collision/pending journal in this snapshot. **This authorizes no migration.** Do not mark canonical process cwd PASS, or say Termux has moved the service.

**Offline/online workstation selection (16:40 UTC):** request `b7102026112316393200000000000008` completed at **2026-11-23T16:40:01Z** with `reachable=true`, `ready=true`, `ai_enabled=true`, `provider=local`, `ai_reason=configured_not_tested`, `disconnect_test_ready=true`. A configured local model is selected; this read-only check did **not** send a model inference request, run the legacy `ai` command or verify iPhone cellular.

**Keep the launcher identity accurate:** owner physically saw lowercase `ai` as the original executable `~/.local/bin/ai`; the optional source Bash hook for mixed-case invocation returned **READY on dry-run**, not installed. Never call the executable a newly found alias or replace it, and do not infer shell-function installation from a Git commit. The presence of an executable does not prove all provider calls work.

**Next exact gate:** read-only physical/service inspection is sufficiently detailed to identify a `READY` state-preserving mailbox migration candidate. A **specific owner approval** is still required before the separately guarded apply that backs up and repoints the launcher, copies rather than moves private state and restarts only `odin-private-mailbox`. After migration, obtain fresh ping, process cwd and mailbox audit receipts. Separately test the original `ai` launcher and decide whether to install the optional Bash hook; no unattended paid inference.

## November 23 Termux ai traceback and issue #71 preflight evidence

**Operator-reported physical Termux observation:** `~/odin-workspace` had HEAD `312a075fab3a931af3d68d39c6b708bd7c300f28`; `type -a ai AI Ai aI` reported only the original lower-case executable at `~/.local/bin/ai`; the protected Bash-hook installer returned **READY (dry-run only)** and made no shell changes. The read-only `odin_mailbox_migrate.py --expected-sha 9bf0d34a169df05ffb94a939010f00cb828ba13a` check returned **BLOCKED: Canonical checkout is not the approved source SHA**. This is an expected safety gate for a stale checkout versus the requested target, **not** proof of a corrupt mailbox, dirty Git tree, or wrong active process directory.

**Observed failure:** A real interactive `ai` turn reached `ai/agent/orchestrator.py::_respond_impl` but raised `ModuleNotFoundError: No module named 'scripts'` at `from scripts.odin_project_memory import context_for` (line 399 before repair). Direct Python script invocation starts with `ai/agent` on its import path, while the earlier memory unit test imported the orchestrator as a repository package. Source PR #156 adds the canonical repository root to the direct-script import path and an independent no-model subprocess regression; validate its exact PR SHA and separately verify the physical `ai` command after approved source rollout. A source merge does not modify the existing executable or service.

**Latest private boundary at this checkpoint:** ping request `b7102026112315245800000000000005` returned `action=none`, `status=expired`, at `2026-11-23T16:21:49Z`. Do **not** call that liveness PASS or infer current PID/cwd. The last *successful* earlier matched audit remains the post-fix `b7102026112315194000000000000004` at 15:20:36 UTC, which does not prove the newest installed revision. Next safe action is exact-SHA source CI for PR #156, then **read-only** local `git status`, update policy inspection, and `odin_mailbox_migrate.py` dry-run using the local HEAD. Obtain explicit operator approval for any Git update, shell hook apply, mailbox migration or process restart.




## November 23 current #71 and protected AI CLI continuation (source vs device)

**Live verified transport:** fresh request `b7102026112314520000000000000001` completed with `alive=true` at 14:53:18 UTC, PID 31499, device-reported SHA `0a9538a0a02576a70faaf4c4691c276ab1d338ad`. Follow-up ping `b7102026112315181600000000000003` completed at 15:19:22 UTC, PID 16369, device SHA `15e0c09c3a0e74e2169d59e83520bae4b6a68eb0`. The PID/revision changed, but the reason and current `/proc/PID/cwd` are **not** proven. Audit `b7102026112315194000000000000004` completed at 15:20:36 UTC against source `15e0c09c...`, showing **5 matched, 1 pending, 0 malformed/stalled/incidents**. The earlier one-incident audit was a verified safe-action-list defect; [PR #152](https://github.com/shawnfra2013/Oden2-/pull/152) fixed it and the new physical audit demonstrates that source is now running.

**Source delivery:** [PR #149](https://github.com/shawnfra2013/Oden2-/pull/149) is the one canonical colorful read-only Odin Terminal; [PR #153](https://github.com/shawnfra2013/Oden2-/pull/153) integrates mixed-case `ai`/`Ai`/`aI`/`AI` through a **separate opt-in Bash hook**, preserving the original `~/.local/bin/ai` executable. Main portal merge `312a075fab3a931af3d68d39c6b708bd7c300f28` passed exact-main four source checks. [PR #154](https://github.com/shawnfra2013/Oden2-/pull/154) merged a fixed **read-only** private `mailbox_migration_preview` action to eliminate future copy/paste when its code is actually loaded on the device. Source main at this handoff preparation was `2d6a0e9e733b18e80b5fb8db22310b881d52cf63`; verify its own exact-main CI before acceptance. A subsequent ping request `b7102026112315245800000000000005` has been submitted; **do not claim a new runtime revision until its matching response is checked**.

**Unresolved:** Physical Termux canonical mailbox launcher/PID cwd and private outbox/collision preview, actual live source update to the newest SHA, shell startup profile contents, protected mixed-case `ai` installation, service restart/reboot persistence and iPhone acceptance remain **UNVERIFIED**. The existing private bridge must report the new action as loaded before using it; an unknown-action rejection is not a shell access failure. Never install, restart, copy private state, auto-start cloud inference or change the original `ai` launcher without the distinct owner approval gates in [#71](https://github.com/shawnfra2013/Oden2-/issues/71). Preserve earlier observations and do not repeat the expired-ping investigation.

## November 23 issue #71 verified transport and CLI review candidate

**Transport:** private request `b7102026112314520000000000000001` (ping) received `status=complete`, `action=ping`, `result.alive=true` at 14:53:18 UTC; it reported device-side PID 31499, source `0a9538a0a02576a70faaf4c4691c276ab1d338ad`. Private request `b7112026112314552400000000000001` (mailbox_audit) received `status=complete` at 14:56:39 UTC and reported 1 matched, 1 pending, 0 stalled, 0 audit incidents in its scope, and the same source revision. The earlier ping `3c63d6ac4953bba8df7c5f66aa18bda0` returned expired at 14:48:25 UTC. **A fresh bidirectional device response has now been observed**; the running Termux service launcher path and /proc/PID/cwd have NOT been independently inspected from this chat and still need physical issue #71 preflight. The old temporary checkout remains preserved. Do not automatically migrate, restart, discard journals or install code.

**Terminal:** [issue #148](https://github.com/shawnfra2013/Oden2-/issues/148) / **merged** [PR #149](https://github.com/shawnfra2013/Oden2-/pull/149) added optional read-only colored snapshot/watch based on local runit/queue/cwd and polled PUBLIC GitHub main/CI/issues, with no cloud model, phone stream, device command or alias install. Merged source SHA `a692b5fe9a63da045a104ade9dcc56920d440777` passed its exact-main Odin Checks, browser acceptance, and CodeQL Python/JavaScript. **Post-merge:** new private `ping` request `b7122026112315074400000000000001` completed at **15:08:39 UTC** (`alive=true`, PID 31499), but the running mailbox still reported **older source** `0a9538a0a02576a70faaf4c4691c276ab1d338ad`. Thus the new CLI and its command wrapper are **NOT VERIFIED INSTALLED** on Odin. Run the read-only migration/checkout preview, inspect canonical/private state and obtain specific owner approval before any source update, service restart or launcher migration. Watch mode cannot display ChatGPT's internal tool-call stream.

## November 23 five-upgrade source delivery — not a device release

The user approved five free-first improvements; the reviewed GitHub source now contains the following **bounded foundations**, each with exact-head passing PR tests: (1) private request-bound ping verifier [#143](https://github.com/shawnfra2013/Oden2-/pull/143) plus existing manual private workflow; (2) scoped Codespaces/local coding-agent task handoff [#144](https://github.com/shawnfra2013/Oden2-/pull/144), which does not start or authenticate a workspace; (3) event-to-review correlation [#135](https://github.com/shawnfra2013/Oden2-/pull/135), freshness-gated supervision [#138](https://github.com/shawnfra2013/Oden2-/pull/138), and claimed-stage timeline [#146](https://github.com/shawnfra2013/Oden2-/pull/146); (4) two-round repair gate [#136](https://github.com/shawnfra2013/Oden2-/pull/136), held-out comparison [#137](https://github.com/shawnfra2013/Oden2-/pull/137), and the same source-only dashboard; (5) pending encrypted phone message reconnection and fixed rejected/expired response states [#145](https://github.com/shawnfra2013/Oden2-/pull/145).

The source merges also include the mandatory session guide [#142](https://github.com/shawnfra2013/Oden2-/pull/142). The last functional main source merge observed before this documentation update was `9304fa0d37023c4316d5330bc413738868fd36a2`. Verify the **final docs merge SHA and push CI separately** before an approved device update. The private outbox still showed `65e71811898b9a97656ece80ece4d655cea9ce10`, and the recent request `3c63d6ac4953bba8df7c5f66aa18bda0` had **no matching response visible** at the latest source-side read. This is an UNVERIFIED live device connection; do not claim an installed revision, functioning shell, agent training, active Codespaces or iPhone cellular success.

**Release order:** first inspect the canonical `odin-private-mailbox` process and dry-run [#71](https://github.com/shawnfra2013/Oden2-/issues/71) state-preserving migration, obtaining operator approval before a service change. Then prove fresh ping and mailbox audit; then a real authenticated agent task PR/revision functional test, source-backed on-device recall and unseen held-out model benchmark. The paired iPhone over-cellular test is independently required. No unattended deployment or extra paid cloud service was activated.

## Continuity update — GitHub-only observation, November 23, 2026

Read [Working with Odin](WORK_WITH_ODIN.md) at session start. This review extends the read-first guide and reconciles prior parallel documentation PRs #139 and #142 into one review branch. At the review cutoff public `main` was `6585082b09acde9dedac2bdb3f375f372abe58f1` with successful exact-SHA GitHub source checks. A new bounded private `ping` request ID `3c63d6ac4953bba8df7c5f66aa18bda0` was submitted to the private inbox at 13:37:09 UTC; the matching response was **not yet visible at the last read**, and the private outbox head was `65e71811898b9a97656ece80ece4d655cea9ce10` (08:23:08 UTC). This is **UNVERIFIED** device connectivity, not a failed or successful live device execution. Refresh the private response/outbox before drawing a new conclusion; expiry alone does not establish cause. No remote shell, Codespaces session or model training was activated by this documentation work.

The previously observed private mailbox launcher/process working-directory mismatch remains a separate physical [#71](https://github.com/shawnfra2013/Oden2-/issues/71) acceptance gate. Source documentation, CI and PR events do not move that running service. First obtain a fresh read-only preview and operator decision, then a matched new `ping` and `mailbox_audit`; afterward validate a supervised issue #99 coding cycle and issue #122 local recall. The [private mailbox runbook](ODIN_GITHUB_BRIDGE.md) controls safe request shape and migration.

## Verified Git project memory (not automatic model recall)

The current sanitized, source-backed memory checkpoint is [November 23 verified collaboration memory](audits/ODIN_VERIFIED_MEMORY_2026-11-23.md); the read-first index and retention rules are in [project memory](PROJECT_MEMORY.md). These documents preserve decisions, the newest relevant GitHub PR/receipt IDs, observed errors, tested fixes, and remaining physical gates. They do **not** mean the device model automatically loads them, that its ignored local state is backed up to public Git, or that a reviewer comment triggered an agent action. Confirm a fresh SHA/receipt before treating a saved checkpoint as live.

## Source-backed local recall (operator rollout pending)

[Memory issue #122](https://github.com/shawnfra2013/Oden2-/issues/122) tracks a source-only SQLite FTS5 index of curated Git project notes. The existing orchestrator can add up to two excerpts as untrusted **data** on a new user question, without starting a separate model request. This is a reviewed-source capability only until the exact code is installed and the Android/Termux Python SQLite build and a real recall answer are verified. It does not retrain the model or import private mailbox content. See [project memory](PROJECT_MEMORY.md).

## Canonical architecture

- [Current runtime truth](ODIN_RUNTIME.md) and [source/workflow rules](../ODIN_WORKFLOW.md) control the supported stack.
- Development: Termux terminal on Odin (offline-capable), GitHub Actions for source CI, optional manually started GitHub Codespaces terminal (online only); no separate editor installation.
- Communications: current [private GitHub mailbox](ODIN_GITHUB_BRIDGE.md), using separate request/response branches. Queued offline source-test receipts are sent through the **same** authenticated private outbox. It is not an arbitrary command channel.
- Local browser: **Odin Local Workstation**. Historical source/service identifiers remain compatibility names only.
- Tailscale is the selected private network; approved HTTPS viewer access from the iPhone remains an operator-owned live acceptance step. The saved iPhone shortcut may still point to a historical origin; follow [shortcut cutover](SHORTCUT_CUTOVER.md).

## Physical Odin integration results — November 23, 2026

The handheld's last explicitly reported source SHA during live bridge testing was `89e758ec78099486abbab7c57af5c8fe26e58cc8`. The newer functional source fixes are merged to GitHub main but are **not thereby proven installed or loaded by its running Python services**.

| Exercise | Observed result |
| --- | --- |
| Online terminal source-test receipt `8642f52105aa4508830d906c6cbc472d` | All seven checks PASS; matched the private GitHub outbox |
| Offline-created receipt `f0935b4308f74c51a32a014bbec3390b` | PASS; same ID uploaded once after reconnect |
| Fresh private ping `6bd037ac91e44aa09cb831f1d75e8f02` | Matching complete receipt, reported alive, device SHA, last source upload |
| Private staging write/readback | PASS; 52-byte payload/hash matched |
| Local workstation health | PASS; ready, local model selected |
| Bounded source-aware local question | PASS; model matched answer, HTTP 200 |
| Bounded coding expression | Model returned correct expression with inline backticks; older checker marked mismatch — fix in PR #112 |
| Device regression details | Python suite had one failure: disposable mailbox test read the real local offline source queue — fix in PR #110; workstation suite and Ruff passed |
| Invalid shell action, unexpected request field, expired request | Correctly rejected or expired; no arbitrary command execution |
| Private review note | Device stored and acknowledged request; `action_executed=false`; **agent read and implementation not established** |
| Local practice request | Nine-case notebook already finished; six reviewed passes, three misses, not a new exercise |

This table records observations at the cited private receipt times. Do not copy private response payloads into public issues or release artifacts.

## Merged source work and current boundary

- [PR #104](https://github.com/shawnfra2013/Oden2-/pull/104): portable terminal source checks.
- [PR #109](https://github.com/shawnfra2013/Oden2-/pull/109): durable offline-to-private source receipt synchronization.
- [PR #110](https://github.com/shawnfra2013/Oden2-/pull/110): isolated recovery regression fixture. Source validation passed; physical retest after install pending.
- [PR #112](https://github.com/shawnfra2013/Oden2-/pull/112): coding-review inline-code normalization. Source validation passed; physical retest pending.
- [PR #111](https://github.com/shawnfra2013/Oden2-/pull/111): first coding-coordination module (local exclusive task leases). Source validation passed; this is not distributed locking or self-directed coding. The functional main merge was `88303d7875c898cbebe2a1f6aa87d6700c81cbce` before this documentation update.

The bridge **does not yet provide** an authenticated general remote shell or automatically start a Codespace. A received feedback note is not proof of local agent read, generated change, or independently reviewed PR. Priorities and issue states remain in [the single task board](TASK_BOARD.md).

## Collaboration and incident audit continuation

The November 23 stress-test observations, including the eight-message backlog (8/8 replies over two polling cycles), branch limits, rejected command injection, source fixes, exact receipts and missing ChatGPT push wake-up are in [the dated collaboration trial ledger](audits/ODIN_COLLABORATION_TRIAL_2026-11-23.md). An offline-capable, on-demand private mailbox auditor merged in [PR #114](https://github.com/shawnfra2013/Oden2-/pull/114). Run it only from an approved checkout with `python -B scripts/odin_mailbox_audit.py --hours 1 --save`. Its local snapshots do **not** establish live ChatGPT wake-up or autonomous Odin coding.

## Merged bridge diagnostics awaiting physical update

A scoped `mailbox_audit` private action lets ChatGPT request a read-only, redacted, last-hour inbox/outbox correlation through the existing private GitHub mailbox. It cannot run arbitrary CLI commands and is not an instant ChatGPT wake-up. The audited source implementation merged in [PR #115](https://github.com/shawnfra2013/Oden2-/pull/115). The current release must be installed and the service reloaded under the normal release gate before live testing the action. Source tests are not device installation evidence.

## Pending local feedback presentation acceptance

The review-feedback CLI gained a merged [PR #116](https://github.com/shawnfra2013/Oden2-/pull/116) `--inspect ID` path that creates an immutable, **non-executing** tool-presentation record, and the private mailbox can asynchronously forward its metadata. The reviewed source checks passed. Real tool presentation remains a separate event after owner-approved checkout/reload, with a fresh private outbox receipt. The acknowledgment does not certify an AI identity or action. The next test should use a new bounded review note and independently verify both the original storage response and the separate tool-presentation receipt.

## Current device delivery delay

A fresh read-only ping (`c0ad2026000000000000000000000009`) sent after the new source merges had **no matching private outbox response after at least 150 seconds**, while the outbox's last observed commit remained at 07:35:29 UTC. Record this as a delivery stall, not proof of a device shutdown or a failed installation. Before live rollout, collect a new read-only Termux service/status observation or a later matching response. See incident B-018 in [the trial ledger](audits/ODIN_COLLABORATION_TRIAL_2026-11-23.md).

## Latest physical bridge launcher discovery

At 2026-11-23 08:20–08:23 UTC, a read-only Termux check confirmed that the active `odin-private-mailbox` runit launcher and process cwd were in `~/odin-pr45-test.iwGRYw` rather than the canonical `~/odin-workspace`. The previous missing `agent.log` was a lookup under the wrong state directory. Both checkouts had Git SHA `d12f965128bc3ef479c00e1fdc85546371a46d93`. The private staging outbox was clean, with zero unpushed commits and neither pending receipt journal; canonical outbox was absent. A fresh matching ping completed at 08:21:59 UTC, and the allowlisted remote mailbox audit completed at 08:23:08 UTC (12 considered, 11 matched, one pending, zero stalls; longest reply 756s). The cause of the earlier delay remains unknown.

**Next operator gate:** preserve private outbox/history and launcher backup, migrate only the private mailbox state/launcher to the canonical checkout, and restart only the private mailbox runit service after a final collision check. Never remove staging logs, reset branches or overwrite canonical private state. The device preflight now reports FAIL when either the launcher or running process uses a noncanonical checkout. See [private mailbox runbook](ODIN_GITHUB_BRIDGE.md).

## November 23 progressive upgrade checkpoint — source versus device

The newest source features are all through reviewed, green PR-head checks: [#123 local searchable project memory](https://github.com/shawnfra2013/Oden2-/pull/123), [#124 GitHub PR event head-SHA receipts](https://github.com/shawnfra2013/Oden2-/pull/124), [#125 long-lived PR base checkout repair](https://github.com/shawnfra2013/Oden2-/pull/125), and [#126 metadata-only private bridge trace](https://github.com/shawnfra2013/Oden2-/pull/126). The latest functional GitHub main merge before this documentation update is `c548d3e5c8c1368093ea6df080e0037f908323e6`. A real [GitHub event run 45148206068](https://github.com/shawnfra2013/Oden2-/actions/runs/45148206068) stored an artifact for draft PR #119's exact event head SHA. The prior failed run 45147217823 is retained as a test defect, not erased.

**Physical installation remains distinct:** the last operator-confirmed canonical checkout was `0abab1045650cd6cb8968c61ced4b027974f42b2`, and the private mailbox service last proved running from temporary `odin-pr45-test.iwGRYw`. Do not automatically update, migrate, restart or claim memory ingestion/trace records from GitHub source alone. First follow the [state-preserving launcher migration runbook](ODIN_GITHUB_BRIDGE.md), keeping private outbox history and untracked files. A newly observed matching ping, exact source SHA, running PID/cwd, local memory recall and trace summary are required afterward. Work technical comments on #119/#120 beyond the original PR-open review are not yet independently evidenced.

## Guarded private mailbox launcher migration utility (source only)

A source-reviewed helper now exists at `scripts/odin_mailbox_migrate.py`. Preview mode (`--expected-sha SHA`, without `--apply`) verifies the live launcher and PID/cwd, canonical source SHA, tracked file cleanliness, pending private receipts, private outbox Git branch/remote and unpushed commits, stale copy directories and destination collisions. The **separate operator-owned** `--apply --confirm MIGRATE-ODIN-MAILBOX` is designed to back up the old launcher, stop **only** `odin-private-mailbox`, repeat receipt checks, copy (never delete) private state, atomically repoint the launcher and restart with rollback on failure. Unit tests use entirely fake filesystem and runit interfaces. Until an actual approved device preview and application are observed, the launcher remains **UNVERIFIED / not migrated**. See [private mailbox runbook](ODIN_GITHUB_BRIDGE.md) and [issue #71](https://github.com/shawnfra2013/Oden2-/issues/71).

## Next controlled acceptance sequence

1. Review exact GitHub main SHA and associated Actions checks after the final docs merge; preserve untracked owner files.
2. With operator approval, safely update the canonical Odin checkout and reload only the existing private mailbox service if its code changed; do not infer a process reload from `git pull`.
3. Request a fresh `regression_details` and bounded coding-review receipt; compare each with the earlier failure and the exact installed source SHA.
4. Prove source-task coordination locally through the reviewed lease tests; cross-device/shared lease ownership is future work, not a claim of the current module.
5. For feedback, obtain a separate agent-tool-read acknowledgment and an actual in-scope agent-generated PR with exact-SHA CI. Do not promote the recorded-only private receipt to those stages.
6. Complete private routing and iPhone cellular viewer acceptance as a separate owner-driven test.

**Safety invariant:** No force-push, silent device reset, secret exposure, paid inference, unrestricted remote shell or unreviewed automatic deployment.
