param(
    [switch]$Force,
    [int]$TmdbLimit = 1000
)

$ErrorActionPreference = "Stop"
$Repo = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$StateDir = Join-Path $env:LOCALAPPDATA "CatalogRefresh"
$CredentialFile = Join-Path $StateDir "credentials.json"
$StateFile = Join-Path $StateDir "last-success.json"
$LogFile = Join-Path $StateDir "refresh.log"
$Mutex = $null

New-Item -ItemType Directory -Force -Path $StateDir | Out-Null

function Write-Log([string]$Message) {
    $stamp = [DateTime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
    Add-Content -Path $LogFile -Value "[$stamp] $Message" -Encoding UTF8
}

function Invoke-Git([string[]]$Arguments) {
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = "Continue"
        $output = & git -C $Repo @Arguments 2>&1
        $exitCode = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
    foreach ($line in $output) {
        Write-Log "$line"
    }
    if ($exitCode -ne 0) {
        throw "git $($Arguments -join ' ') failed with exit code $exitCode"
    }
}

try {
    if (-not $Force -and (Test-Path $StateFile)) {
        $state = Get-Content -Raw -Path $StateFile | ConvertFrom-Json
        $lastSuccess = [DateTimeOffset]::Parse($state.last_success_utc).ToUniversalTime()
        if (([DateTimeOffset]::UtcNow - $lastSuccess).TotalDays -lt 30) {
            Write-Log "Skip: successful refresh was less than 30 days ago."
            exit 0
        }
    }

    $Mutex = [Threading.Mutex]::new($false, "Local\CatalogRefreshTask")
    if (-not $Mutex.WaitOne(0)) {
        Write-Log "Skip: another refresh is already running."
        exit 0
    }

    if (-not (Test-Path $CredentialFile)) {
        throw "Missing local credentials file: $CredentialFile"
    }

    $config = Get-Content -Raw -Path $CredentialFile | ConvertFrom-Json
    foreach ($key in @("url", "code", "psw", "tmdb_key")) {
        if (-not $config.$key) { throw "Local credentials file is missing required field: $key" }
    }

    $changes = & git -C $Repo status --porcelain
    if ($LASTEXITCODE -ne 0) { throw "Unable to inspect repository status." }
    if ($changes) {
        throw "Repository has local uncommitted changes; refusing to overwrite or mix them with the catalogue update."
    }

    Invoke-Git @("pull", "--ff-only", "origin", "main")
    Invoke-Git @("push", "origin", "main")

    $python = (Get-Command python -ErrorAction Stop).Source
    $env:CREDENTIALS_JSON = Get-Content -Raw -Path $CredentialFile
    $env:TMDB_ENRICH_LIMIT = [string]$TmdbLimit
    Push-Location $Repo
    try {
        & $python "tools/refresh_catalog.py" 2>&1 | ForEach-Object { Write-Log "$_" }
        if ($LASTEXITCODE -ne 0) {
            throw "Catalogue refresh failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        Pop-Location
        Remove-Item Env:CREDENTIALS_JSON -ErrorAction SilentlyContinue
        Remove-Item Env:TMDB_ENRICH_LIMIT -ErrorAction SilentlyContinue
    }

    Invoke-Git @("add", "docs/data/movies.json", "docs/data/series.json", "docs/data/meta.json")
    & git -C $Repo diff --cached --quiet
    $diffCode = $LASTEXITCODE
    if ($diffCode -eq 1) {
        $date = [DateTime]::UtcNow.ToString("yyyy-MM-dd")
        Invoke-Git @("commit", "-m", "Update catalogue $date")
        Invoke-Git @("push", "origin", "main")
    }
    elseif ($diffCode -ne 0) {
        throw "Unable to check staged catalogue changes."
    }
    else {
        Write-Log "No catalogue data changes to commit."
    }

    @{
        last_success_utc = [DateTime]::UtcNow.ToString("o")
    } | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
    Write-Log "Refresh completed successfully."
}
catch {
    Write-Log "ERROR: $($_.Exception.Message)"
    exit 1
}
finally {
    if ($Mutex) {
        try { $Mutex.ReleaseMutex() } catch {}
        $Mutex.Dispose()
    }
}
