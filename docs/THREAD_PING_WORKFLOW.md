# Thread ping and handoff workflow

## When to ping

When a Thread workflow starts a meaningful wait or hands off work to cloud inference, the runner, or the model, send one short FYI ping naming the job, who has the next step, what is waiting, and what work can continue. An FYI does not ask for a reply. Keep a private record of whether each expected ping was sent, delivered, acted on, missed, or skipped; log a reason only when observed. Treat a timer as a fallback, not a ping, and never count a notification as job completion. Use verified receipts for live claims and do not send duplicate or test-only pings just to show activity.

Send the FYI when the wait starts, not on the next scheduled check. If someone needs to know, notify them through their approved route and name the next step. Keep working on anything that doesn't depend on the wait. If no useful work can continue, say what is blocking it. Don't keep sending unchanged updates.

**Example:** “Waiting for the exact GitHub checks on this revision. No action needed from you. I’m checking the Windows rollout separately.”

## What each route should do

| Route | Notify when | Evidence and next step |
| --- | --- | --- |
| Cloud inference | An approved request is accepted or blocked, output is ready, or the provider fails or times out. | Use authenticated job/status evidence and the exact job ID. Notify the waiting runner or requester. A ping or status check never starts inference, switches providers, or spends credits. |
| Runner and review | A job is accepted, claimed, blocked, interrupted, or ready for its next owner. | Use the durable queue/claim or exact CI run, then notify the assigned owner. Only claim work is queued or running from the corresponding record. |
| Model and tools | A tool result is ready, required input is missing, or an already authorized model run fails. | Notify the supervising runner. Don't wake a model or run a prompt just to show that notifications work. |
| Dev and Shawn | A meaningful wait begins, an actionable blocker emerges, or verified work resolves. | Send a short FYI on the existing channel. Say what is known and whether an action is needed. No reply is expected unless the message separately asks for one. |

## Delivery and private log

Create the expected notification record with the durable job or wait transition. Use one key per job, attempt, transition and recipient. Record the exact revision when relevant, sender, recipient, route, quiet/redacted reason code, event timestamp, deadline where applicable, and the observed transport and receipt IDs. Never include prompts, tokens, plaintext logs, account details, or private message bodies.

| State | What it means |
| --- | --- |
| Expected, not sent | A recorded transition needed a notification but no send was observed. Record it once, with the last verified step. |
| Sent, delivery unverified | The transport accepted the send, but an exact receipt/wake has not been observed. Don't blindly resend. |
| Delivered | The matching receiver or transport receipt was observed. This is not evidence of a reply or completed work. |
| Acted on | An independently matched recipient action or handoff is recorded. |
| No action recorded | A reply or action actually was expected, delivery was observed, and the deadline passed with no matching action. Record the deadline and last proven step; don't claim anyone intentionally ignored it. |
| Missed, failed, or skipped | Record the actual timeout, explicit failure, unavailable route, or deterministic skip reason. Preserve the original incident if a late receipt arrives. Never time out an FYI for not receiving a reply. |

### Typed cloud receipts

New senders can label a ping as live iteration (`iteration`), follow-up (`follow_up`), or final (`final`). A typed receipt requires separate, ordered evidence for sender submission, bridge acceptance, and recipient delivery. An FYI stops at verified delivery. An actionable ping additionally closes on a matched response: acted on, declined, or not applicable. A decline closes the response, but is not action or job completion. Missing bridge acceptance, missing recipient delivery, and missing response are distinct incidents. A late receipt never erases the incident.

The caller must authenticate each observation and match it to the route and exact job before recording it. Legacy receipt IDs and gates still work; they do not imply proof of a separate transport acceptance step. A typed ledger record alone does not wire or prove a live route.

A scheduled status read is a fallback. It can resume work or detect a missed notice, but it is not a push or proof of delivery. If receipt support does not exist in the channel, say so and leave delivery unverified.

## Gates for any route that consumes the receipt log

- **Delivery:** a timeout, send acceptance, unrelated job, or scheduled poll cannot pass delivery. Label late, skipped and overdue evidence separately.
- **Action:** an FYI has no required reply. If the underlying handoff requires action, delivery never satisfies that gate; require separate matched action evidence.
- **Release claim:** neither delivery nor action proves job completion. Continue independent work while awaiting a notification; do not mark the dependent handoff green without the corresponding proof.
- **Replay:** resend no work merely because the receipt was replayed. The same committed acknowledgment can be read without holding a writer lock; conflicting evidence fails closed.

The source gates run on the private receipt ledger only after its caller has authenticated and matched the canonical job. A route doesn't enforce them in production until it is wired and its intended recipient has been observed.

## Prove before calling it live

For each route, use one approved, bounded job and match its actual wait or handoff, event, intended recipient, observed delivery, and terminal outcome. Separately test a wrong job and revision, duplicate, unavailable route, a required action with no follow-through, and late recovery. A successful source test is not a live transport test. Log test type, target, exact revision, observation time, outcome, and next action. Do not re-send an old job or run a paid model just to get a green result.

**Current evidence:** One GitHub check-only pilot and one Cloudflare staging report produced real matched wakes. The Cloudflare proof made no inference call and staging was closed afterward. The separate cloud inference probe has an HTTP/log result, not a verified private push. Automatic queued/running feed to the Samsung Thread Workstation, production cloud inference pings, runner/model handoffs, and unattended logging across every route remain unverified. This workflow defines the rule; it does not claim those integrations are deployed.

Related: [Thread operating agreement](../ODIN_WORKFLOW.md), [request trace and timeout backlog](https://github.com/shawnfra2013/Thread/issues/86), and [Workstation activity](https://github.com/shawnfra2013/Thread/issues/178).
