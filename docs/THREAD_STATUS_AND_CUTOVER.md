# Thread implementation and remaining work

December 13, 2026, UTC. This is the cutover checklist for the existing
repositories and issue tracker, not a new backlog or a deployment record.
Thread is the project, Threader the worker, and Odin 2 the AYN handheld.
The intended repository names are Thread (public source) and
Thread-Private-Bridge (private transport). Neither has been renamed.

## Implemented and pushed

| Work | Evidence and boundary |
| --- | --- |
| Repeatable GitHub completion push | Private bridge PR #3 is merged. An owner-started GitHub job checked the pinned source revision and sent one matched bot event. This does not get its result from the Cloudflare Worker. |
| Native run identity + completion push | Public draft [#224](https://github.com/shawnfra2013/Oden2-/pull/224) and private bridge test PR #2 contain the verifier and paired GitHub Actions proof. The live proof accepted a GitHub-issued identity, rejected wrong scope and replay, and matched one private wake. No PEM was used. Cross-process Cloudflare replay protection is not deployed. |
| Naming and history | [#225](https://github.com/shawnfra2013/Oden2-/pull/225) is source-tested on its recorded draft head. Commands, service identifiers, prior evidence, and existing working links remain intact. No app label or repo setting changed. |
| Compatibility work | Private bridge draft #4 prepares three workflows for either naming pair. This source slice updates the updater's CI identity check, event receipts, mobile status name resolution and links, and the manual source release gate. Public snapshot and terminal calls and the diagnostic command route now address the same repo by ID. The same draft now accepts either approved SSH bridge name and pins encrypted mobile mail to the private repository ID. Private bridge draft #4 also fixes retry of an existing feedback request without an extra write. These are compatibility drafts, not installed changes. |
| Earlier cloud and desktop work | [#221](https://github.com/shawnfra2013/Oden2-/pull/221) holds separate cloud staging evidence; [#179](https://github.com/shawnfra2013/Oden2-/pull/179) is the Samsung read-first register. Device acceptance is separate and is not part of this GitHub-only rename. |

## Remaining, in order

1. **Review the compatibility patches and finish the remaining bindings.**
   Confirm the exact source and bridge draft heads and CI. Review and exercise the migrated mailbox and encrypted-chat handlers. Inspect
   the remaining rollout script, the optional Cloudflare notice endpoint, and active
   watches for exact old slug bindings. Confirm the feedback retry fix on the
   final workflow revision; no resubmission is allowed.
2. **Prepare release safely.** Prove old and new names retain the intended
   numeric repo IDs and public/private visibility. Test old-name and proposed
   new-name fixtures and reject lookalike repos with different IDs. Review the
   change and enumerate pending GitHub receiver and automation adjustments before
   authorizing a cutover. Device-origin changes are a separate rollout. Do not create replacement repos at the old slugs.
3. **Cut over on GitHub with explicit approval.** Apply reviewed compatibility code
   first. Rename the two existing repos, rebind GitHub watches, then verify
   the new canonical names and IDs, visibility, old redirects, exact-commit CI
   and a new matched Threader push. Stop or roll back on a broken binding;
   do not silently substitute a status check for a wake.
4. **Only if separately requested, verify a named target after an authorized install.** Samsung:
   launcher/recovery and exact source revision. Odin 2 handheld: git origin,
   supervised mailbox and one matched device ping. iPhone: status links and
   signed-in/mobile acceptance. No shared rollout or history is inferred.
5. **Keep optional expansion separate.** One bounded Cloudflare identity and
   durable replay test with no PEM, then connect the Cloudflare job to the
   push receiver if approved. A supervised coding trial and iPhone status
   integration remain follow-ups, not conditions disguised as a PASS.

Operational ownership and stop rules: [working guide](WORK_WITH_ODIN.md),
[release gates](RELEASE_GATES.md), and [GitHub orchestration issue #190](https://github.com/shawnfra2013/Oden2-/issues/190).
