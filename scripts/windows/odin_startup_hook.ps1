[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidateSet('Status','Install','Remove')][string]$Mode = 'Status',
    [Parameter(Mandatory)][string]$SecureDirectory,
    [Parameter(Mandatory)][string]$PowerShellPath,
    [ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$LauncherSha256,
    [ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$SupervisorSha256
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$name = 'Odin Workstation Startup'
$taskPath = '\'
$marker = 'Odin Workstation per-user local supervisor; managed by odin_startup_hook.ps1.'
$folder = Get-Item -LiteralPath $SecureDirectory
if (!$folder.PSIsContainer -or $folder.Name -ine 'secure' -or $folder.FullName -notmatch '^[A-Za-z]:\\' -or
    $folder.FullName -match '["\r\n]' -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected the existing local Odin secure directory.'
}
$launcher = Get-Item -LiteralPath (Join-Path $folder.FullName 'Odin.ps1')
$supervisor = Get-Item -LiteralPath (Join-Path $folder.FullName 'Supervise.ps1')
foreach ($file in @($launcher,$supervisor)) {
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Expected regular launcher files, not directories or links.'
    }
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
try { $userName = $identity.Name; $userSid = $identity.User.Value }
finally { $identity.Dispose() }
$engine = (Get-Item -LiteralPath $PowerShellPath).FullName
if ($engine -notmatch '^[A-Za-z]:\\' -or $engine -match '["\r\n]' -or
    [IO.Path]::GetFileName($engine) -ine 'pwsh.exe' -or
    !(Test-Path -LiteralPath $engine -PathType Leaf)) {
    throw 'Use the installed PowerShell 7 executable from the reviewed Open Odin shortcut.'
}
$arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -File "{0}"' -f $supervisor.FullName
Import-Module ScheduledTasks
$taskInventory = @(Get-ScheduledTask)
$existing = @($taskInventory | Where-Object { $_.TaskName -ieq $name -and $_.TaskPath -eq $taskPath })
$equivalent = @($taskInventory | Where-Object {
    ($_.TaskName -ine $name -or $_.TaskPath -ne $taskPath) -and @(
        $_.Actions | Where-Object {
            ([string]$_.Arguments).IndexOf($supervisor.FullName, [StringComparison]::OrdinalIgnoreCase) -ge 0
        }
    ).Count -gt 0
})
$owned = $false
if ($existing.Count -eq 1) {
    $task = $existing[0]
    $actions = @($task.Actions)
    $triggers = @($task.Triggers)
    $owned = $task.Description -ceq $marker -and $task.Principal.UserId -in @($userName,$userSid) -and
        $task.Principal.RunLevel -eq 'Limited' -and $task.Principal.LogonType -eq 'Interactive' -and
        $triggers.Count -eq 1 -and $triggers[0].CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' -and
        $triggers[0].UserId -in @($userName,$userSid) -and $actions.Count -eq 1 -and
        $actions[0].Execute -ieq $engine -and $actions[0].Arguments -ceq $arguments -and
        $actions[0].WorkingDirectory -ieq $folder.FullName
}
if ($Mode -eq 'Status') {
    [pscustomobject]@{ Task = $name; Status = if ($owned) {'Installed'} elseif ($existing.Count) {'NameConflict'} elseif ($equivalent.Count) {'ExistingSupervisorTask'} else {'NotInstalled'} }
    return
}
if ($existing.Count -and !$owned) { throw 'Existing task differs from the managed hook; nothing changed.' }
if ($Mode -eq 'Remove') {
    if ($owned -and $PSCmdlet.ShouldProcess($name,'Remove Odin logon hook')) {
        Unregister-ScheduledTask -TaskName $name -TaskPath $taskPath -Confirm:$false
    }
    return
}
if ($equivalent.Count) { throw 'Another task already calls the supervisor; do not register a duplicate.' }
if (!$LauncherSha256 -or !$SupervisorSha256 -or
    (Get-FileHash -LiteralPath $launcher.FullName -Algorithm SHA256).Hash -ine $LauncherSha256 -or
    (Get-FileHash -LiteralPath $supervisor.FullName -Algorithm SHA256).Hash -ine $SupervisorSha256) {
    throw 'Both launcher files must match their reviewed SHA-256 values; nothing changed.'
}
if ($owned) { Write-Output 'Already installed; nothing changed.'; return }
$params = @{
        TaskName = $name
        TaskPath = $taskPath
        Description = $marker
        Action = New-ScheduledTaskAction -Execute $engine -Argument $arguments -WorkingDirectory $folder.FullName
        Trigger = New-ScheduledTaskTrigger -AtLogOn -User $userName -RandomDelay (New-TimeSpan -Seconds 15)
        Principal = New-ScheduledTaskPrincipal -UserId $userName -LogonType Interactive -RunLevel Limited
        Settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
        ErrorAction = 'Stop'
}
if ($PSCmdlet.ShouldProcess($name,'Register least-privilege Odin logon hook')) {
    Register-ScheduledTask @params | Out-Null
    Write-Output 'Registered for the next sign-in. Nothing started now.'
}
