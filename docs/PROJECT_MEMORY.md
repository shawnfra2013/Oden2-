# Odin project memory — source-backed index

**Source of truth:** GitHub repository `shawnfra2013/Oden2-`, with exact revision, task/PR and evidence links. This document is an entry point for **human or agent retrieval**; its presence in Git does **not** mean the local Odin model automatically ingests or remembers it.

## Current Thread scope and lessons (December 13, 2026)

**Thread project, AYN Odin 2 hardware, and cloud/runtime scope.** Thread is the assistant software formerly called Odin. AYN Odin 2 is the Android handheld. GitHub is reviewed source; the protected Cloudflare inference pilot runs without the Samsung or handheld. The legacy Termux private mailbox serves device tasks and is not the cloud execution path. Samsung Windows, Android, and iPhone are distinct surfaces; do not infer installation, capabilities, or cross-device rollout from source checks. [Cloud evidence and next gate](https://github.com/shawnfra2013/Oden2-/issues/220#issuecomment-7668825352).

**Cloudflare free-only evaluation.** Use the existing Workers Free scope and a Free-eligible model for an authorized, capped experiment. On quota or upgrade errors stop; no plan change, paid fallback, or extra billing access. Missing usage is unknown, not zero. Direct inference and local fixture tests are separate from live durable task execution.

**Verified current receipt versus historical notes.** Match the current job ID and provenance before declaring completion. Present a runner-validated current receipt separately from untrusted memory. When a reply is lost, check the original receipt before repeating work. In the Granite development test it missed a matching receipt embedded in history; the revised evidence format accepted the matching case and rejected stale and wrong-job cases. [Failed attempt](https://github.com/shawnfra2013/Oden2-/issues/222#issuecomment-7669177469) and [follow-up](https://github.com/shawnfra2013/Oden2-/issues/222#issuecomment-7669182757) preserve the steps. Those cases were synthetic, not holdout, live recovery, or weight-training evidence.

**Next acceptance gate.** Prove one bounded private cloud job can be interrupted and recovered with the same job ID, a matching durable result, and no repeated committed step. Keep one lesson per root cause with links to the full evidence trail. Do not start broader autonomous work based only on a draft or direct inference result.

## Historical device mailbox and workflow

**Latest verified canonical mailbox:** On November 23, 2026, the owner completed the guarded private-mailbox migration, preserving previous state. Fresh GitHub→Odin→GitHub receipts verified PID 9200, running canonical cwd, and a clean metadata audit. See [handoff](HANDOFF.md) and [private mailbox runbook](ODIN_GITHUB_BRIDGE.md). Migration is not an open TODO; model and phone acceptance remain separate.

**Session read-first document:** [Working with Odin](WORK_WITH_ODIN.md) defines the ChatGPT ↔ GitHub ↔ Odin communication procedure, role boundaries, Codespaces/CI delegation, and receipt meanings. Load the current GitHub revision at startup. The user may separately copy a short pointer into ChatGPT Project instructions; files committed to Git do not automatically edit Project settings or account memory.

## Read this first for an Odin work session

Read [Working with Odin](WORK_WITH_ODIN.md) for responsibilities, private request and receipt handling, and the live verification order.

1. [Working with Odin](WORK_WITH_ODIN.md): quickstart and persistent two-way workflow, followed by [latest verified collaboration checkpoint — 2026-11-23](audits/ODIN_VERIFIED_MEMORY_2026-11-23.md).
2. [Current handoff](HANDOFF.md): approved resume plan and physical-device blockers.
3. [Single prioritized task board](TASK_BOARD.md): task owners, acceptance and dependencies; do not create a competing backlog here.
4. [Dated incident and trial log](audits/ODIN_COLLABORATION_TRIAL_2026-11-23.md): test history, failures, remedies and proof limitations.
5. [Current runtime](ODIN_RUNTIME.md): supported environment and boundary between GitHub source, physical Odin and phone.

## New source-backed capabilities — five-upgrade checkpoint (November 23)

Reviewed source PRs merged: [#143 ping receipt proof](https://github.com/shawnfra2013/Oden2-/pull/143), [#144 scoped coding-agent handoff](https://github.com/shawnfra2013/Oden2-/pull/144), [#135 event correlation](https://github.com/shawnfra2013/Oden2-/pull/135), [#138 fail-closed supervision summary](https://github.com/shawnfra2013/Oden2-/pull/138), [#146 claimed proof timeline](https://github.com/shawnfra2013/Oden2-/pull/146), [#136 bounded repair gate](https://github.com/shawnfra2013/Oden2-/pull/136), [#137 held-out coding comparison](https://github.com/shawnfra2013/Oden2-/pull/137) and [#145 encrypted phone pending-request recovery](https://github.com/shawnfra2013/Oden2-/pull/145). These implementations support auditing and future agentic work; they do not start a Codespace, retrieve private device state from CI, promote model weights or prove phone connectivity. See [current handoff](HANDOFF.md) for issue-by-issue physical acceptance and fresh receipt limits.

## Current Odin terminal and Issue #71 diagnostic index

[Odin Terminal](ODIN_TERMINAL.md) is the canonical colorful status/watch implementation, merged via [#149](https://github.com/shawnfra2013/Oden2-/pull/149). Its optional protected mixed-case `ai` portal was merged via [#153](https://github.com/shawnfra2013/Oden2-/pull/153), **not** installed in an observed physical shell; the historical `~/.local/bin/ai` executable must be preserved. [Private mailbox runbook](ODIN_GITHUB_BRIDGE.md) documents the read-only `mailbox_migration_preview` extension [#154](https://github.com/shawnfra2013/Oden2-/pull/154), which requires a newly loaded device revision before accepting a remote request. [Current handoff](HANDOFF.md) contains exact ping/audit receipt IDs and timestamps, the one verified live audit repair [#152](https://github.com/shawnfra2013/Oden2-/pull/152), and the still-unverified physical cwd/migration. No new communication repo, console daemon, secret or second dashboard was added.

## What is and is not retained

**Retained in Git:** reviewed code commits; sanitized decisions, change history, issue comments, test/result links, dated memory checkpoints. Git stores versions for retrieval, not autonomous semantic learning.

**Retained privately:** the physical device's ignored `state/` files, local queue/model records, audit snapshots, and authenticated private mailbox receipts. They are **not** part of the public Git commit history and do not constitute a Git backup.

**New source implementation (device unverified):** `scripts/odin_project_memory.py` builds a local, ignored SQLite FTS5 index using only the allowlisted current Git documents. The orchestrator now automatically adds at most two bounded, read-only matching excerpts to a **new** question as untrusted background data; this makes no additional model call. It does not retrieve private mail, run commands from documents, train the underlying model, or independently verify the current device state. The physical Termux FTS5 build and actual offline recall must still be tested after an approved source update.

Try locally (from an approved checkout):

```bash
python -B scripts/odin_project_memory.py --rebuild
python -B scripts/odin_project_memory.py --query 'delayed mailbox receipt'
```

The index is confined to ignored `state/project-memory/index.sqlite3`; it can be rebuilt if the Git documents or checkout SHA change. Results carry a local source SHA and `verified_externally=false`. The next separate test is a real model recall of a prior defect, current approved task and outstanding blocker, with source references. This is retrieval, not model retraining.

## Coding improvement is separate from memory retrieval

Odin now has a source-only supervised coding critique module, described in [coding and adapter training gates](ODIN_CODER_TRAINING.md). It reviews immutable isolated proposals and saves bounded, metadata-only static feedback for a human or authorized reviewer. Existing `scripts/train_adapter.py` can build a **candidate** Qwen2 LoRA adapter from explicitly approved examples, but neither this critique nor the Git memory index updates live model weights. The current handheld's model-training compatibility and measured unseen coding accuracy remain **UNVERIFIED**. Do not call repeated critique rounds 'self-training' until an approved dataset, separate candidate checkpoint, heldout functional coding benchmark and controlled device activation are evidenced.

## Memory update rules

- Add new facts once, in a dated checkpoint or the existing canonical issue/PR; link rather than duplicating whole conversation transcripts.
- Every claim should include its provenance: UTC observation time, request/receipt ID, Git SHA, CI link, issue/PR, and PASS/FAIL/BLOCKED/UNVERIFIED status.
- Keep **code merged**, **device installed**, **message stored**, **agent read**, **agent acted**, and **source verified** as different states.
- Never commit raw private messages, credentials, personal chat, device paths with secrets, or unrestricted device logs.
- Do not erase historical failures after fixing them. Record the fix, tests, and remaining physical verification separately.

## Historical project memory

Earlier dated milestones and raw historical state records remain intact in the [historical project memory archive](archive/PROJECT_MEMORY_before_2026-11-22.md). Historical files are **not** current setup instructions or proof of today's running device.
