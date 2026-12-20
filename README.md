# FocusVault

**FocusVault** is a lightweight, tamper-resistant Windows 11 application and strict-whitelist website blocker built with **Rust**, **Tauri v2**, **React (TypeScript)**, **Vite**, and **Tailwind CSS** by **Screeper**. Designed for distraction-free exam study sessions, it runs **100% offline** as a local engine and stays quietly in the Windows System Tray.

---

## Key Features

- **100% Offline Local Engine (`AppBlocker.exe`)**: Enforces app blocks, schedules, and daily PC usage logs completely offline—no internet connection or cloud account required.
- **Strict Study Schedules**:
  - Pre-configured with **5:30 PM – 8:30 PM Daily** (`Mon–Sun`) and **2:30 PM – 4:30 PM Weekend Extra Batch** (`Sat–Sun`).
  - Supports custom per-day windows while enforcing a **3-hour daily minimum** and blocking any attempt to shorten or cancel an active session.
- **Strict Whitelist Website Blocker**:
  - During active study hours, drops all non-whitelisted HTTP/HTTPS/QUIC traffic across all browsers via a local forward proxy (`127.0.0.1:18492`), Windows Filtering Platform (WFP) rules, and browser DoH/proxy policies.
  - Pre-configured for **Vedantu** (`vedantu.com`, `www.vedantu.com`, `*.vedantu.com`, `*.vdnt.in`, and required static/media/auth CDNs).
- **App Blocker (`CreateToolhelp32Snapshot`)**: Polls running processes every 1.5s and immediately terminates blacklisted `.exe` apps/games during study sessions with a desktop alert.
- **System Tray & Anti-Tamper Design**:
  - Hidden from the Windows taskbar (`skipTaskbar: true`) and runs in the System Tray with **no quick-disable or delete buttons**.
  - Protected via `LocalSystem` Windows Service (`FocusVaultCore`), twin watchdog guard, hidden ACL-hardened HMAC-sealed config vaults, and a **15-minute cooldown** elevated CLI (`AppBlocker.exe ctl`) for removing locked rules outside study hours.
- **Daily PC Usage & Session Logs**: Automatically creates a fresh daily log (`FV-YYYY-MM-DD`) tracking PC active time, study session time, per-application activity, and blocked attempts.

---

## How to Install (End Users — Windows 11)

1. Download **`FocusVault-Setup-v1.0.0.exe`** from the **Releases** page.
2. Run **`FocusVault-Setup-v1.0.0.exe`** and accept the Administrator UAC prompt.
3. The installer deploys FocusVault to `C:\Program Files\Common Files\System\FocusVaultCore`, registers the `FocusVaultCore` Windows Service and `FocusVaultWatchdogGuard` scheduled task, and launches FocusVault into your **Windows System Tray** (bottom-right notification area).
4. Click the **FocusVault** tray icon anytime to open the dashboard and customize your **Schedule Manager**, **Allowed Websites**, **Blocked Apps**, **Usage**, and **System & Security** settings.

> **Emergency Uninstall / Rule Removal:** See [EMERGENCY_RECOVERY.md](./EMERGENCY_RECOVERY.md) for the elevated 15-minute cooldown unlock CLI and safe uninstall instructions outside study hours.

---

## Build From Source (Developers)

### Prerequisites
- **Rust** (`rustup` 1.85+)
- **Node.js LTS + npm** (`winget install OpenJS.NodeJS.LTS`)
- **C/C++ Linker** (choose one):
  - **`x86_64-pc-windows-msvc` (Recommended):** Visual Studio 2022 C++ Build Tools + Windows 11 SDK
  - **`x86_64-pc-windows-gnu`:** Full MinGW-w64 (`dlltool.exe` + `as.exe` + `gcc.exe`, e.g. `winget install BrechtSanders.WinLibs.POSIX.UCRT`)
- **Inno Setup 6** (optional, to rebuild the setup `.exe`): `winget install JRSoftware.InnoSetup`

### Build Commands

```powershell
# 1. Install frontend dependencies & bundle React/Vite UI
npm install
npm run build

# 2. Run Rust unit tests
cargo test --workspace

# 3. Build unified AppBlocker.exe (UI + Daemon Service + Watchdog + CLI)
cargo build --release -p focusvault-ui --bin AppBlocker

# 4. (Optional) Test daemon locally without installing the Windows Service
.\target\release\AppBlocker.exe --console --dev-local

# 5. (Optional) Install as hardened LocalSystem service via PowerShell
.\install.ps1
```

---

## Support the Developer

If FocusVault helps you stay distraction-free during study sessions, consider supporting its development:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/ScreeperX2)

---

## License

Licensed under the [MIT License](./LICENSE) — Copyright (c) 2026 **Screeper**.
