# Thread GitHub repository cutover

Proposed canonical path: `shawnfra2013/thread`. Existing path:
`shawnfra2013/Oden2-`. GitHub repository ID: `1414399089`.
This document is preparation, not a record of a completed rename.

## Cutover gates

1. Keep the release gate, status snapshot and PR event proof tied to the same
   repository identity. Validate old- and new-name events and reject another
   repository even if it reports one of those names. Exact-SHA checks remain
   unchanged.
2. The source candidate accepts only the two exact legacy/new origins and
   permits dashboard Actions links for those names. The updater additionally
   binds successful CI to the stable repository ID. Audit legacy public
   mailbox/telemetry URLs and external scheduled checks/workflow consumers
   separately; do not assume they follow redirects or test real writes to them.
3. Review and merge the compatibility changes before renaming. After the
   GitHub rename, verify the same ID, main revision, pull requests and Actions
   links, then verify one exact-commit source run. An old link redirect does
   not prove that a hardcoded comparison, service, or scheduled check works.
4. Update authorized clones and integrations in their own scope. Keep the old
   name reserved for redirects; do not rename the separate private mailbox,
   deployment identifiers, or device services. Record failures and rehearse a
   rollback before device integration.
