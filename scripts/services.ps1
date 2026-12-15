param(
    [ValidateSet('start','restart','stop','host')] [string]$Action,
    [string]$JobName,
    [string]$LogDir
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$front = Join-Path $root frontend
$back = Join-Path $root backend
if (-not ('GamjaJob' -as [type])) { Add-Type -Path "$PSScriptRoot\GamjaJob.cs" }

# The hidden host keeps the last job handle after startup. Its children
# inherit membership immediately, including Next workers and Python launchers.
if ($Action -eq 'host') {
    $handle = [GamjaJob]::Open($JobName)
    if ($handle -eq [IntPtr]::Zero) { throw 'Startup cancelled' }
    [GamjaJob]::Join($handle)
    try {
        $api = Start-Process "$back\.venv\Scripts\python.exe" -WorkingDirectory $back -PassThru -WindowStyle Hidden -ArgumentList '-m uvicorn app.main:app --host 127.0.0.1 --port 8000' -RedirectStandardOutput "$LogDir\api.log" -RedirectStandardError "$LogDir\api.err"
        $web = Start-Process node.exe -WorkingDirectory $front -PassThru -WindowStyle Hidden -ArgumentList 'node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port 3000' -RedirectStandardOutput "$LogDir\web.log" -RedirectStandardError "$LogDir\web.err"
        while (!$api.HasExited -and !$web.HasExited) { Start-Sleep -Milliseconds 500 }
    } finally { [GamjaJob]::Stop($handle) }
    return
}

function Get-ServiceListeners {
    Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 3000,8000 }
}

function Test-ServiceHttp([string]$Path, [string]$Pattern) {
    try {
        $response = Invoke-WebRequest "http://127.0.0.1:$Path" -UseBasicParsing -TimeoutSec 5 -MaximumRedirection 0
        return ($response.StatusCode -eq 200 -and $response.Content -match $Pattern)
    } catch { return $false }
}

function Invoke-Services {
    $state = Join-Path $common gamja-services.id
    $old = [IntPtr]::Zero
    if (Test-Path -LiteralPath $state) {
        $id = [IO.File]::ReadAllText($state)
        if ($id -cnotmatch '^[a-f0-9]{32}$') { throw "Invalid state file $state" }
        $old = [GamjaJob]::Open("Global\gamja-$id")
    }
    if ($old -ne [IntPtr]::Zero) {
        try {
            if ($Action -eq 'start') { throw 'Already running. Use restart.ps1 to switch worktrees.' }
            if ($Action -eq 'restart') {
                foreach ($listener in Get-ServiceListeners) {
                    if (![GamjaJob]::Contains($old, $listener.OwningProcess)) {
                        throw "Unmanaged listener on port $($listener.LocalPort)"
                    }
                }
            }
            [GamjaJob]::Stop($old)
        } finally { [void][GamjaJob]::CloseHandle($old) }
        Write-Host 'Stopped managed services.'
    } else { Write-Host 'No active managed services.' }
    if ($Action -eq 'stop') { return }

    for ($i = 0; $i -lt 15; $i++) {
        $busy = @(Get-ServiceListeners)
        if (!$busy.Count) { break }
        if ($old -eq [IntPtr]::Zero) { break }
        Start-Sleep -Milliseconds 200
    }
    if ($busy.Count) { throw "Port $($busy[0].LocalPort) busy (PID $($busy[0].OwningProcess)). No unmanaged process was stopped." }

    if (!(Test-Path -LiteralPath "$front\node_modules\next\dist\bin\next")) {
        if (Test-Path -LiteralPath "$front\node_modules") {
            throw 'Incomplete frontend dependencies. Review node_modules before running npm ci in frontend.'
        }
        Push-Location -LiteralPath $front
        try {
            npm.cmd ci
            if ($LASTEXITCODE) { throw 'npm ci failed' }
        } finally { Pop-Location }
    }
    Push-Location -LiteralPath $back
    try {
        $env:UV_PROJECT_ENVIRONMENT = "$back\.venv"
        uv sync --locked --inexact
        if ($LASTEXITCODE) { throw 'uv sync failed' }
    } finally { Pop-Location }

    $id = [guid]::NewGuid().ToString('N')
    $name = "Global\gamja-$id"
    $logs = Join-Path $common "gamja-logs\$id"
    [void][IO.Directory]::CreateDirectory($logs)
    Write-Host "Logs: $logs"
    $job = [GamjaJob]::Create($name)
    $ready = $false
    try {
        [IO.File]::WriteAllText($state, $id)
        $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" host $name `"$logs`""
        $server = Start-Process powershell.exe -WindowStyle Hidden -PassThru -ArgumentList $arguments -RedirectStandardError "$logs\host.err"
        $timer = [Diagnostics.Stopwatch]::StartNew()
        while ($timer.Elapsed.TotalSeconds -lt 120) {
            if ($server.HasExited) { throw "Service exited. Check $logs" }
            $listeners = @(Get-ServiceListeners)
            foreach ($listener in $listeners) {
                if (![GamjaJob]::Contains($job, $listener.OwningProcess)) {
                    throw "Unexpected listener on port $($listener.LocalPort)"
                }
            }
            if (3000 -in $listeners.LocalPort -and 8000 -in $listeners.LocalPort -and
                (Test-ServiceHttp '8000/openapi.json' 'Gamja Market API') -and
                (Test-ServiceHttp '3000/' '<html') -and !$server.HasExited) {
                $ready = $true
                Write-Host "Ready ($root) http://localhost:3000 and http://localhost:8000/docs"
                return
            }
            Start-Sleep -Milliseconds 500
        }
        throw "Readiness timeout. Check $logs"
    } finally {
        try { if (!$ready) { [GamjaJob]::Stop($job) } }
        finally { [void][GamjaJob]::CloseHandle($job) }
    }
}

$common = git -C $root rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE -or !$common) { throw 'Cannot resolve Git common directory' }
$lock = [IO.File]::Open((Join-Path $common gamja-services.lock), 'OpenOrCreate', 'ReadWrite', 'None')
$previousEnvironment = $env:UV_PROJECT_ENVIRONMENT
try { Invoke-Services }
finally {
    $env:UV_PROJECT_ENVIRONMENT = $previousEnvironment
    $lock.Dispose()
}
