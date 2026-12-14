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
- **O · Orchestrator → B · Builder → C · Confirmer is not yet integrated end to end.** Reuse [issue #190](https://github.com/shawnfra2013/Thread/issues/190) and the [role boundaries](COLLABORATION_FRAMEWORK.md#three-role-operating-model). O assigns one approved and pinned job, B proposes in isolation, and C tests the exact candidate independently. A verified Threader check is not a Builder dispatch. Match the job claim and terminal receipt, reject duplicate dispatch, and keep Workstation acceptance separate.
- **Device and phone acceptance are explicitly separate.** Odin 2, Samsung, and iPhone were not checked for this GitHub cutover. A future install needs a separately scoped, matching receipt on the intended target. Do not probe a device because a GitHub-only job is ready.

## Visibility

The current GitHub workflow reads public source metadata and writes only its private receipt. A public legacy telemetry branch still exists; do not assume all historical device metadata was private. Before any change to visibility, inventory the existing readers, public references, and checks that would need scoped access. This cutover changed neither repository's visibility.
