# Thread naming and repository cutover

**Thread** is the project. **Threader** is its supervised worker. **Odin 2**
is the AYN handheld, not the name of the project, GitHub repository, or
Windows workstation.

| What it is | Name to use | Older names in notes, receipts, or links |
| --- | --- | --- |
| Project and public GitHub source | Thread; GitHub slug `shawnfra2013/Thread` | Odin, Oden2-, `shawnfra2013/Oden2-` |
| Private GitHub transport | Thread Private Bridge; GitHub slug `shawnfra2013/Thread-Private-Bridge` | Private mailbox, `shawnfra2013/Odin-private-bridge` |
| Local browser interface, including Samsung | Thread Workstation | Odin Local Workstation, Open Odin shortcut |
| iPhone interface | Thread Mobile | Odin Mobile, Odin Control |
| Supervised worker and completion ping | Threader | Thread worker or Thread pilot in earlier evidence |
| AYN handheld, its controller, Android and Termux environment | Odin 2, or the Odin 2 handheld | Odin, Odin_M2, AYN Odin 2 in device records |

## Rename is not a deployment

Both repositories were renamed on December 13, 2026. GitHub confirmed the same repo IDs and visibility (source public, transport private), with the old links resolving to the renamed repositories. A repo rename does not update installed software, remotes, app labels,
GitHub Actions names, mailbox action names, or credentials. Old evidence
keeps its original names and exact revisions so it remains auditable.

Reserve Odin 2 for the physical handheld and its device operations. Use Thread Workstation and Thread Mobile for the app names; keep old names only in explicit historical records or compatibility notes. Rename desktop shortcuts in place only after verifying the new shortcut still calls the identical launcher; do not rename the installation directory as part of a label change.

Keep literal file and service names (for example, `docs/WORK_WITH_ODIN.md`,
`~/odin-workspace`, and `odin-private-mailbox`), environment keys such as
`ODIN_STAGE5_*`, the exact UI label on the installed build, and the device's
hardware or USB-reported names until the relevant component is explicitly
migrated. Those strings are compatibility identifiers, not current project
branding.

Before the GitHub cutover, verify both repo identities and visibilities;
update and test the private workflows, source/release scripts, phone links,
and automation filters. After renaming, verify new names and redirected
links, then match a new Threader completion event to the run and receipt.
Record handheld, Samsung, and iPhone acceptance separately. Never treat a
redirect or a passing source check as proof of a live device rollout.
