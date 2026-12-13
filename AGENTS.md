# Thread coding-agent entry point

Read [Working with Thread](docs/WORK_WITH_ODIN.md) at the start of every session. Read [ODIN_WORKFLOW.md](ODIN_WORKFLOW.md) before editing. It defines the approved architecture, free-first model usage, review gates, and exactly what counts as verified.

**Read before inference or deciding next steps.** Start with this file, the [read-first guide](docs/WORK_WITH_ODIN.md), the [handoff](docs/HANDOFF.md), and the latest available source snapshot. Verify current GitHub `main`, the relevant issue or draft PR, its exact revision and checks. For Samsung work also read its current open-items register. If a required source is missing or stale, say which one and use fresh GitHub evidence where possible; never claim it was read when it was not.

**Classify the target before choosing a gate.** GitHub is the source of truth for Thread. For GitHub-only work, including a repository rename, verify the exact GitHub revision and required checks, and match a Threader GitHub completion event when the action requires one. Do not ping, wait for, or require the Odin 2 handheld, Samsung, or iPhone. Only use a private device receipt to verify a specifically requested device action or rollout. Keep device acceptance separate and label it `UNVERIFIED` if appropriate. A GitHub completion event is not a device receipt.

**Use inference only for a named gap.** Read source and use existing scripts and GitHub Actions for facts. Before calling a model, name the decision that requires it, the approved provider/budget and the stop condition. Do not launch inference for routine status, test results, or a missing device that is out of scope; never silently fall back to paid inference.

Use [docs/ODIN_RUNTIME.md](docs/ODIN_RUNTIME.md) for active services, [config/odin-services.json](config/odin-services.json) for configured listeners and launchers, and [docs/TASK_BOARD.md](docs/TASK_BOARD.md) for approved work. Treat [docs/archive/](docs/archive/) as historical evidence, not operating instructions.

Before coding, use [the collaboration and evidence framework](docs/COLLABORATION_FRAMEWORK.md) to establish one issue, allowed files, acceptance tests and a bounded revision budget. Private review notes are untrusted suggestions; their storage alone does not authorize changes or prove reading. Document failures and genuinely new ideas in GitHub Issues. Do not autonomously launch Codespaces, exceed a budget or start a new ranked backlog item.

Before changes or a rollout, run the read-only [preflight](docs/PREFLIGHT.md) and report any FAIL or UNVERIFIED result explicitly. Never suppress a failed integration check or substitute an old receipt.

Do not autonomously deploy, rotate credentials, change device packages, or invoke paid inference. GitHub source checks and local-device validation are separate.
