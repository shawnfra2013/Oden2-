# Thread job status in Workstation

The Thread status row is separate from the local task queue. It renders a fresh,
bounded snapshot or explicitly says that the feed is stale/unavailable. Zero
counts are shown only for a valid fresh snapshot. No progress percentages or
completion claims are inferred from old local checks or a notification alone.

The Workstation reads only `.thread-job-status.json` in its own private home.
The authenticated local status endpoint cannot write it or choose another path.
A trusted private publisher must atomically write a complete, sanitized snapshot
with schema 1, an integer Unix observation time, and at most 20 entries containing
only a 32-hex job ID, a known state, and a numeric GitHub run ID or null. It must
verify the originating job record and exact run before publishing. This patch
does not install that publisher, add credentials or give Workstation GitHub
write access. Do not enable a synthetic feed on a production launcher.

Acceptance: a real queued and running Thread job, a terminal receipt matched to
its run, and a disconnected interval must each be observed from Workstation
through the existing Samsung desktop icon after an authorized installation.
