# Thread supervised cloud job pilot

For current rollout evidence across Cloudflare and device apps, see the [Thread release and app status handoff](HANDOFF.md#thread-release-and-app-status--december-13-2026).

Refs [#220](https://github.com/shawnfra2013/Oden2-/issues/220).
This is a separate dark-by-default Worker, not an update to the live inference
pilot. It runs a fixed synthetic readiness contract and verifies its stored
checkpoint. No model calls, accounts, workspace edits, job parameters, alarms,
or automatic retries. A supervisor drives both steps; status does not advance.

- `POST /jobs/<32-lowercase-hex-id>` registers the stable caller-selected ID
  without running a step. Repeating registration returns the same persisted state.
- `POST /jobs/<id>/advance/0` and `/advance/1` address the two fixed steps.
  Repeating a committed ordinal returns existing state without starting the
  next step. An out-of-order advance returns 409; unknown IDs are not created.
- `GET /jobs/<id>` reads status only. A 503 means result unverified; inspect that
  ID before retrying. Receipts are stored atomically with progress by the
  [SQLite Durable Object transaction](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
  Work before commit is read-only and may be reevaluated; committed steps cannot
  be repeated by a fresh request. There are no external effects to replay.

Use a separate Worker secret, not the inference pilot credential; keep routes
and preview URLs disabled except for an authorized private staging test.
Verify the actual host with the same ID before/after a checkpoint and after
an intentionally lost acknowledgment, a rejected request, and a read-only
status. Check the persisted receipts against local expectations. Demonstrate
rollback by disabling new requests and restoring the prior approved Worker
version without deleting the Durable Object namespace. Tests in Node use
on-disk SQLite but do not prove Cloudflare deployment, routing or rollback.

Offline request-to-disk checks reopen the SQLite journal on each request,
reject step two before step one, lose one reply after a commit, then replay
both ordinals sixteen times each. A returned result for another job ID is
UNVERIFIED. A local fake of the Durable Object binding is not hosted proof.

## Recorded staging result

[Hosted test evidence](https://github.com/shawnfra2013/Oden2-/issues/220#issuecomment-7669617224)
is pinned to source `fd48a365df6da8c75f9b932d91c6272d19ab7960`.
A supervised synthetic job recovered its saved checkpoint after the client
discarded a reply. Four concurrent replays left both receipts unchanged.
Rolling back disabled access; restoring the tested version returned both
original receipts. The route and previews were disabled after testing.
Host-side interruption before commit remains unverified; local SQLite rollback
passed. No production rollout or model autonomy is implied. Do not enable
this Worker for regular use before identifying its approved caller and job.

## Next job input: public GitHub snapshot evidence

The existing snapshot workflow now includes `evidence-v1.json` alongside
its two Markdown reports. Data is limited to repository, workflow, exact
revision, observation time and a pinned source-check run. No issue titles,
private/device state, tokens or raw errors enter this file. The offline
validator refuses unexpected identity/version, stale/future snapshots and
missing evidence, and distinguishes pending, passed and failed source CI.
Before use, the caller must confirm this is the actual GitHub artifact for
the expected snapshot workflow run; a self-declared JSON identity is not
provenance. This change does not connect the cloud job to GitHub or change
any Cloudflare route or schedule.

The tested intake helper in `scripts/odin_project_snapshot.py` accepts archive
bytes and metadata obtained from the authenticated GitHub connector. Pin both
the snapshot producer revision and the independently observed target revision;
they normally differ in a review-branch check. The helper requires a completed
successful snapshot run in the expected repository with the pinned GitHub
workflow ID, and matches the archive
checksum before reading the single bounded manifest. A reviewer must not treat
JSON supplied by a model or browser as authenticated GitHub metadata. The
intake report remains separate from the cloud job until a trusted caller is
wired to the worker; no new public route or credential is required for this
slice.

### Optional private snapshot receipt path

A narrowly scoped authenticated publisher can submit an exact PASS, FAIL, or PENDING receipt
created by the Python GitHub verifier. `POST /snapshots/<id>` uses a separate
publisher secret; the existing supervisor secret can only read that receipt
at `GET /snapshots/<id>`. Both flags default off and the secrets must differ.
The output records evidence, not automatic job execution. Same-ID repeats
return the original record; conflicting receipts require a new ID. A stale
record stays visible as UNVERIFIED with the last verified receipt preserved.
No arbitrary archive, GitHub credential, model prompt, or executable input
is accepted by this Worker. Nothing here wires a live publisher yet.

The protected `GET /snapshots/latest` view separates the latest observation
from the last good receipt. A verified in-flight run is PENDING, not green;
it leaves the last PASS visible as history only. Job callers should pass
`?revision=<40-lowercase-hex-commit>` to that read. An absent or different
observation then returns UNVERIFIED and keeps prior evidence as history.
An unqualified read remains available for the project overview. Arrival order does not override observation time;
a late older pass cannot hide a newer failure. Conflicting same-time records
are refused when they collide with the current pointer. Job IDs remain immutable. Earlier stage
receipts remain readable by ID, but are not migrated into the current pointer.

**Staging recovery note:** after a credential change, Cloudflare rejected a
version rollback because an older version had different secrets. Close routes
first; if rollback is denied, upload the reviewed code with both flags off and
the current bindings. Do not force a rollback or delete the journal.

### Recovery hook for the fixed job

If the journal reply to Start or Advance is lost, the Worker reads the same
job once. It returns the stored result with `X-Thread-Result: reconciled`
only if that job exists for Start or the requested checkpoint is present for
Advance. Missing, earlier or unreadable evidence still returns UNVERIFIED.
It does not resend the write, run a model, or advance another step. If the
client loses the whole HTTP response, it should still read the same job ID.

### One-Start project report (draft, separate opt-in)

With all three pilot switches enabled, an authorized supervisor can Start a
fixed read-only report with `POST /reports/<id>?revision=<exact-main-sha>`.
The input is the already-published, matching snapshot, not caller-supplied
evidence. A missing or wrong input does not schedule a job. The journal
schedules one [Durable Object alarm](https://developers.cloudflare.com/durable-objects/api/alarms/),
then persists the pinned input. A wake without a persisted job does nothing.
Read with `GET /reports/<id>`; a repeated Start with that same ID and revision
returns its existing state. The alarm builds the report in two durable stages.
The job can be done while the report correctly says source checks failed.
An overdue job is unverified, not silently green. The report has no model calls,
external effects, or manual Advance route.

Start and wake share the three-switch gate. Closing any switch prevents a
queued wake from processing a report. Missing report or snapshot methods
block Start explicitly and do not change the journal. A timing or storage
error during a confirmed wake can still be retried by the host; no client or
model resubmits a write on its behalf.

The journal also checks that alarm scheduling, durable flush and transactions
are available before it accepts a new report. A wake consumed while the pilot
is off does not automatically rearm when it is reopened.

A terminal wake stores one versioned bridge event **in the same write** as the
final report or confirmed unverified outcome. It carries only the event ID,
job ID, revision, phase, receipt ID if present, and UTC time. Polling a waiting
job, projecting an overdue state, or replaying a finished wake does not emit a
new event. A future private relay can dedupe on event ID and read the report
using the matching job ID. Persisting the event does not itself wake Dev.

The receiver-side check in `scripts/thread_report_notice.py` compares an
untrusted wake with the independently requested job and revision and the
report read from the authenticated Worker. It produces only a notification
candidate, preserving FAIL, PENDING and UNVERIFIED rather than calling them
success. The relay must keep acknowledged event IDs durably and recover
uncertain delivery before retrying. This source helper grants no permissions
and does not establish an event transport.

The optional private sender is off by default. Its staging destination is the
private bridge test PR, not the public source repository. When explicitly
configured with a repository-scoped fine-grained token, the sender posts a
metadata-only marker after the terminal event is durable. The reader still
must reconcile the exact report; a comment alone is not a completion. An
ambiguous POST is checked by reading for the exact marker from the expected
sender; it is not submitted again if delivery remains uncertain. The token
is a server-only secret. This source does not set the token or activate a
subscription, and must not be called operational without an actual wake.

**Delivery acceptance: no verified ping, no pass.** A posted comment proves
GitHub accepted or retained the marker, not that Dev was woken. A job result
and its notification have separate outcomes. For milestones and actionable
failures that require a notice, report delivery as verified only after the
private trigger fires and the receiving side reconciles the same receipt.
Routine progress updates do not generate notifications.

The staging sender additionally requires an exact, preselected job ID
(`THREAD_NOTICE_JOB_ID`). Other jobs complete silently. This is a narrow
staging control, not a policy for sending every future routine report.

### Verified staged delivery

On December 13, 2026 a single authorized cloud Start saved its exact-revision
report, posted one marker to the private bridge, and delivered a matching wake
in about three seconds after the report was recorded. GitHub's comment was
read back and matched to the independently fetched authenticated report.
No inference, device runtime, or production notification was involved. The
staging route and all switches were off again after the test.

Use manual redirect handling for GitHub requests and reject non-success
responses. Cloudflare's staging compatibility date did not support
`redirect: "error"`; the runtime rejected the request before it reached GitHub.
Lookup failures and uncertain sends now leave separate durable status, without
logging secret material or automatically repeating a send.

### Staging-only Builder admission

The existing Worker contains a default-off claim route guarded by a server-owned, short-lived exact plan and a distinct pinned GitHub Builder identity. Check-only identities cannot claim. Claims write one durable receipt per job even if admissions race. A claim does not start inference, produce a candidate, independently confirm it, or deliver a wake. The private Builder workflow and same-job result/receipt route must be reviewed and verified before enabling this path in staging; do not enable it as part of review.

A separately scoped Builder result may return the exact candidate SHA only after the same job has been durably claimed. A candidate is never a verifier verdict. Same-candidate replay returns the existing receipt; a conflicting candidate is refused. Independent Confirmer evidence and an authenticated terminal notification still require their own wiring and staging proof.

The independent Confirmer has its own proof of identity and planned run. The Worker rejects a Builder token as a verdict, refuses a verdict for a different candidate or check set, and records one receipt per job. This is receipt storage, not proof the Orchestrator woke or acted.

The staged Worker arms its own event handler and keeps one acknowledgment tied to the exact candidate and verdict. A missing record is never acknowledged, and duplicate alarms return the saved acknowledgment. This source slice only decides whether the job is ready for review or needs revision; it does not start a further build or prove a live wake.

A staging Builder cannot claim before a durable release for the same registered first attempt. Release uses its own distinct owner workflow identity and is bound to the job, revision and intended Builder run. A replay returns the saved release; it does not create a second one. The source gate does not itself start or wake a GitHub run, and it is not deployed.
