# FocusVault Emergency Recovery & Legitimate Uninstall Guide

FocusVault is intentionally hardened against impulsive bypassing during board-exam study hours. Use this documented procedure **outside your active study window** (or from Windows Safe Mode) if you legitimately need to remove a locked rule, reset your schedule, or uninstall FocusVault.

---

## 1. Remove a Locked Website or Blocked App (Standard Admin Unlock)

Rules cannot be deleted from the UI. Outside your active study window:

1. Open **Windows Terminal / PowerShell as Administrator**.
2. Navigate to the protected core folder:
   ```powershell
   cd "C:\Program Files\Common Files\System\FocusVaultCore"
   ```
3. Run the 15-minute cooldown unlock command:
   ```powershell
   .\AppBlocker.exe ctl wait-and-unlock --type app --target discord.exe
   # Or for a whitelisted website:
   .\AppBlocker.exe ctl wait-and-unlock --type website --target example.com
   # Or to reset schedule back to 5:30 PM - 8:30 PM:
   .\AppBlocker.exe ctl wait-and-unlock --type schedule-reset
   ```
4. Wait the full 15 minutes; `AppBlocker.exe ctl` will authenticate against the protected vault key and commit the removal over `\\.\pipe\FocusVaultIPC`.

---

## 2. Legitimate Full Uninstall (Outside Study Window)

Run the following from an **Elevated Administrator PowerShell** prompt **outside** the active study window (when `FocusVaultCore` permits `STOP`):

```powershell
# 1. Disable and delete the companion watchdog scheduled task first
schtasks.exe /Delete /TN "FocusVaultWatchdogGuard" /F

# 2. Restore default service ACL for Administrators and stop/delete the service
sc.exe sdset FocusVaultCore "D:(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)"
sc.exe stop FocusVaultCore
Start-Sleep -Seconds 2
sc.exe delete FocusVaultCore

# 3. Clear temporary browser policies & WinINet proxy (if uninstalling after an unclean shutdown)
Set-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings" -Name ProxyEnable -Value 0 -ErrorAction SilentlyContinue
Remove-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings" -Name ProxyServer -ErrorAction SilentlyContinue
foreach ($p in @(
    "HKLM:\SOFTWARE\Policies\Google\Chrome",
    "HKLM:\SOFTWARE\Policies\Microsoft\Edge",
    "HKLM:\SOFTWARE\Policies\BraveSoftware\Brave",
    "HKLM:\SOFTWARE\Policies\Mozilla\Firefox\Proxy",
    "HKLM:\SOFTWARE\Policies\Mozilla\Firefox\DNSOverHTTPS"
)) {
    if (Test-Path $p) {
        Remove-ItemProperty -Path $p -Name ProxyMode,ProxyServer,ProxyBypassList,DnsOverHttpsMode,BuiltInDnsClientEnabled,Mode,HTTPProxy,SSLProxy,UseHTTPProxyForAllProtocols,Passthrough,Enabled,Locked -ErrorAction SilentlyContinue
    }
}
netsh advfirewall firewall delete rule name="FocusVault_Block_QUIC_UDP443" | Out-Null
netsh advfirewall firewall delete rule name="FocusVault_Block_DoT_TCP853" | Out-Null

# 4. Reclaim Administrator ownership and delete protected directories
$dirs = @(
    "C:\Program Files\Common Files\System\FocusVaultCore",
    "C:\ProgramData\Microsoft\Windows\SystemCaches\fv-core",
    "C:\Program Files\Common Files\System\fv-shadow"
)
foreach ($d in $dirs) {
    if (Test-Path $d) {
        takeown /F $d /R /A /D Y | Out-Null
        icacls $d /grant "*S-1-5-32-544:(OI)(CI)F" /T /C | Out-Null
        attrib -H -S $d /S /D | Out-Null
        Remove-Item $d -Recurse -Force
    }
}

# 5. Remove Start Menu shortcut
Remove-Item "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\FocusVault" -Recurse -Force -ErrorAction SilentlyContinue
```

---

## 3. Safe Mode Recovery (If Ever Locked Out)

If Windows is booted into **Safe Mode** (Hold `Shift` + Click **Restart** -> *Troubleshoot -> Advanced options -> Startup Settings -> F4 Safe Mode*):
1. Neither `FocusVaultCore` nor `FocusVaultWatchdogGuard` runs in Minimal Safe Mode.
2. Open an Administrator PowerShell prompt and run **Steps 1 through 5** in Section 2 above, then reboot normally.
