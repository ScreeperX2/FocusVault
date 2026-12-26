export type SafetyLevel = "blocked" | "critical" | "normal";

export interface SafetyAssessment {
  level: SafetyLevel;
  title: string;
  reason: string;
  confirmSteps: string[];
}

const HARD_BLOCKED_EXES = new Set([
  "system",
  "system.exe",
  "idle",
  "system idle process",
  "registry",
  "registry.exe",
  "memory compression",
  "smss.exe",
  "csrss.exe",
  "wininit.exe",
  "services.exe",
  "lsass.exe",
  "lsm.exe",
  "svchost.exe",
  "winlogon.exe",
  "logonui.exe",
  "userinit.exe",
  "dwm.exe",
  "explorer.exe",
  "fontdrvhost.exe",
  "consent.exe",
  "sihost.exe",
  "ctfmon.exe",
  "spoolsv.exe",
  "wudfhost.exe",
  "audiodg.exe",
  "dashost.exe",
  "dllhost.exe",
  "runtimebroker.exe",
  "searchindexer.exe",
  "searchhost.exe",
  "startmenuexperiencehost.exe",
  "shellexperiencehost.exe",
  "applicationframehost.exe",
  "textinputhost.exe",
  "lockapp.exe",
  "taskhostw.exe",
  "backgroundtaskhost.exe",
  "smartscreen.exe",
  "msmpeng.exe",
  "nissrv.exe",
  "securityhealthservice.exe",
  "securityhealthsystray.exe",
  "trustedinstaller.exe",
  "tiworker.exe",
  "werfault.exe",
  "wuauclt.exe",
  "musnotification.exe",
  "sppsvc.exe",
  "taskmgr.exe",
  "sc.exe",
  "netsh.exe",
  "icacls.exe",
  "bcdedit.exe",
  "diskpart.exe",
  "msedgewebview2.exe",
  "appblocker.exe",
  "focusvault-daemon.exe",
  "focusvault-ui.exe",
  "focusvault-ctl.exe",
  "antigravity.exe",
  "language_server.exe",
  "language_server_windows_x64.exe",
  "language_server_windows_arm64.exe",
]);

const PROTECTED_SYSTEM_PATHS = [
  "\\windows\\system32\\",
  "\\windows\\syswow64\\",
  "\\windows\\winsxs\\",
  "\\windows\\boot\\",
  "\\windows\\systemapps\\",
  "\\windows\\systemresources\\",
  "\\windows defender\\",
  "\\microsoft\\edgewebview\\",
];

const CRITICAL_SYSTEM_UTILITIES = new Set([
  "cmd.exe",
  "powershell.exe",
  "pwsh.exe",
  "wt.exe",
  "conhost.exe",
  "regedit.exe",
  "mmc.exe",
  "control.exe",
  "systemsettings.exe",
  "perfmon.exe",
  "resmon.exe",
  "msconfig.exe",
  "rundll32.exe",
  "msiexec.exe",
  "notepad.exe",
]);

const CRITICAL_BROWSERS_AND_DEV = new Set([
  "chrome.exe",
  "brave.exe",
  "msedge.exe",
  "firefox.exe",
  "opera.exe",
  "vivaldi.exe",
  "code.exe",
  "devenv.exe",
  "git.exe",
  "node.exe",
  "python.exe",
  "pythonw.exe",
]);

const HARD_BLOCKED_DOMAINS = [
  "localhost",
  "127.0.0.1",
  "::1",
  "windowsupdate.com",
  "update.microsoft.com",
];

const CRITICAL_DOMAINS = [
  "microsoft.com",
  "login.microsoftonline.com",
  "github.com",
  "google.com",
  "googleapis.com",
  "vedantu.com",
  "vdnt.in",
];

function normalizeExeName(raw: string): string {
  const base = raw.trim().split(/[\\/]/).pop() ?? raw.trim();
  const lower = base.toLowerCase();
  if (!lower) return "";
  return lower.endsWith(".exe") ? lower : `${lower}.exe`;
}

export function evaluateAppSafety(
  rawProcess: string,
  exePath: string | null
): SafetyAssessment {
  const fullPathLower = (exePath || rawProcess).replace(/\//g, "\\").toLowerCase();
  const name = normalizeExeName(rawProcess);

  if (PROTECTED_SYSTEM_PATHS.some((p) => fullPathLower.includes(p))) {
    return {
      level: "blocked",
      title: "Protected Windows File",
      reason: "Core Windows system executables cannot be blocked.",
      confirmSteps: [],
    };
  }

  if (HARD_BLOCKED_EXES.has(name)) {
    return {
      level: "blocked",
      title: "Critical System Process",
      reason: `'${name}' keeps Windows or FocusVault running and can never be blocked.`,
      confirmSteps: [],
    };
  }

  if (CRITICAL_SYSTEM_UTILITIES.has(name) || fullPathLower.includes("\\windows\\")) {
    return {
      level: "critical",
      title: `System Utility: ${name}`,
      reason: `Blocking '${name}' may lock out Windows tools or recovery commands.`,
      confirmSteps: [
        `Blocking '${name}' can break Windows settings or recovery tools.`,
        `Active locks cannot be cancelled mid-session. Only continue if you know how to unblock it.`,
        `Final check: really seal '${name}'?`,
      ],
    };
  }

  if (CRITICAL_BROWSERS_AND_DEV.has(name)) {
    return {
      level: "critical",
      title: `Essential App: ${name}`,
      reason: `Blocking '${name}' shuts down the entire browser or tool during study hours.`,
      confirmSteps: [
        `You are blocking '${name}' completely — not just distracting sites.`,
        `Confirm you still have another way to access your study material.`,
      ],
    };
  }

  return {
    level: "normal",
    title: `Block ${name}?`,
    reason: `Fixes ${name} with no UI unblock during active sessions.`,
    confirmSteps: [],
  };
}

export function evaluateDomainSafety(rawDomain: string): SafetyAssessment {
  const clean = rawDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split(":")[0]
    .replace(/^\*\./, "");

  if (
    HARD_BLOCKED_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`)) ||
    clean.startsWith("ocsp.") ||
    clean.startsWith("crl.")
  ) {
    return {
      level: "blocked",
      title: "Protected System Domain",
      reason: `'${clean}' is required for Windows/local networking and cannot be blocked.`,
      confirmSteps: [],
    };
  }

  if (CRITICAL_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`))) {
    return {
      level: "critical",
      title: `Critical Domain: ${clean}`,
      reason: `Blocking '${clean}' may break logins, updates, or study lectures.`,
      confirmSteps: [
        `'${clean}' powers essential logins, updates, or study portals.`,
        `Blocking it 24/7 cannot be undone before the countdown ends.`,
        `Final check: really lock '${clean}'?`,
      ],
    };
  }

  return {
    level: "normal",
    title: `Lock ${clean}?`,
    reason: `Seals ${clean} 24/7 until the selected deadline.`,
    confirmSteps: [],
  };
}
