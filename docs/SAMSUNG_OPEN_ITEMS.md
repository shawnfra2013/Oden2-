# Samsung Odin open items

**Tracking issue:** [#178](https://github.com/shawnfra2013/Oden2-/issues/178)  
**Reviewed source baseline:** `acca43ce2372a76e954f15549f0adcea009958ee`  
**Last evidence checkpoint:** December 12, 2026. Dated evidence is not a current process check.

Read this file at the start of a Windows/Samsung work session. Then check the current source revision, issue, and actual Samsung result before changing anything. This register complements the [task board](TASK_BOARD.md), [runtime guide](ODIN_RUNTIME.md), and [release gates](RELEASE_GATES.md); it does not replace them or grant action authority. Use GitHub as the reviewed source. Keep private conversations, keys, logs, backups, and live Windows state out of the public repository.

## Verified baseline

- The Samsung's local workstation produced a real browser reply using a local model with cloud fallback disabled.
- In a subsequent hardening check, unauthenticated model requests and missing or mismatched browser origins were rejected, and an authorized browser reply still succeeded.
- A local source snapshot is not a replacement for verified source contents or Git history. Reconcile all exclusions and generated files before claiming full test coverage for the installed copy.

## Open work and proof required

| Area | Status | What closes it |
| --- | --- | --- |
| Open/Stop and Windows recovery | **FAIL / UNVERIFIED** | The first controlled recovery test did not restart the model. Verify Open/Stop, no duplicate processes, a bounded restart, a real reply after recovery, and separately verify sign-in or reboot behavior. Record the final result without erasing the failed test. |
| Text UI and saved chats | **UNVERIFIED** | Open without a terminal, send a local message, switch between saved chats, reopen one after restart, and show a useful error if the model stops. |
| Persistent itinerary and progress | **UNVERIFIED** | Preview a bounded plan, approve it, persist ordered tasks, show real per-step results, and resume safely after interruption without rerunning completed steps. Start with a fixed read-only audit. |
| File-aware work and code proposals | **UNVERIFIED** | Use an approved disposable workspace. Read one file, preview a diff, change only the allowed test copy, run a separate test, and save a matched receipt. Prove an outside-workspace write is rejected. Do not let the model modify the live installation or publish its own changes. |
| Verification runner and task evidence | **UNVERIFIED** | Verify source/dispatched/installed file dispositions, health and receipt freshness, preserve dated failure evidence, and publish only sanitized summaries. Run bounded local checks without model calls on every health tick. |
| Backup vault and update staging | **UNVERIFIED** | Keep consistent database snapshots and a known-good release outside Git; restore into a new folder and verify it before enabling automatic promotion of a candidate. |
| Natural voice | **UNVERIFIED** | Prove a local push-to-talk and spoken-reply round trip without hurting usable text chat. Do not silently send audio to a hosted provider. |

## Keep the register current

After a meaningful change, update the existing item and its issue with timestamp, exact revision, changed paths or manifest reference, test result, and next action. Record **PASS**, **FAIL**, **BLOCKED**, or **UNVERIFIED** against each acceptance check. Deliberate exclusions need a reason. A passing source check cannot substitute for a local browser reply, a restart, or a restore.

The read-first link applies to work sessions. Any future local context loader should retrieve only the relevant bounded excerpt for a task, treat it as reference data, and explicitly report missing/stale evidence. Ordinary chat does not need the entire register injected into every inference.
