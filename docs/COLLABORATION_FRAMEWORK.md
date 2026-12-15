# Thread supervised collaboration and proof contract

**Status:** Source-level framework; NOT a claim that Thread can yet independently operate in Codespaces or that this version is installed on the handheld.

**Startup and tool routing:** Read [Working with Thread](WORK_WITH_ODIN.md). Prefer the connected GitHub source API and fixed CI workflows for non-device tasks; use the existing authenticated private mailbox for allowlisted physical queries; delegate to an explicitly attached, authorized Codespaces/local coding agent only when one is actually available. No tool connection itself proves agent code execution, and a scheduled event check is not a continuous chat terminal.

## Responsibilities

- **GitHub:** issues, PRs, source CI, read-only diagnostics, security scan, immutable receipts and exact-SHA evidence. Actions can detect a failure but do not reason or repair by themselves.
- **Thread coding agent:** under an approved task and session, inspect, branch, propose scoped changes, test, and publish a receipt. No self-started Codespaces, paid models, arbitrary shell, permissions escalation, secret exposure, merge or device deployment.
- **ChatGPT reviewer:** on demand, an enabled hourly check, or a separately configured supported **GitHub PR event-triggered Work task**, review evidence with exact issue, PR, current head SHA and prior receipt ID. A real PR-open event did trigger a Work review on #119, but that did not wake this existing chat; its original delivered payload omitted event-time SHA. The event evidence workflow records the GitHub payload SHA in a separate artifact. Do not claim agent read/action from feedback storage.
- **Operator:** approves task scope, paid/cloud spending settings, security-sensitive work, source merges as gated, physical installation and real phone testing. Routine safe source tests and in-scope revisions need no repeated approval.

## Three-role operating model

**Thread is the system.** O, B, and C are responsibility boundaries, not a claim that three agents or models are deployed. **Threader** is the existing GitHub verification worker, not the Builder.

| Role | Owns | Must not do |
| --- | --- | --- |
| **O · Orchestrator** | Admit approved jobs; assign owners, exact revisions, allowed files and tools; track claims, dependencies, and receipts. | Change a verdict, grant wider access, or count a ping as execution. |
| **B · Builder (Coder)** | Produce the bounded candidate in an isolated workspace; return exact diff and revision. | Touch production, edit independent tests, or approve its own work. |
| **C · Confirmer** | Independently verify the exact candidate against the required tests; return PASS, FAIL, or BLOCKED with evidence. | Edit the candidate, accept a skipped check, or reuse an old verdict after code or relevant inputs change. |

The runner checks scope before use. If a task crosses a role or file boundary, stop that action and return the finding to O; unrelated work may continue. Use one job ID, an attempt ID, and an exact revision. Accept a claim only against an approved job; show waiting or running only from actual records. Repeated delivery cannot start a second attempt. An ambiguous write is reconciled before retry. If a dependency changes, invalidate only affected evidence and notify the relevant owner. Use the existing [ping contract](THREAD_PING_WORKFLOW.md); stored notes, observed delivery, and a verified result are distinct.

### Handoff rules by role

- **Orchestrator:** Record the next owner, the expected receipt and a deadline before dispatch. Advance only when the job, attempt, revision and expected evidence match. A pending request is not denied; an expired approval needs a new approval. If an acknowledgment is missing, inspect the last confirmed step and report what is missing. Reconcile an uncertain write before any retry.
- **Builder:** Return the exact candidate commit and check evidence to the Orchestrator. The Confirmer is the next reviewer, not someone the Builder authorizes or dispatches. If approval or a prerequisite is missing, report the blocker and wait; do not borrow another role’s permissions.
- **Confirmer:** Check the exact candidate independently and report required failures, missing or stale evidence, and skips separately. A skipped required check cannot pass. A verdict is not proof Thread received or acted on it.
- **Runner and watchdog:** Enforce permissions outside the model. Track the expected receipt before a job starts, then wake on a receipt or deadline. Report a stall without approving work or repeating an uncertain action.

Use the existing contract to generate each role’s card. A card explains requirements; it does not grant access or establish that a live workflow consumed it. An independent run allows one approved start; any manual dispatch or rescue after that makes the run supervised.

### Receipt-backed job checklist

At acceptance, the Orchestrator records each required step in the existing job record: owner, predecessor, deadline, expected evidence, job ID, attempt, and relevant revision. For every state transition, notify the Orchestrator and any assigned test observer using the [ping contract](THREAD_PING_WORKFLOW.md). The ping wakes the recipient; the authenticated matching receipt updates the checklist. The Orchestrator advances at most once.

| Evidence | Checklist effect |
| --- | --- |
| Provider accepted the dispatch | Mark queued, not running. |
| Runner proves the step started | Mark running, not done. |
| Builder returns the matching candidate revision | Mark build done; the Orchestrator dispatches independent verification. |
| Confirmer returns a matching verdict with required check evidence | Record PASS, FAIL or BLOCKED. Only an independently verified PASS checks off verification. |
| Final outcome is acknowledged by the intended owner | Close the handoff; retain the actual verdict and its evidence. |

If a receipt is missing at the deadline, don't check the box or start a dependent step. The watchdog reports the last verified step, who owes the receipt, and what to investigate. A mismatched receipt is investigated but never advances a job; a duplicate doesn't dispatch again. Optional steps may be marked not needed with a reason, never silently checked off. For staging, demonstrate normal progression plus a missing, mismatched, and duplicate receipt without a false completion.

For an approved staging preflight, the Orchestrator enrolls the job and PR. The relay resolves the exact current commit from GitHub and records which run it is watching. Treat an enrollment receipt as **watch armed**, not **preflight passed**. Only a matching terminal receipt moves the checklist. A missing or late enrollment is a blocker to investigate, not an instruction to restart the job. When a new commit supersedes the old one, do not apply the old result to the new job revision.

### Introducing a tool

Register each tool once with its purpose, authorized roles, readiness, and the event that calls for using it. The Orchestrator assigns the check, the Runner enforces the scope and records the tool result, and the Confirmer verifies that result when it is required for acceptance. The Builder sees only the tools and evidence its task needs. A missing or unavailable tool is not permission to substitute a paid call or widen access.

For a stalled handoff, query the job timeline for the last verified step and expected receipt before asking a model to diagnose it. For an unsettled provider or runtime fact, check the approved source reader first and keep the source link or explicit unavailable result. Require evidence of that check and a remaining reasoning question before a stronger model call. An unavailable check may be reported as a blocker; it is never recorded as passed. In staging, demonstrate that a skipped prerequisite prevents inference, a verified result allows an approved request, and unavailability stays visible without duplicate work.

**Current proof:** the private bridge can verify allowlisted existing GitHub checks and send a result. The isolated [app benchmark](https://github.com/shawnfra2013/Thread/issues/222) produced a candidate that failed source review; its independent browser test is still unverified. The bridge has not assigned that Builder job. [#190](https://github.com/shawnfra2013/Thread/issues/190) tracks the missing O → B → C round trip. First prove one exact handoff and duplicate rejection, then two independent jobs with one waiting. Live Samsung display of the same job and receipt is a separate gate.

## First coding module — exclusive source-task leases (issue #97)

The portable, offline-safe `scripts/odin_task_lease.py` module is a **local source coordination primitive**, not a running coding agent. It serializes claims through SQLite `BEGIN IMMEDIATE` under `state/task-leases/`. It records a permanent unique lease ID, owner, Git branch, issue, expected base SHA, exact allowed paths and a bounded UTC expiry (60–3600 seconds). Claims for the same issue, same branch, or overlapping file paths are rejected. Expired and released records remain for audit; stale base-SHA claims fail before creating state.

The caller must independently authenticate the observed GitHub SHA, approved task scope, and identity. A lease does not itself grant shell or network privileges, prove the requester is authorized, or automatically create a PR. No Codespace or Android service is started. This is source-only groundwork toward a supervised coding agent. Run the offline test suite for concurrency, replay, expiry, owner mismatch and path traversal cases. To inspect local counts without changing any lease, use `python -B scripts/odin_task_lease.py status`. Real cross-machine lease enforcement still requires an authorized shared coordinator with conditional writes, which is not introduced here.

## Build → review → revise → verify

1. **Assign:** name one GitHub issue, expected base SHA, owner, allowed paths, required tests, acceptance criteria and maximum two review-driven revision rounds. The structured validator is scripts/odin_task_contract.py. It validates submitted facts, not their independent authenticity.
2. **Build:** an authorized agent creates a small branch/PR, records issue, PR, exact head SHA, changed files, tests and timestamp. GitHub runs source CI for the exact SHA.
3. **Inspect:** reviewer checks current PR head, evidence, failed steps and scope. Decision is hold, revise or review_ready. Missing, stale or contradictory evidence yields FAIL or UNVERIFIED, never implicit success.
4. **Feedback:** authorized private feedback can be sent through the private manual GitHub workflow. The receiver stores the bounded note and sends a matching receipt with recorded=true. That does NOT prove the coding agent read, understood, or applied it.
5. **Improve:** if still within approved scope and budget, agent proposes a targeted revision, new SHA and fresh CI results; new ideas outside scope become a separate proposed GitHub issue. The independent stage validator scripts/odin_feedback_progress.py enforces order submitted → device_received → agent_tool_read → action_proposed → code_changed → source_verified. Its checks do not authenticate external evidence.
6. **Stop:** two review-driven revision rounds maximum; block on wrong task/SHA/receipt, scope drift, no progress, unavailable tests, exhausted budget or missing approvals. Do not loop or silently expand the task.
7. **Release:** reviewed source merges and manual exact-main-SHA checks precede any physical installation. Device and iPhone testing are separate, explicit approval gates.

## Feedback tool observation stage

The local review-feedback CLI supports an explicit `--inspect ID` action, separate from the no-side-effect `--list` query. A successful inspection saves a metadata-only receipt for asynchronous private GitHub outbox delivery. It records exactly `local_feedback_tool_presented`, not an authenticated AI identity, a source update, or model comprehension. In the proof sequence, this event is only evidence that a local tool presented the note; it must **not** automatically be promoted to `agent_tool_read` or `action_proposed`. Actual agent identity, an independently observable tool read and a new scoped PR require later independent proof.

## Source-only progress timeline and benchmark dashboard

`python -B -m scripts.odin_progress_dashboard --metadata /private/approved-metadata.json --format markdown` renders a bounded task-stage timeline and held-out benchmark counts using the existing feedback-stage validator and benchmark comparator. Input must be an operator-approved local metadata record; do not upload private receipts or chat to public Git. Every displayed stage is explicitly **claimed**, not independently authenticated: a green CI check, stored note or self-reported grade never establishes Thread agent action, physical installation or improved weights. This is a source-level presentation adapter, not a live phone view, persistent subscription, remote shell or automatic model promotion.

## Timing, availability and cost

GitHub checks respond on pushes without a running Codespace. Thread's private mailbox checks approximately once per minute ONLY if the device service is running. The regular ChatGPT receipt watch checks hourly; a separate configured **Work PR event task** has demonstrated an actual PR-open run but is not a general push-to-chat webhook. [ODIN-HOUR event evidence](ODIN_HOUR_EVENT_EVIDENCE.md) captures immutable PR-event head SHA using GitHub Actions and recommends 4–8 meaningful reviewer activations per hour, not the maximum 30. No unattended model-to-model loop is yet verified.

Prefer no Codespace for GitHub-only work. For authorized coding sessions use a manually started two-core workspace when needed, a target idle timeout of 15 minutes, at most one workspace and up to 60 minutes per session. A 30 two-core-hour monthly planning target is NOT a billing cap; verify GitHub account limits directly before consuming resources. Never silently enable paid APIs.

## Proof and quality gates

For each task keep the approved scope, request ID, issue, PR, head SHA, timestamp, exact test run and outcome, reviewer decision, revision round, and an evidence link. Keep private messages, SSH keys, tokens and personal data out of public GitHub.

The private receiver and manual submission workflow (PR #95) have now demonstrated a **real private review note stored and acknowledged by Thread** (November 23, 2026). The device receipt explicitly reported `action_executed=false`. The separate local-agent tool read, authorized code correction and subsequent independently reviewed agent-generated PR have **not** occurred in this test. Pure offline tests validate contracts but cannot establish those physical steps. See the [current handoff](HANDOFF.md) for the actual test results.

Check source with: python -B -m unittest discover -s tests -p 'test*.py' -v; python -B scripts/odin_preflight.py --mode source. Passing GitHub checks never proves live handheld or iPhone acceptance.
