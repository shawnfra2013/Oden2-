# Local itinerary pilot

This operator-only CLI is a first durable runner for fixed, local checks. It
does not execute natural-language tasks, run subprocesses, call a model, use
network services, read project secrets, or change host settings. It is separate
from Stage5's current queue counts, the Termux task worker and its GitHub
mailbox, and the coding-task contract and lease. Those contracts govern source
proposals and file scopes; they do not authorize a local job or remote action.

## Run a fixed itinerary

From the repository root, choose a fresh 32-character lowercase hexadecimal
job ID (for example, Python can produce one with
`python -c "import uuid; print(uuid.uuid4().hex)"`). Replace `JOB_ID` below.
Use the same ID when resuming; use a fresh ID for a fresh measurement.

```text
python -B scripts/odin_itinerary.py enqueue JOB_ID
python -B scripts/odin_itinerary.py step JOB_ID
python -B scripts/odin_itinerary.py status JOB_ID
python -B scripts/odin_itinerary.py run JOB_ID
```

`step` performs at most one check. `run` stops after completion or a recorded
failure. `status` opens the existing journal read-only; it creates no state.
Each command emits a single JSON job snapshot. Exit codes: 0 for pending
or complete, 1 for a recorded failed probe, 2 for invalid input or unavailable
state. There is no delete, retry-policy change, or arbitrary command action.

## Durability and evidence

The only plan, `local-readiness-v1`, records three ordered checks: runtime
versions and OS family, capacity on the volume containing the journal and
logical CPU count, then local receipt order. The capacity check does not rate
performance or measure free RAM. The receipt check does not attest to
deployment or external evidence.

Each receipt commits in a short SQLite transaction with one writer, a
job/sequence primary key and a job/step uniqueness key. A retry skips committed
work. If the process dies before committing a receipt, the next `step` or
`run` opens the journal for normal SQLite recovery and reruns the unfinished
read-only probe. It may **evaluate** an interrupted probe twice, but records at
most one committed receipt per step. Expected probe errors stop the itinerary
with a sanitized failure code. Independent processes serialize, rather than
running overlapping probes, and a busy or inaccessible journal returns a
nonzero result that can be retried with the same ID.

The journal is `~/.odin-workstation-itinerary/itinerary.sqlite3` outside the
checkout; on Windows it inherits the current user's profile ACL, so keep it
under the ordinary private local profile rather than a shared folder. The
runner rejects symlink/reparse state nodes and Windows UNC state locations, and
requires an owner-only directory on POSIX. It records no absolute paths,
credential material, prompt content, or raw exceptions. Nevertheless, keep
machine observations private. Do not commit journal files or SQLite sidecars,
copy them while a job writes, or place them on a network/sync share. There is a
1,000-job bound and no automatic pruning. No schema migration or existing job
database is touched.

## Verification and boundaries

Run `python -B -m unittest discover -s tests -p "test_odin_itinerary.py" -v`.
Tests cover a process exit after INSERT but before commit, duplicate enqueue
and completion replay, two concurrent runners, job isolation, ordered
receipts, limits, fail-closed inputs, and private state checks. The next
Windows acceptance step is an isolated user-area run with a synthetic job:
interrupt and resume it, verify three unique receipt rows, and confirm that
the live Workstation URL, process, and state are unchanged. Source tests are
not that device acceptance.

No GUI integration, scheduled execution, arbitrary tools, unattended agent,
GitHub Actions dispatch, or cloud fallback is provided by this pilot.
