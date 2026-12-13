# Windows Workstation readiness run control

Backend-only implementation of issue [#201](https://github.com/shawnfra2013/Oden2-/issues/201).
It uses the unmodified fixed readiness checks and receipt format from the
[local itinerary pilot](https://github.com/shawnfra2013/Oden2-/pull/193).
There is no browser route, Scheduler job, automatic worker, or model call
in this change. Never expose this module directly to browser origin or
message traffic. Keep the separate live Workstation app, launcher, private
chat database, and Termux worker unchanged.

## Local operator interface

Run from repository root. Use a fresh 32-character lowercase hex job ID
for a new job, and the same ID for pause, resume and status.

```text
python -B -m scripts.odin_windows_run_control start JOB_ID
python -B -m scripts.odin_windows_run_control dispatch JOB_ID
python -B -m scripts.odin_windows_run_control status JOB_ID
python -B -m scripts.odin_windows_run_control pause JOB_ID
python -B -m scripts.odin_windows_run_control resume JOB_ID
```

The Python `RunControl` adapter takes a private directory selected by trusted
startup code and exposes those same five methods, each taking only a job ID.
The CLI uses `~/.odin-workstation-run-control`. Never give it the standalone
pilot's directory or the live Workstation's data directory. The separate
SQLite journal inherits normal Windows user-profile ACLs and uses the pilot's
private state-node guards. It stores no absolute paths, credentials,
untrusted prompts, model output or raw exception text. The same job key
deduplicates concurrent Start calls. Start does not change an existing
pause. Resume changes intent, not receipts, and does not dispatch a probe.
The controller does not accept commands, binaries, network targets, model
selection, filesystem arguments, or PR requests from the caller.

| State | What the journal proves |
| --- | --- |
| `pending` | Run requested; next fixed check has no active claim |
| `step_claimed` | A bounded claim exists for the named check; not proof its process is still alive |
| `pause_pending` | Pause is durable; the already-claimed check may finish, but a new one cannot claim |
| `paused` | No active claim and no next check can start |
| `recovery_required` | A prior claim expired without committing a receipt; resume the same job with one dispatch |
| `complete` / `failed` | Ordered receipts prove terminal result; Start/Resume on the same ID do not rerun it |
| `unavailable` | The CLI could not read/write the journal or validate the request; no progress is inferred |

Status reads the journal without running a check or creating a file.
Snapshots contain desired state, actual ordered receipts and timestamps,
the current or next step, claim expiry, last receipt, and an expired-claim
flag even while paused. A lease is not a heartbeat, and pending intent is
not an active process. The CLI returns 0 for a valid nonfailed snapshot,
1 for a recorded failed check, and 2 for an unavailable or invalid request.

## Interruption and pause

Each explicit dispatch claims at most one check in a short SQLite
transaction, performs the fixed read-only probe outside the write lock, then
commits the receipt and clears its claim in one transaction. In-flight
pause applies at the boundary after that step. An interrupted process leaves
a local 20-second claim, after which another dispatch may recover the same
unfinished step. A reclaimed or expired claim cannot commit a receipt.
Duplicate evaluation is possible after process interruption but the same
job/ordinal cannot commit twice. No step has an external side effect.
Probe errors stop the job with a sanitized reason.

## Integration and evidence

Run `python -B -m unittest discover -s tests -p "test_odin_windows_run_control.py" -v`.
This suite exercises competing starts, resumes and dispatches, real process
exit before a receipt and after terminal commit (before the caller gets a
response), lease fencing, pause at the boundary, isolation, and terminal failure.
After a lost completion response, inspect the same job ID before retrying.
The test verifies that reopening returns the original ordered receipts and
repeating Start, Resume or Dispatch admits no new probe.

A later Workstation integration must preserve the existing exact Host,
loopback Origin, request header and HTTP-only session-cookie guards before
calling this adapter. Keep status separate from dispatch; do not turn a
read-only status poll into permission to execute. Use a single bounded
dispatcher behind authenticated intent and test a matching exact source
revision with an isolated Windows journal. A source test is not Windows
browser acceptance, and this PR does not add a second daemon or live runner.
