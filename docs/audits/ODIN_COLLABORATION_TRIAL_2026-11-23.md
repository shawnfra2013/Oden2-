# Odin live collaboration reliability trial — 2026-11-23

> Historical record: names, commands, and links reflect the date of the evidence. See [Thread naming history](../THREAD_NAMING.md) for current terminology.


This is the sanitized, durable evidence ledger for the supervised ChatGPT ↔ GitHub ↔ Odin trials. GitHub Issues remain the authoritative task backlog. Private message bodies, credentials, model chats, and device addresses are intentionally not copied into the public project.

## Operating constraints

- Device: the existing Termux private mailbox polls approximately every **60 seconds** and processes **up to five request receipts** per cycle. It is asynchronous, not a direct remote shell.
- Reviewer: ChatGPT's currently installed scheduled receipt watcher operates **hourly**, not once per device message. A ChatGPT webhook subscription to private branch pushes was *not available* through this conversation's connected automation interface (event-source discovery returned an unavailable action). No instant reviewer wake-up is claimed.
- Development: GitHub source/CI and reviewed PRs are available through the authenticated connector. The chat does not currently have an attached interactive Codespaces terminal. A separate local sandbox could not resolve github.com, so direct terminal Git operations there were not used.
- Security: Do not add shell execution to untrusted mailbox messages, place private SSH keys in Codespaces, call paid models automatically, or install device changes without an approved release procedure.
- A complete local feedback-storage acknowledgment is **not** evidence the coding agent read the note, took an action, changed code, or passed CI.

## Evidence and incident ledger

| ID | Test or issue | Evidence / finding | Disposition |
| --- | --- | --- | --- |
| B-001 | Odin online source-test receipt | Exact private ID `8642f52105aa4508830d906c6cbc472d`, all seven source checks passed | PASS |
| B-002 | Odin offline store-and-forward | ID `f0935b4308f74c51a32a014bbec3390b` reached private outbox once after Wi-Fi restored | PASS |
| B-003 | Private reverse ping | Request `6bd037ac91e44aa09cb831f1d75e8f02` matched completion; device reported alive | PASS |
| B-004 | Read-only staging, local source and health | Staging hash, local source question and health matched private completion receipts | PASS |
| B-005 | Command-shaped / expired requests | `shell`, unknown `command` field, and expired requests were rejected or expired | PASS — security |
| B-006 | Feedback delivery | Private review note recorded/acknowledged; `action_executed=false` | PASS for storage; agent-read NOT demonstrated |
| B-007 | Coding expression check | Model returned a valid expression with inline backticks; old AST wrapper check marked mismatch | FIXED IN SOURCE PR #112; physical retest after rollout |
| B-008 | Device-only regression failure | Recovery integration test accidentally observed local device source receipts; source CI fixture had no such queue | FIXED IN SOURCE PR #110; physical retest after rollout |
| B-009 | Supervised coding module | Transactional local task leases: issue/branch/file conflicts, expiry, stale SHA, concurrency tests | SOURCE PR #111 merged; distributed coordinator/agent still future |
| B-010 | Live mailbox burst | Eight requests submitted together at 07:33:13 UTC on 2026-11-23. First five acknowledged 07:34:13–07:34:21, remaining three 07:35:25–07:35:29. **8/8 complete**; two polling cycles, no response loss observed | PASS; measured queue batching |
| B-011 | Continuous ChatGPT event notifications | No working direct event-trigger integration for this ChatGPT conversation; existing watcher is hourly | GAP: cannot truthfully promise instant ChatGPT wake-up |
| B-012 | Auditable failures | Existing text log recorded request IDs/status, but there was no bounded read-only correlator identifying missing, late, orphaned or inconsistent responses | MERGED [PR #114](https://github.com/shawnfra2013/Oden2-/pull/114): `scripts/odin_mailbox_audit.py` + regression tests |
| B-013 | Separate live Codespaces terminal | No active interactive Codespaces session attached to the conversation; cloud workspace not launched | GAP: GitHub source/API and Actions work; interactive shell requires a separately authorized session |
| B-014 | Viewer / private network acceptance | Direct iPhone cellular refresh through the approved private HTTPS route has not been run in this trial | OPERATOR-OWNED STEP; not a prerequisite for source CI |
| B-015 | First auditor PR CI lint | Run [45132518927](https://github.com/shawnfra2013/Oden2-/actions/runs/45132518927) failed Ruff F401 for unused `tempfile` in the auditor and `timedelta` in its tests; Python and browser tests passed. Both unused imports were removed. All three exact reviewed-head checks subsequently passed. | FIXED and merged [PR #114](https://github.com/shawnfra2013/Oden2-/pull/114) |
| B-016 | Remote read-only audit request | The old private allowlist did not expose the mailbox correlator as an action. The fixed `mailbox_audit` handler now has strict schema, redacted response, snapshot persistence and no shell input. | SOURCE MERGED [#115](https://github.com/shawnfra2013/Oden2-/pull/115); physical test after approved install |
| B-017 | Feedback tool acknowledgment gap | Private review feedback was stored on Odin, but no separate evidence showed a local tool opening it. A non-executing CLI inspection plus metadata-only private outbox receipt has been implemented; later agent action needs separate proof. | SOURCE MERGED [#116](https://github.com/shawnfra2013/Oden2-/pull/116); physical/agent stages remain separate |
| B-018 | New private ping stall | Request `c0ad2026000000000000000000000009` submitted to the private inbox at 2026-11-23 07:50:50 UTC. After more than 150 seconds no corresponding outbox response was found; latest observable outbox commit remained at 07:35:29 UTC. No conclusion about device power, network, or service state can be drawn from GitHub alone. | DELAYED / investigate device connection and runit service before declaring the new revision installed |

| B-019 | Real Work PR-open event with duplicate suppression | Draft PR #119 opened event led to [comment 7095797592](https://github.com/shawnfra2013/Oden2-/pull/119#issuecomment-7095797592). Delivery `218fc738-e71a-11f1-85f4-797094405109` was deduplicated without a second comment. Original Work event-time SHA absent. | PASS for event receipt/one review, event-SHA Work proof BLOCKED |
| B-020 | First immutable GitHub event artifact workflow | [Actions run 45147217823](https://github.com/shawnfra2013/Oden2-/actions/runs/45147217823) failed on a real #119 `synchronize` event: the old PR base SHA lacked the capture script. Error was a missing file from a stale trusted checkout, not a failed Odin device ping. | FAIL; fixed in source PR #125, retain incident |
| B-021 | GitHub event capture correction | New #119 `synchronize` event with head `825e5a1fb9edd88ef1ff1f1af6d56c74b71d7b2b` yielded [Actions run 45148206068](https://github.com/shawnfra2013/Oden2-/actions/runs/45148206068) with matching log output and artifact `odin-hour-event-119-45148206068-1` (ID 14804847590). | PASS for original GitHub event SHA capture and artifact publication; separate Work SHA proof UNVERIFIED |
| B-022 | Verified Git project-memory recall source | [PR #123](https://github.com/shawnfra2013/Oden2-/pull/123) added bounded FTS5 retrieval from six approved source docs into the existing orchestrator. The first unit run's one-character query bypassed validation, yielding a test failure; corrected query and all three source checks passed before merge. | SOURCE PASS; physical model retrieval UNVERIFIED |
| B-023 | Structured private response tracing | [PR #126](https://github.com/shawnfra2013/Oden2-/pull/126) adds a 0600 append-only, bounded local status/ID/SHA trace after private response publication. It excludes payloads and does not change delivery on journal failure. | SOURCE PASS; live journal creation UNVERIFIED |

## New diagnostic tool

From the current, safely installed Odin checkout:

```bash
cd "$HOME/odin-workspace" || exit 1
python -B scripts/odin_mailbox_audit.py --hours 1 --save
```

The tool uses **existing local Git objects only** in `state/github-bridge-private/outbox`. It neither fetches from GitHub nor executes a request. It compares private inbox/outbox metadata and writes one local private JSON snapshot under `state/mailbox-audits/` with permissions 0600. An exit code of 1 means incidents were found; 2 means the snapshot itself could not be evaluated. A successful audit does not certify an interactive shell, AI agent action, or current phone connectivity. No secret-bearing payload fields are printed. It is an **on-demand auditor**, not an unapproved new background daemon.

## One-hour supervised work acceptance criteria

- Evidence must distinguish **submitted → picked up → responded → stored → agent tool read → authorized code changed → exact source CI passed**. Missing stages remain explicit.
- Test 5+ request backlogs, stale/expired messages, malformed payloads, duplicate/replay behavior, interrupted network, feedback acknowledgment, source AI answer quality, and recovery after reviewed source rollout. Each finding has a stable ID, source revision, time, test, disposition and PR/issue when applicable.
- Preserve all original receipts and untracked owner files. At most two revision rounds for a failed source task; fail closed rather than execute mailbox text.
- Use existing [private mailbox runbook](../ODIN_GITHUB_BRIDGE.md), [handoff](../HANDOFF.md), and [single task board](../TASK_BOARD.md). This log is historical test evidence, not a second work queue.
- Continuous agent-to-agent work **requires a running authorized local/cloud agent and an enabled, event-compatible reviewer channel**. The present hourly reviewer is not a real-time conversational loop, and a one-hour background session cannot be asserted merely because this record exists.
