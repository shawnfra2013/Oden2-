# Thread supervised cloud job pilot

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
