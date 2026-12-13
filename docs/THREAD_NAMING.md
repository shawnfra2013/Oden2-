# Thread naming and repository cutover

**Thread** is the project. **Threader** is its supervised worker. **Odin 2**
is the AYN handheld, not the name of the project, GitHub repository, or
Windows workstation.

| What it is | Name to use | Older names in notes, receipts, or links |
| --- | --- | --- |
| Project and public GitHub source | Thread; planned GitHub slug `shawnfra2013/Thread` | Odin, Oden2-, `shawnfra2013/Oden2-` |
| Private GitHub transport | Thread Private Bridge; planned slug `shawnfra2013/Thread-Private-Bridge` | Private mailbox, `shawnfra2013/Odin-private-bridge` |
| Local browser interface, including Samsung | Thread Local Workstation | Odin Local Workstation |
| iPhone interface | Thread Mobile | Odin Mobile, Odin Control |
| Supervised worker and completion ping | Threader | Thread worker or Thread pilot in earlier evidence |
| AYN handheld, its controller, Android and Termux environment | Odin 2, or the Odin 2 handheld | Odin, Odin_M2, AYN Odin 2 in device records |

## Rename is not a deployment

The table records the intended repository names. Until the GitHub cutover is
verified, the existing repository links still point to the names that work
today. A repo rename does not update installed software, remotes, app labels,
GitHub Actions names, mailbox action names, or credentials. Old evidence
keeps its original names and exact revisions so it remains auditable.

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
