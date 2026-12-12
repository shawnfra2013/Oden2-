# Workstation readiness card

The compact card below the existing Activity queue is one operator-facing
readiness slot. It reuses the unmodified fixed itinerary and run-control
backend, with a private journal at `~/.odin-workstation-readiness`. It is
separate from the chat database, the standalone CLI's journal, and Termux's
task worker. It never runs models, shell commands, network tasks, or
user-selected executable or path inputs.

The card is hidden and inert unless the local Workstation is launched with
`ODIN_STAGE5_READINESS=1` by its trusted startup configuration. This source
change does not enable the setting on any machine. The only browser endpoint
is `POST /api/readiness` with the existing exact loopback Host and Origin,
custom request header and HTTP-only cookie. An explicit **Start** or
**Resume** admits at most one bounded worker to the server. Each admission
can attempt at most three fixed dispatches; it does not spawn a process or
an additional daemon. Pause durably stops future claims and lets the
already-claimed check commit. Status uses a read-only journal transaction.
The browser polls only status, at two-second intervals for at most
18 attempts and only while a run or cooldown can change. Disabled, failed
and unavailable states do not trigger automatic work.

The server assigns a stable current job ID. Refresh or application restart
reads that same job; neither automatically resumes it. Start on an empty
slot uses a null expected ID. A terminal run may be repeated only by
explicit Start after the server's cooldown and only from a view with the
current ID. Stale IDs fail closed. Historical receipts remain private;
the card shows only the current run. A claim is not a heartbeat: if a
process was interrupted, the lease can expire without a receipt and an
explicit Resume recovers the same job. Dispatcher failure is shown
separately from durable evidence. No estimate or animation counts as a step.

The card displays each actual committed receipt and timestamp, and the
last sanitized evidence. An unavailable or timed-out status request clears
the displayed progress instead of quietly reusing old data. Use **Refresh
status** to check after a timeout or exhausted polling budget; a new mutation
requires an explicit click. No saved chats, task-grid controls, Copy,
Heart or microphone behavior is changed by this feature.

Source acceptance covers authenticated and denied HTTP requests, one active
real job, and Chromium Start/Pause/Resume with reload, actual receipts and
unavailable state. Before any live promotion, test an isolated Windows
instance with a separate journal, exact source and reviewed enable flag,
including restart recovery and unchanged chat/voice controls.
