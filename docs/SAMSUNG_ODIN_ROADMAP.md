# Samsung Odin roadmap

## Commitments and boundaries

All 20 UI upgrades below are on the roadmap. Keep the current chat-first layout, chat URL, keyboard behavior and conversation sidebar. Put secondary controls behind **one “More tools” link** opening an optional drawer or separate view; it must be keyboard accessible and closed by default. Direct chat actions can use existing menus. This plan does not install features or change the app.

Delivery order: **Heart voice → durable task runner and progress/resume → navigation and workspace → trust and proactive tools → separate model-adapter pilot.** Advance a feature after its own acceptance test, not by changing the whole skin. Record each change's exact revision, where it was tested, what passed, and the rollback path. Keep private state, credentials, chat exports, model binaries and training datasets outside the repository.

## All 20 UI upgrades

| # | Upgrade | Acceptance target |
|---|---|---|
| 1 | Ctrl+K local search | Search indexed chats and job receipts; jump to the exact matching turn or step. |
| 2 | Pinned shelf | Pin/unpin chats and jobs without moving or deleting conversation history. |
| 3 | Project switcher | Show a workspace's allowed folders, chats and tools; enforce that scope server-side. |
| 4 | Branch from a reply | Copy context only through the chosen turn into a new chat; preserve the original. |
| 5 | Scratch chat | Clearly indicate temporary mode; no conversation history, memory writes or text logs. |
| 6 | Command palette | Discover actions by keyboard; navigation never triggers a consequential action. |
| 7 | Prompt recipes | Insert editable recipes with placeholders without silently sending them. |
| 8 | Split-pane preview | Open an artifact beside chat; close it without losing scroll position or selection. |
| 9 | Model badge | Label the verified responder as local or hosted and name the provider; never imply a silent fallback. |
| 10 | Context chips | Show exactly which allowed files and chats will be included; remove each before send. |
| 11 | Real run card | Show durable queued/running/waiting/failed/completed state, current step and last update time. |
| 12 | Resume card | Show the saved checkpoint, remaining work, and what Resume will do; prove no duplicate completed steps after interruption. |
| 13 | Blocked-by link | Jump to a real missing prerequisite, approval or error, not a generic spinner. |
| 14 | Sanitized run receipt | Copy a bounded summary with revision, checks and evidence links; exclude secrets and private content. |
| 15 | Test view | Filter failures; explicitly rerun only fixed safe checks that allow repetition. |
| 16 | Preview before action | For consequential steps show destination, scope, side effect and cost, if any, before confirmation. |
| 17 | File diff tray | Show which allowed files change; review and validate in an isolated proposal before applying. |
| 18 | Needs-you inbox | Deduplicate real blockers and approval requests. Persist read/dismiss state. |
| 19 | Sources drawer | Map material claims to source links and retrieval dates; label missing or stale evidence. |
| 20 | Focus mode | Collapse optional rails and restore them without losing chat, run or position. |

The existing Heart work is [#199](https://github.com/shawnfra2013/Oden2-/issues/199). Start runner integration from the fixed [itinerary pilot](https://github.com/shawnfra2013/Oden2-/pull/193), not arbitrary command execution. Show 11–12 first, then 13–15 as the evidence is available. Read-only system health, local file indexing and reviewed code changes are different permissions. A stronger coding model may be selected explicitly for harder work, subject to verified provider configuration and budget; never silently replace the local chat path.

## Web, notification, and account work

Start with reviewed public-text retrieval and provenance from [the documentation lookup pilot](https://github.com/shawnfra2013/Oden2-/pull/192). Treat websites and retrieved text as untrusted data. Grow coverage by approving sources and testing each connector. For notification monitoring, add opt-in scopes one source at a time, start with read-only inbox or GitHub events, deduplicate and apply quiet hours, and report only a real blocker, deadline or requested outcome. An in-app notification and a message to the user are separate delivery paths; prove each works before marking it operational.

Allow drafting as a separate step from sending or making account changes. Account workflows use supported recovery, provisioning and owner verification for authorized accounts; no automated credential guessing, verification bypass or trial-limit evasion. Do not treat Oracle as active while it is on hold. Scoped file or code actions must be observable and reversible; no arbitrary model-to-shell or self-deployment path.

## Separate adapter track: real weight updates, not live self-modification

The [manual, offline trainer](../scripts/train_adapter.py) writes a separate Qwen2 LoRA candidate from approved training and held-out examples. The [tiny-fixture CI run](https://github.com/shawnfra2013/Oden2-/actions/runs/44836310961) proved a nonzero adapter update, not useful skill gains or Samsung compatibility. Current Windows inference uses Qwen3.5 through llama.cpp; compatibility has **not** been established. Memory and practice evidence are not training.

1. Confirm a compatible base checkpoint, adapter export/inference workflow, license and resource budget before training on real data.
2. Use reviewed, consented, scrubbed examples; keep an immutable holdout and evaluate against the unchanged base for real coding tasks, refusal/permission boundaries, accuracy, latency and regressions.
3. Version the candidate and evidence separately. No personal data in Git, automatic collection, autonomous retraining, production weight edits or self-promotion.
4. Test a compatible candidate in a disposable runtime. Promote only after explicit review, version pinning and a verified one-step rollback to the previous model. A failed or inconclusive evaluation leaves the live model untouched.

See [the open-items register](SAMSUNG_OPEN_ITEMS.md) and [coder training gates](ODIN_CODER_TRAINING.md) for evidence and release procedure.
