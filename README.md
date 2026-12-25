<div align="center">
  <img src="./docs/assets/logo.png" alt="FocusVault Logo" width="104" />
  <h1>FocusVault</h1>
  <p><strong>Lightweight, tamper-resistant Windows 11 App Blocker &amp; Strict-Whitelist Website Blocker</strong></p>
  <p>
    Built with <strong>Rust</strong>, <strong>Tauri v2</strong>, <strong>React</strong>, and <strong>Tailwind CSS</strong> — 100% offline local engine with silent System Tray protection.
  </p>

  <p>
    <a href="https://github.com/ScreeperX2/FocusVault/releases/latest"><img src="https://img.shields.io/github/v/release/ScreeperX2/FocusVault?style=for-the-badge&color=f59e0b&labelColor=0b1120" alt="Latest Release" /></a>
    <img src="https://img.shields.io/badge/Platform-Windows%2011-0078D4?style=for-the-badge&logo=windows11&logoColor=white&labelColor=0b1120" alt="Windows 11" />
    <img src="https://img.shields.io/badge/Engine-Rust%20%2B%20Tauri%20v2-22d3ee?style=for-the-badge&logo=rust&logoColor=white&labelColor=0b1120" alt="Rust + Tauri v2" />
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-a855f7?style=for-the-badge&labelColor=0b1120" alt="MIT License" /></a>
  </p>

  <p>
    <a href="#live-walkthrough">Live Demo</a> &bull;
    <a href="#key-features">Features</a> &bull;
    <a href="#architecture">Architecture</a> &bull;
    <a href="#installation">Install</a> &bull;
    <a href="#build-from-source">Build</a> &bull;
    <a href="#support-the-developer">Support</a>
  </p>
</div>

---

## Live Walkthrough

<div align="center">
  <img src="./docs/assets/focusvault-demo.gif" alt="FocusVault Walkthrough Demo" width="880" />
</div>

<br />

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/assets/dashboard.png" alt="FocusVault Dashboard" />
      <br />
      <sub><strong>Dashboard:</strong> Live countdown, daily study window, session chart &amp; active monitor</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/assets/security.png" alt="FocusVault System & Security" />
      <br />
      <sub><strong>System &amp; Security:</strong> Service telemetry, silent tray toggle, tamper protection &amp; updates</sub>
    </td>
  </tr>
</table>

---

## Key Features

- **100% Offline Unified Engine (`AppBlocker.exe`):** Runs completely locally with zero cloud servers, telemetry, or external accounts—under ~15–20 MB daemon RAM and near-zero idle CPU.
- **First-Time Setup Wizard (Unlocked Fresh Installs):** New users start unlocked, choose their daily study window, allowed websites, and silent tray startup preference before activating the lock.
- **5-Minute Pre-Start Warnings &amp; Session-End Alerts:** Sends a native desktop message **5 minutes before** a study lock starts so work isn't interrupted mid-task, plus a clean completion message when the session ends.
- **Strict Website Whitelist Mode:** Drops all non-whitelisted HTTP/HTTPS/QUIC traffic across Chrome, Brave, Edge, and Firefox during study hours using a local IPv4-first forward proxy (`127.0.0.1:18492`), Windows Filtering Platform (WFP) rules, and DoH policies.
- **Instant App Terminator (`CreateToolhelp32Snapshot`):** Scans running processes every `1.5s` during active sessions and terminates blacklisted `.exe` distractions with a desktop warning.
- **Tamper-Resistant Design:**
  - Hidden from the taskbar (`skipTaskbar: true`) and runs silently in the **Windows System Tray** (`--tray`).
  - Zero quick-disable, pause, or delete buttons once rules are sealed.
  - Protected by `LocalSystem` Windows Service (`FocusVaultCore`), twin watchdog recovery, ACL-hardened HMAC-SHA256 encrypted vaults, and a **15-minute cooldown** elevated CLI (`AppBlocker.exe ctl`).
- **Daily PC Usage &amp; Session Logs:** Automatically records a daily session log (`FV-YYYY-MM-DD`) tracking active screen time, completed study minutes, per-app usage, and blocked attempts.
- **Built-In Auto-Updater:** Checks GitHub Releases (`latest.json`) silently at startup or on demand with cryptographic signature verification.

---

## Architecture

| Component | Role | Privileges / Runtime |
| --- | --- | --- |
| **Daemon Core** (`daemon/`) | Enforces schedules, forward proxy filter, WFP guard, process terminator, usage tracking, and session alerts | `LocalSystem` Windows Service (`FocusVaultCore`) or mutex-guarded user daemon |
| **Desktop UI** (`src/` + `src-tauri/`) | Tauri v2 + React glassmorphic dashboard communicating over `\\.\pipe\FocusVaultIPC` | Standard user session (tray-first, hidden from taskbar) |
| **Elevated CLI** (`ctl/`) | Administrative rule unlock workflow enforcing mandatory 15-minute cooldown outside study windows | Elevated Administrator prompt (`AppBlocker.exe ctl ...`) |
| **Shared Logic** (`shared/`) | Schedule evaluator, alert state machine, HMAC-SHA256 vault sealing, domain/process normalization | Shared Rust crate |

---

## Installation (Windows 11)

1. Download the latest **`FocusVault`** installer from the [**Releases**](https://github.com/ScreeperX2/FocusVault/releases/latest) page.
2. Run the setup executable and accept the Administrator UAC prompt if hardening as a `LocalSystem` service.
3. FocusVault launches silently into your **Windows System Tray** (bottom-right notification area). Click the tray icon anytime to open the dashboard.
4. Existing users automatically receive new releases via the in-app **Check for Updates** modal.

> **Recovery &amp; Rule Removal:** See [EMERGENCY_RECOVERY.md](./EMERGENCY_RECOVERY.md) for the elevated 15-minute cooldown CLI and safe uninstall instructions outside study hours.

---

## Build From Source

### Prerequisites
- **Rust** (`rustup` 1.85+)
- **Node.js LTS + npm** (`winget install OpenJS.NodeJS.LTS`)
- **C/C++ Toolchain** (one of):
  - `x86_64-pc-windows-msvc` (Visual Studio 2022 C++ Build Tools + Windows 11 SDK)
  - `x86_64-pc-windows-gnu` (WinLibs MinGW-w64)
- **Inno Setup 6** *(optional, for packaging the standalone installer)*

### Commands

```powershell
# 1. Install dependencies & build frontend bundle
npm install
npm run build

# 2. Run Rust unit tests
cargo test --workspace

# 3. Build unified AppBlocker.exe (UI + Daemon + Watchdog + CLI)
cargo build --release -p focusvault-ui --bin AppBlocker

# 4. Run daemon interactively in local dev mode
.\target\release\AppBlocker.exe --console --dev-local
```

---

## Support the Developer

If FocusVault helps you stay focused and distraction-free, consider supporting its development:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/ScreeperX2)

---

## License

Released under the [MIT License](./LICENSE) — Copyright (c) 2026 **Screeper**.
