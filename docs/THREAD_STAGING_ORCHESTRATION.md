# Supervised staging orchestration

Keep the approved job, its exact workflow revision, its held Builder run, and terminal evidence separate. A sent request is not a receipt; a receipt is not a wake or an acknowledgment.

1. Register the signed GitHub revision for the approved job. Start or reconcile the Builder only after matching registration. One job binds one revision.
2. Release only after a matching, unexpired Builder hold is independently verified. A queued run is not a hold. If a Builder has exited, report the blocker instead of dispatching a useless release.
3. Builder submits a candidate; the independent Confirmer judges that exact revision. An accepted verdict must wake the Orchestrator and receive a matching acknowledgment.
4. For a pass, send the verified completion receipt and close with no further action. For failure or missing evidence, notify the next owner with reason, last verified step, and the authorized next action. Never silently retry an uncertain write.

`staging-handoff.mjs` makes these next-action decisions without model inference. The approved staging release route already uses it to enforce the hold for GitHub-registered jobs. The live Orchestrator dispatch adapter, verified wakes on failure paths, and a full run without Dev intervention are still separate acceptance gates. Preserve owner authorization; do not let the Builder dispatch its own release or the Confirmer approve its own candidate.

## Proof without Dev as the relay

A supervised diagnostic can prove an individual step, but it is not an independent workflow pass. After one owner-approved start, Dev only observes and verifies existing evidence. Thread must recognize the exact GitHub run, acknowledge each handoff, take the next already-authorized action, and report a blocker or verified outcome without a manual release, pasted run ID, forwarded receipt, or rescue. If Dev intervenes, label that attempt supervised and retain the blocker. The next independent attempt needs a fresh approved job.

The staging-only owner-enrollment mode is opt-in and remains off. It carries an explicit narrow release permission in the prior owner-approved registration and releases only the first matching signed Builder hold with a watchdog armed before claim. It does not start GitHub jobs by itself, give the Builder approval authority, or replace the independent Confirmer. Live dispatch and both confirmation/start notices must be proven separately before claiming unattended execution.

Every handoff names the next owner, action, reason, and expected proof. The caller supplies the deadline from the approved job record; a missing deadline on an automated wait is a preflight gap, not proof that a watch is armed. Human approval is distinct from a transport deadline. Cloud-side acknowledgments and internal wakes are part of the handoff; user-facing alerts for starts, completions, and issues are deferred to the existing notification item on issue #190. This source projects the information but does not itself dispatch GitHub or deliver notifications.
