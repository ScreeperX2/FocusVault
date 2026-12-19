<#
.SYNOPSIS
    FocusVault / AppBlocker.exe Production Installer & Hardening Script (Windows 11)
.DESCRIPTION
    Compiles the unified AppBlocker.exe binary (Tauri v2 UI + Windows Service Daemon + Elevated CLI),
    deploys AppBlocker.exe to a protected system directory, hardens NTFS & Service ACLs,
    registers the LocalSystem Windows Service with instant crash recovery,
    creates the companion watchdog Scheduled Task, and starts the default
    5:30 PM - 8:30 PM Vedantu-only strict study lock.
#>

[CmdletBinding()]
param(
    [switch]$SkipBuild,
    [ValidateSet("auto", "gnu", "msvc")]
    [string]$Toolchain = "auto"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

# 1. Require Administrator Privileges
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Error "Please run install.ps1 from an Elevated Administrator PowerShell prompt."
    exit 1
}

$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$CoreDir = "C:\Program Files\Common Files\System\FocusVaultCore"
$PrimaryVault = "C:\ProgramData\Microsoft\Windows\SystemCaches\fv-core\{8F4B92E1-3C7A-4D19-9A6E-5B2F1D0E4C7A}"
$ShadowVault = "C:\Program Files\Common Files\System\fv-shadow\{E31A7C04-9B2D-4F81-8E55-1A9D3C7B6F20}"
$ServiceName = "FocusVaultCore"
$WatchdogTask = "FocusVaultWatchdogGuard"

if (Test-Path "$env:USERPROFILE\.cargo\bin") {
    $env:Path = "$env:USERPROFILE\.cargo\bin;" + $env:Path
}

function Resolve-TargetTriple {
    param([string]$Requested)
    if ($Requested -eq "gnu") { return "x86_64-pc-windows-gnu" }
    if ($Requested -eq "msvc") { return "x86_64-pc-windows-msvc" }

    $hasLink = $null -ne (Get-Command link.exe -ErrorAction SilentlyContinue)
    $vsWhere = "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe"
    $hasVs = (Test-Path $vsWhere) -and ([string]::IsNullOrWhiteSpace((& $vsWhere -latest -property installationPath)) -eq $false)
    if ($hasLink -or $hasVs) {
        return "x86_64-pc-windows-msvc"
    }
    return "x86_64-pc-windows-gnu"
}

$TargetTriple = Resolve-TargetTriple -Requested $Toolchain
Write-Host "[FocusVault] Using Rust target: $TargetTriple" -ForegroundColor Cyan

if (-not $SkipBuild) {
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        Write-Error "Rust/Cargo not found. Install rustup from https://rustup.rs first."
        exit 1
    }
    if ($TargetTriple -eq "x86_64-pc-windows-gnu") {
        $hasFullMingw = ($null -ne (Get-Command dlltool.exe -ErrorAction SilentlyContinue)) -and ($null -ne (Get-Command as.exe -ErrorAction SilentlyContinue))
        if (-not $hasFullMingw) {
            Write-Error "x86_64-pc-windows-gnu requires full MinGW-w64 (dlltool.exe + as.exe) on PATH, OR install Visual Studio 2022 C++ Build Tools and re-run with -Toolchain msvc."
            exit 1
        }
    }
    if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
        Write-Error "Node.js / npm not found. Install Node.js LTS (winget install OpenJS.NodeJS.LTS) to bundle the React UI."
        exit 1
    }

    Push-Location $RepoRoot
    try {
        Write-Host "[FocusVault] Installing frontend packages & building Vite bundle..." -ForegroundColor Cyan
        npm install
        if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }

        Write-Host "[FocusVault] Building unified AppBlocker.exe ($TargetTriple)..." -ForegroundColor Cyan
        if ($TargetTriple -eq "x86_64-pc-windows-gnu" -and $RepoRoot.Contains(" ")) {
            $Junction = "S:\fv-build-src"
            if (Test-Path $Junction) { cmd /c rmdir $Junction | Out-Null }
            cmd /c "mklink /J $Junction `"$RepoRoot`"" | Out-Null
            try {
                Push-Location $Junction
                $env:RUSTFLAGS = "-C link-self-contained=yes"
                cargo build --release -p focusvault-ui --bin AppBlocker
                if ($LASTEXITCODE -ne 0) { throw "cargo build failed" }
            } finally {
                Pop-Location
                cmd /c rmdir $Junction | Out-Null
            }
        } else {
            cargo build --release --target $TargetTriple -p focusvault-ui --bin AppBlocker
            if ($LASTEXITCODE -ne 0) { throw "cargo build failed" }
        }
    }
    finally {
        Pop-Location
    }
}

$AppExeSrc = Join-Path $RepoRoot "target\$TargetTriple\release\AppBlocker.exe"
if (-not (Test-Path $AppExeSrc)) {
    $HostReleaseExe = Join-Path $RepoRoot "target\release\AppBlocker.exe"
    $FallbackExe = Join-Path $RepoRoot "AppBlocker.exe"
    if (Test-Path $HostReleaseExe) {
        $AppExeSrc = $HostReleaseExe
    } elseif (Test-Path $FallbackExe) {
        $AppExeSrc = $FallbackExe
    } else {
        Write-Error "Missing compiled binary: $AppExeSrc"
        exit 1
    }
}

$svcExisting = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($null -ne $svcExisting -and $svcExisting.Status -eq "Running") {
    Write-Host "[FocusVault] Stopping existing $ServiceName service for upgrade..." -ForegroundColor Yellow
    sc.exe stop $ServiceName | Out-Null
    Start-Sleep -Seconds 2
}

foreach ($dir in @($CoreDir, $PrimaryVault, $ShadowVault)) {
    if (-not (Test-Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
    }
}

$CoreBin = Join-Path $CoreDir "AppBlocker.exe"
Copy-Item $AppExeSrc $CoreBin -Force

$WebViewDllSrc = Join-Path (Split-Path -Parent $AppExeSrc) "WebView2Loader.dll"
if (Test-Path $WebViewDllSrc) {
    Copy-Item $WebViewDllSrc (Join-Path $CoreDir "WebView2Loader.dll") -Force
}

Write-Host "[FocusVault] Applying restrictive SYSTEM/Admin NTFS ACLs..." -ForegroundColor Cyan
icacls $CoreDir /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)RX" "*S-1-5-11:(OI)(CI)RX" | Out-Null
icacls $PrimaryVault /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)RX" | Out-Null
icacls $ShadowVault /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)RX" | Out-Null
attrib +H +S $PrimaryVault | Out-Null
attrib +H +S $ShadowVault | Out-Null

$svcCheck = sc.exe query $ServiceName 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[FocusVault] Registering Windows Service '$ServiceName'..." -ForegroundColor Cyan
    sc.exe create $ServiceName binPath= "`"$CoreBin`" --service" start= auto DisplayName= "FocusVault Core Protection Service" obj= LocalSystem | Out-Null
} else {
    sc.exe config $ServiceName binPath= "`"$CoreBin`" --service" start= auto obj= LocalSystem | Out-Null
}

sc.exe description $ServiceName "Enforces strict daily board-exam study windows, application blocks, and whitelisted web filtering." | Out-Null
sc.exe failure $ServiceName reset= 0 actions= restart/500/restart/500/restart/500 | Out-Null
sc.exe sdset $ServiceName "D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)(A;;CCLCSWRPLOCRRC;;;BA)(A;;CCLCSWLOCRRC;;;IU)" | Out-Null

Write-Host "[FocusVault] Registering companion watchdog task '$WatchdogTask'..." -ForegroundColor Cyan
$TaskAction = "`"$CoreBin`" --watchdog-tick"
schtasks.exe /Create /TN $WatchdogTask /TR $TaskAction /SC MINUTE /MO 1 /RU SYSTEM /RL HIGHEST /F | Out-Null

Write-Host "[FocusVault] Starting $ServiceName..." -ForegroundColor Cyan
sc.exe start $ServiceName | Out-Null

$StartMenuDir = "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\FocusVault"
if (-not (Test-Path $StartMenuDir)) {
    New-Item -ItemType Directory -Path $StartMenuDir -Force | Out-Null
}
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut((Join-Path $StartMenuDir "FocusVault.lnk"))
$Shortcut.TargetPath = $CoreBin
$Shortcut.WorkingDirectory = $CoreDir
$Shortcut.Description = "FocusVault Study Lock Dashboard"
$Shortcut.Save()

Write-Host ""
Write-Host "FocusVault (AppBlocker.exe) installed and running!" -ForegroundColor Green
Write-Host "  Default Study Window : 5:30 PM - 8:30 PM (3-hour daily lock)"
Write-Host "  Default Whitelist    : vedantu.com, www.vedantu.com, *.vedantu.com, *.vdnt.in"
Write-Host "  Protected Binary     : $CoreBin"
Write-Host "  Elevated Unlock CLI  : `"$CoreBin`" ctl --help"
