# Thread job status in Workstation

The Thread status row is separate from the local task queue. It renders a fresh,
bounded snapshot or explicitly says that the feed is stale/unavailable. Zero
counts are shown only for a valid fresh snapshot. No progress percentages or
completion claims are inferred from old local checks or a notification alone.
When a snapshot expires, the live counts become unknown. A validated receipt
and its run link stay visible, explicitly labeled as dated history.

The Workstation reads only `.thread-job-status.json` in its own private home.
The authenticated local status endpoint cannot write it or choose another path.
A trusted private publisher must atomically write a complete, sanitized snapshot
with schema 1, an integer Unix observation time, and at most 20 entries containing
only a 32-hex job ID, a known state, and a numeric GitHub run ID or null. It must
verify the originating job record and exact run before publishing. The one-shot `stage5/thread_status_publisher.py` adapter verifies a pinned private workflow run and terminal receipt before writing its sanitized snapshot. It needs an owner-provided read-only Actions and pull request credential, supplied only through its process environment, plus the exact reviewed workflow release SHA. Run it under the same private home as Workstation. It does not start jobs, install itself, or give Workstation GitHub write access. Do not enable a synthetic feed on a production launcher.

Acceptance: a real queued and running Thread job, a terminal receipt matched to
its run, and a disconnected interval must each be observed from Workstation
through the existing Samsung desktop icon after an authorized installation.

The activity line identifies the verified GitHub bot receipt and recipient Dev, its time, whether a reply is needed, and the next check. A saved receipt is not proof a wake arrived. If no approved outgoing ping or verified receipt is present in the feed, the UI does not guess one. It does not automatically send or reply to pings.
