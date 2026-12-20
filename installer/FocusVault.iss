[Setup]
AppId={{8F4B92E1-3C7A-4D19-9A6E-5B2F1D0E4C7A}
AppName=FocusVault
AppVersion=1.1.0
AppVerName=FocusVault v1.1.0
AppPublisher=Screeper
LicenseFile=..\LICENSE
DefaultDirName={commoncf64}\System\FocusVaultCore
DisableDirPage=yes
DefaultGroupName=FocusVault
AllowNoIcons=yes
OutputDir=..\dist-installer
OutputBaseFilename=FocusVault-Setup-v1.1.0
SetupIconFile=..\src-tauri\icons\icon.ico
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern dark
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &Desktop shortcut"; GroupDescription: "Additional shortcuts:"

[Files]
Source: "..\AppBlocker.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\WebView2Loader.dll"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\EMERGENCY_RECOVERY.md"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\FocusVault"; Filename: "{app}\AppBlocker.exe"
Name: "{autodesktop}\FocusVault"; Filename: "{app}\AppBlocker.exe"; Tasks: desktopicon

[Run]
; Register hardened LocalSystem FocusVaultCore service, hidden ACL vault, and watchdog task
Filename: "{app}\AppBlocker.exe"; Parameters: "--install-self"; Flags: runhidden waituntilterminated; StatusMsg: "Configuring FocusVault Windows Service and study lock..."
; Launch FocusVault quietly into the Windows System Tray after install
Filename: "{app}\AppBlocker.exe"; Parameters: "--minimized"; Flags: nowait postinstall skipifsilent; Description: "Launch FocusVault in System Tray"

[UninstallRun]
Filename: "schtasks.exe"; Parameters: "/Delete /TN ""FocusVaultWatchdogGuard"" /F"; Flags: runhidden; RunOnceId: "RemoveWatchdog"
Filename: "sc.exe"; Parameters: "stop FocusVaultCore"; Flags: runhidden; RunOnceId: "StopSvc"
Filename: "sc.exe"; Parameters: "delete FocusVaultCore"; Flags: runhidden; RunOnceId: "DeleteSvc"
