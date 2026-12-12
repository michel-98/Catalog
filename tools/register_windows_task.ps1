$ErrorActionPreference = "Stop"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$StateDir = Join-Path $env:LOCALAPPDATA "CatalogRefresh"
$CredentialFile = Join-Path $StateDir "credentials.json"
$MonthlyTaskName = "Catalog - Refresh monthly"
$LogonTaskName = "Catalog - Refresh at logon"

if (-not (Test-Path $CredentialFile)) {
    throw "Create $CredentialFile with url, code, psw and tmdb_key before registering the task."
}

$action = New-ScheduledTaskAction `
    -Execute "powershell.exe" `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Repo\tools\scheduled_refresh.ps1`""
$command = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$Repo\tools\scheduled_refresh.ps1`""
$monthlyOutput = & schtasks.exe /Create /SC MONTHLY /D 1 /ST 06:00 /TN $MonthlyTaskName /TR $command /RL LIMITED /IT /F 2>&1
if ($LASTEXITCODE -ne 0) { throw "Unable to register monthly task: $monthlyOutput" }

$atLogon = New-ScheduledTaskTrigger -AtLogOn -User ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
$principal = New-ScheduledTaskPrincipal `
    -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) `
    -LogonType Interactive `
    -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Hours 2)

Register-ScheduledTask `
    -TaskName $LogonTaskName `
    -Action $action `
    -Trigger $atLogon `
    -Principal $principal `
    -Settings $settings `
    -Description "Controlla all'accesso se il catalogo necessita un aggiornamento e lo pubblica su GitHub Pages." `
    -Force | Out-Null

Write-Output "Task '$MonthlyTaskName' e '$LogonTaskName' registrati."
Write-Output "Controlla in Utilità di pianificazione che siano presenti e abilitati."
