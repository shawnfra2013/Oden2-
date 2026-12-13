# Thread cutover and bridge coverage

December 13, 2026 (UTC). [Thread](https://github.com/shawnfra2013/Thread) is the public source and [Thread-Private-Bridge](https://github.com/shawnfra2013/Thread-Private-Bridge) is the private transport. Both kept their original GitHub IDs and visibility; previous names redirect. [Naming history](THREAD_NAMING.md) explains the old labels. Threader is the worker; Odin 2 is the handheld.

## What passed

| Leg | Evidence and limits |
| --- | --- |
| Source and private compatibility | Source [docs #225](https://github.com/shawnfra2013/Thread/pull/225) and [runtime #226](https://github.com/shawnfra2013/Thread/pull/226) merged. Exact source `c5350a324c090407af55d68ae217a8a8e46a8484` passed project, browser and CodeQL. Private bridge [#4](https://github.com/shawnfra2013/Thread-Private-Bridge/pull/4) merged and exact private validation passed at `c0cf5dde1f9fbd51f4d18b649b3356c56cd1a6d5`. No device request is automatically sent by a merge. |
| Dev → GitHub → Threader | [Post-rename GitHub run](https://github.com/shawnfra2013/Thread-Private-Bridge/actions/runs/49134793502) ran once on the renamed bridge and checked the exact selected source revision. It did not run code from the checked source PR. |
| Threader → private receipt → Dev | The same run wrote one verified bot receipt. The incoming event reached Dev roughly two seconds later and the run, comment ID, source revision and PASS matched. This is a push, not a scheduled status poll. |
| Native job identity and replay | The [separate post-rename test](https://github.com/shawnfra2013/Thread-Private-Bridge/actions/runs/49134944321) accepted one GitHub-issued short-lived identity, rejected a wrong scope and a replay, and produced a matched private wake. The replay guard here is the isolated test runner, not a production Cloudflare database. |
| Feedback repeat behavior | Private workflow fixtures verify that an identical saved request reads back without another write, and changed or missing requests are blocked on rerun. No real device feedback was sent. |

## What remains

- **Live GitHub state is available on request, not a shared live workspace.** The repository's review watch was rebound to the new name; its next qualifying review event still needs its own delivery evidence. Passing the private wake is not proof of that public review watch.
- **Cloudflare is not a live leg of this route.** The supervised job pilot's route, previews, and job/notice switches were off when checked. Earlier staging evidence remains historical. To prove this leg, accept one approved signed job, observe a terminal receipt, then match its real completion wake to the same job. Verify duplicate, lost reply and unavailable receiver behavior without redoing work.
- **Planner → builder → verifier is not yet integrated end to end.** Reuse [issue #190](https://github.com/shawnfra2013/Thread/issues/190). First prove one intentionally small job: Dev owns the run, a planner produces an approved manifest (task, exact base, paths, stop conditions), a builder proposes one patch on a review branch, and an independent verifier checks the exact head. Use a common job ID and durable receipts; also prove that duplicate delivery cannot start a second build and a blocked worker leaves a visible status. Workers report evidence; they do not silently change scope or approve their own code.
- **Device and phone acceptance are explicitly separate.** Odin 2, Samsung, and iPhone were not checked for this GitHub cutover. A future install needs a separately scoped, matching receipt on the intended target. Do not probe a device because a GitHub-only job is ready.

## Visibility

The current GitHub workflow reads public source metadata and writes only its private receipt. A public legacy telemetry branch still exists; do not assume all historical device metadata was private. Before any change to visibility, inventory the existing readers, public references, and checks that would need scoped access. This cutover changed neither repository's visibility.

## Ordered implementation checklist

1. **Done: GitHub request, execution, saved receipt and wake.** Both renamed repos have stable IDs. The live check and the separate native proof crossed the private bridge and woke Dev without a PEM. Keep this as the regression gate.
2. **In review: retire the legacy public device route.** Unauthenticated status should expose source checks only. Authenticated device status and the two supported mobile diagnostics use the private mailbox. Test old public writers fail closed and a browser lock clears loaded private status. Review, then separately verify the intended deployment; source tests are not a rollout.
3. **Required before source visibility changes:** prove a scoped source-read credential for Threader and the intended mobile/backend reads, with no cross-use of mailbox credentials. Preserve equivalent required security checks and Actions budget. Audit public legacy refs/artifacts and select private storage for training inputs and candidates. Obtain the owner's final confirmation before the visibility switch; do not upload training data or weights to a public branch.
4. **Next core feature: one supervised planner → builder → verifier handoff.** Use the existing issue #190, one exact base revision and one private job record. Accept a bounded manifest, produce a reviewed patch on a scratch branch, test independently, then match the final receipt and wake. Exercise a blocked step, replay, and dropped acknowledgement; no agent approves itself.
5. **Cloudflare and interfaces are separate.** Prove one native-identity staging job with a durable replay claim and matched real push before promoting cloud automation. Samsung, Odin 2 and iPhone installation/testing happen only if those targets are requested and never gate GitHub-only work.
6. **Training is a later gated step.** Keep approved examples and held-out tests private; train a separate adapter candidate. Promote only after a measured improvement and an explicit review. Do not modify active weights, run autonomous training, or reuse private examples as public CI fixtures.
