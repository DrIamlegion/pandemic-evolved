<#
.SYNOPSIS
  Registers the Pandemic: Evolved honeypot as a Windows scheduled task.

.DESCRIPTION
  Creates the task "PandemicEvolvedHoneypot", which starts the bot when you sign in to Windows and
  keeps it alive: it runs the bot in a hidden window, restarts it if it stops, and appends everything
  to .honeypot.log in the project. No administrator rights are needed for a task of your own user.

  Add -Remove to delete the task again, -RunNow to start it right away, and -WhatIf to see what would
  happen without touching Task Scheduler.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-honeypot-task.ps1

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-honeypot-task.ps1 -RunNow

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-honeypot-task.ps1 -Remove
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$TaskName = "PandemicEvolvedHoneypot",
  [string]$ProjectRoot,
  [switch]$Remove,
  [switch]$RunNow
)

$ErrorActionPreference = "Stop"

if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }
if (-not $ProjectRoot) { $ProjectRoot = (Get-Location).Path }
$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path

if ($Remove) {
  $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $existing) {
    Write-Host "Task $TaskName is not registered - nothing to remove."
    return
  }
  if ($PSCmdlet.ShouldProcess($TaskName, "Unregister scheduled task")) {
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Removed task $TaskName."
  }
  return
}

$bot = Join-Path $ProjectRoot "scripts\discord-honeypot.mjs"
if (-not (Test-Path -LiteralPath $bot)) {
  throw "Cannot find $bot - run this from the repository, or pass -ProjectRoot <path>."
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  throw "node is not on PATH. Install Node.js 22 or newer, reopen the terminal and try again."
}
$node = $nodeCommand.Source

if (-not (Test-Path -LiteralPath (Join-Path $ProjectRoot ".env.local"))) {
  Write-Warning ".env.local is missing in $ProjectRoot - the bot reads DISCORD_BOT_TOKEN from there."
}

$logFile = Join-Path $ProjectRoot ".honeypot.log"

# The task starts a hidden PowerShell that owns the bot in a loop, so a crash is followed by a
# restart fifteen seconds later instead of a dead trap. Its output lands in the project log.
$inner = "while (`$true) { & '$node' '$bot' *>> '$logFile'; Start-Sleep -Seconds 15 }"
$arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$inner`""

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $arguments -WorkingDirectory $ProjectRoot
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -DontStopOnIdleEnd `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

if ($PSCmdlet.ShouldProcess($TaskName, "Register scheduled task")) {
  Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Pandemic: Evolved honeypot: soft-bans anyone who posts in the trap channel." `
    -Force | Out-Null
  Write-Host "Registered task $TaskName."
  Write-Host "  starts when you sign in, restarts if it stops, log: $logFile"
}

if ($RunNow -and $PSCmdlet.ShouldProcess($TaskName, "Start scheduled task")) {
  Start-ScheduledTask -TaskName $TaskName
  Write-Host "Started $TaskName. Follow it with: Get-Content '$logFile' -Tail 20 -Wait"
}
