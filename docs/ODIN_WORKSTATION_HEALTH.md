# Windows Workstation health evidence

This one-shot, read-only **probe of the running services** produces local
evidence; it does not change, restart, deploy, or supervise processes. It
writes only its own small receipt journal. It does not send alerts or
scripts, call inference, test credentials, read service logs, or open a port.
It cannot prove a response was generated. This Windows profile uses 18081
for the local model and the tracked Workstation port 8765. It intentionally
does not reuse the separate Termux model profile at port 18080.

```text
python -B scripts/odin_workstation_health.py probe
python -B scripts/odin_workstation_health.py status
```

**Probe** calls exactly two fixed GET endpoints on numeric loopback. The
Workstation must identify itself from `127.0.0.1:8765/api/health` and report
an isolated, ready service with local AI enabled and configured. The model
listener at `127.0.0.1:18081/health` must report `status: ok`; even when it
does, model inference remains explicitly `not_tested`. No redirects,
credentials, request cookies or unbounded body reads. Each endpoint has a
three-second overall deadline. A failed HTTP check is classified by a fixed
reason code, never echoed from the response.

**Status** makes no HTTP calls. It assesses the latest recorded probe and
records both the sample time and its own assessment time. Never interpret
an empty journal or a sample older than three minutes as healthy.
Unexpected clocks and unparseable receipts are also unverified. A healthy
check does not erase the last recorded problem, available in the
`last_problem` field. Journal write/read failures still emit a timestamped
unverified signal to stdout. If the monitor never starts, a separate caller
must check status or detect missing output; this script cannot guarantee
that every failure will be reported.

| Exit | Meaning | Appropriate next gate |
| --- | --- | --- |
| 0 | Both readiness checks succeeded and evidence is fresh | Controlled functional reply is a separate test |
| 1 | One or both endpoint checks failed | Inspect the named component; separate authorized recovery |
| 2 | Missing, stale, suspect clock, corrupt or unavailable evidence | Check the collector and its journal; do not infer service state |

## Runtime file map

The entries below are code and file **roles**, not a claim that any particular
Windows installation exists or matches the repository.

| Tracked source or contract | Responsibility |
| --- | --- |
| [config/odin-services.json](../config/odin-services.json), [docs/SERVICE_REGISTRY.md](SERVICE_REGISTRY.md) | Source registry and the Termux/portable source boundaries; the registry is not a Windows process inventory |
| [stage5/server.py](../stage5/server.py), [stage5/chat_provider.py](../stage5/chat_provider.py) | Workstation listener and provider configuration truth consumed by `/api/health` |
| [stage5/local_adapter.py](../stage5/local_adapter.py), [stage5/offline_profile.py](../stage5/offline_profile.py) | Explicit loopback inference adapter and optional fixed Termux profile, neither changed by this monitor |
| [stage5/index.html](../stage5/index.html), [stage5/app.js](../stage5/app.js), [stage5/style.css](../stage5/style.css), [stage5/device-controls.js](../stage5/device-controls.js) | Browser interface, status presentation, keyboard and device UI; not a service watchdog |
| [stage5/conversation_store.py](../stage5/conversation_store.py), [scripts/odin_worker.py](../scripts/odin_worker.py) | Separate chat SQLite and Termux job-state producers; no access from the health probe |
| [scripts/odin_preflight.py](../scripts/odin_preflight.py), [docs/PREFLIGHT.md](PREFLIGHT.md) | Existing source/Termux preflight; keep its evidence distinct from Windows |
| [scripts/odin_workstation_health.py](../scripts/odin_workstation_health.py), [tests/test_odin_workstation_health.py](../tests/test_odin_workstation_health.py) | This Windows contract and verification |

**Generated and local-only**: installed source copy, user-owned launcher
and shortcut, Task Scheduler registration and task history, Python/model
runner binaries and model weights, conversation database and its sidecars,
watchdog state, receipts, logs and backups. Record their roles and observed
versions in the private site runbook; do not copy their machine paths,
contents or secrets to public Git. The health journal lives outside the
checkout at `~/.odin-workstation-health/health.sqlite3`, with at most three
rows (latest probe, latest assessment, last problem). The Windows directory
inherits the local user profile ACL. Keep it on local private storage;
UNC and reparse state locations are rejected, and POSIX test hosts require
an owner-only directory. No model or session key material is read. The
repository [.gitignore](../.gitignore) covers common in-tree runtime state,
but is not a substitute for keeping private data outside the repository.

For source verification run
`python -B -m unittest discover -s tests -p "test_odin_workstation_health.py" -v`.
For separate Windows acceptance, observe both expected endpoints and a fresh
receipt under the intended user account, then prove stale/missing/problem
signaling with a synthetic journal or isolated model fixture. Do not stop
the live services just to exercise a detector. Connecting the detector to
any scheduler, alerts, or restart controller requires its own reviewed
change and acceptance test.
