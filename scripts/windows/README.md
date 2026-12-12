# Windows workstation logon hook

`odin_startup_hook.ps1` registers **Odin Workstation Startup**, an opt-in task for the current interactive user only. It uses the existing local `Supervise.ps1` and its bounded restart loop. It does not open a browser, reboot the machine, download software, change execution policy, use administrator privileges, or start the task at registration.

## Verify before installing

1. Verify the existing local workstation, model authentication and loopback binding in the current running copy. Review both `Odin.ps1` and `Supervise.ps1`; note their expected SHA-256 hashes from the reviewed copy, not newly computed hashes treated as approval.
2. Use the exact installed PowerShell 7 executable already used by the verified **Open Odin** launcher. Windows PowerShell 5.1 is not interchangeable with the current supervisor environment.
3. Run the helper with `-Mode Status -SecureDirectory <reviewed directory> -PowerShellPath <reviewed pwsh.exe>`. A name conflict or unreadable scheduler inventory is a stop, not permission to overwrite an existing task.
4. Run `-Mode Install -LauncherSha256 <reviewed hash> -SupervisorSha256 <reviewed hash> -WhatIf` with the same directory and executable. Confirm status was unchanged. A restricted execution environment may block Windows scheduler access even for read-only inspection; do not try to bypass it or replace an unrelated task.
5. Apply once without `-WhatIf` only from the authorized operator context after those checks. Confirm root task path, owner, Limited privileges, Interactive logon, a single logon trigger and action, and no passwords in arguments. Do not manually start a second supervisor while one is active.

## Device acceptance and rollback

At a convenient sign-in after a full restart, confirm the supervisor starts without opening a terminal or browser, then open the same workstation shortcut and send a harmless local prompt. Confirm only the intended loopback listeners exist, anonymous model access is denied, both services are healthy, and the same shortcut still opens the workstation. In a controlled maintenance window, exercise one model-process recovery and note the result. Do not claim a system boot check from a controlled process restart alone.

Use `-Mode Remove` with the original directory and PowerShell path to remove only this managed registration. It does not intentionally terminate Odin processes or alter the shortcut or databases. To stop a running supervisor or the local app, use the separate reviewed workstation runbook. If Windows reports different task ownership, stop and inspect rather than forcing removal.
