# Changelog

## [1.5.1] - 2026-12-26

### Added & Improved
- **Session-Start Focus Noise Picker:** When a scheduled study session starts, FocusVault brings the dashboard to the foreground and displays a clean 4-noise selector (**White**, **Pink**, **Brown**, **Green**) with a **Skip** button.
- **Clearer Noise Descriptions:** Updated `Best for:` labels under each color noise to relatable study tasks (math, remembering notes, textbook reading, writing answers & diagrams).

## [1.5.0] - 2026-12-26

### Added & Improved
- **Mathematical 44.1 kHz Color Noise Studio (`Focus Audio`):** Replaced the old ambient set with four real-time, zero-dependency mathematical generators featuring equal-power seamless loops:
  - **White Noise** (equal energy per frequency)
  - **Pink Noise** (Paul Kellet `1/f` filter — softer, rain-like)
  - **Brown / Red Noise** (`1/f²` integration filter — deep rumble/waterfall)
  - **Green Noise** (bandpass-filtered around `500 Hz` — nature/background hum)
- **Ear-Safe Fade-In, Auto Session-End Fade-Out & Sleep Timer:** Gentle 2.5-minute fade-in on start, smooth fade-out 2.5 minutes before an active study session ends, plus optional sleep/auto-stop timer (`∞ Loop`, `15m`, `30m`, `60m`, `90m`, `120m`).
- **Hardcoded Sidebar Attribution:** Added `© 2026 Screeper` directly below `Engine` in the sidebar.

## [1.4.0] - 2026-12-26

### Added & Improved
- **Focus Audio (Offline Ambient Soundscapes):** Built-in procedural Web Audio studio featuring **Brown, Pink, White, Violet (Purple), Blue, and Soft Rain** noises with descriptions, master volume, and continuous playback when minimized to the system tray.
- **5-Tab Clean Navigation + Unified `Engine` Hub:** Streamlined the sidebar into `Dashboard`, `Schedule Manager`, `Blocked Apps`, `App Unblock Countdown`, `Focus Audio`, and `Engine` (consolidating System & Proxy, Active Block Table, Allowed Websites, and PC Usage Logs).
- **Custom Exam Milestones & Interactive Chart Tooltips:** Clickable exam countdown card on Dashboard (`XXd : HH:MM:SS`) with a built-in exam date editor, plus hover tooltips on the Study Session Activity chart.
- **Hardened Windows Safety & Anti-Tamper:** Hard-blocks critical Windows processes/folders in Rust and UI, adds 2–3 step confirmation warnings for risky system utilities/browsers/domains, **Parent PIN Lock**, **5-Min Dry-Run Preview**, **10-Second Undo Window** on newly blocked apps, **Printable Emergency Recovery Sheet**, **Focus Streak Heatmap**, and **Weekly Digest HTML Export**.
- **Isolated Toast Notifications & `Ctrl+K` Command Palette:** Moved desktop toast popups into a dedicated helper process (`--toast`) with a transparent rounded obsidian-amber card to eliminate UI freezes and white borders, plus a `Ctrl+K` quick-jump palette.

## [1.3.0] - 2026-12-26

### Added & Improved
- **Obsidian & Molten Amber UI Theme:** Redesigned every dashboard, schedule, whitelist, blocked-app, usage, setup wizard, and update modal around FocusVault's dark obsidian and amber-gold palette.
- **Doomsday Lock (Timed 24/7 Countdown Blackout):** Added a dedicated **Doomsday Lock** sidebar tab allowing users to seal any website domain or `.exe` application 24/7 until an exact chosen date and time, complete with live `DAYS : HRS : MIN : SEC` countdown cards.
- **Custom Desktop Alert Toasts (`fv-toast`):** Replaced standard Windows dialog popups with a frameless, transparent, obsidian-amber desktop toast card for 5-minute pre-start warnings, session start, session completion, and blocked app alerts.
- **Irreversible Lock Warning Modals:** Added clear **"Do At Your Own Risk"** confirmation dialogs before sealing schedules, blocking apps, locking whitelist domains, or starting Doomsday countdowns—explaining that active locks cannot be reverted mid-session, custom schedules can only be deleted after finishing, and all blocked apps/sites automatically return when the session ends.

## [1.2.1] - 2026-12-25

### Changed & Improved
- **New FocusVault Brand Logo:** Updated the Windows executable icon (`icon.ico` / `icon.png`) and glassmorphic React UI branding across the title bar, sidebar, and First-Time Setup Wizard with the new amber-orange padlock & slate vault emblem.
- **GitHub README & Live Walkthrough Media:** Updated `README.md` with captured application screenshots and an animated multi-screen walkthrough GIF.

## [1.2.0] - 2026-12-25

### Added
- **5-Minute Pre-Start Warning:** FocusVault now sends a native Windows desktop message 5 minutes before any scheduled study window begins (`SessionAlertTracker` + `notify_session_prestart`) so you can save your work and close non-study tabs before strict blocking activates.
- **Session-End Notification:** Sends a desktop completion message (`notify_session_ended`) as soon as an active study window ends and normal app/web access resumes, while recording both transitions in daily usage history.

## [1.1.2] - 2026-12-20

### Fixed
- **Fixed Schedule Reverting / Glitching & Countdown Timer Jumping Up and Down:** Enforced OS-level Win32 Named Mutex singletons (`Local\FocusVaultDaemonMutex_v1` and `Local\FocusVaultGuardianMutex_v1`) so multiple `--daemon-bg` / `--guardian` processes can never run simultaneously and serve conflicting schedules or timers on `\\.\pipe\FocusVaultIPC`.
- **Fixed Schedule Editor UI Polling Race:** Sequenced `App.tsx` refresh requests with a sequence counter so stale 1-second poll responses never overwrite newer state, and ensured `ScheduleView` awaits `onRefresh()` before clearing `dirty`.

## [1.1.1] - 2026-12-20

### Fixed
- **Fixed Tray Window Auto-Pop Loop (Every 3–4 Seconds):** Moved `RegisterUiPid` strictly inside Tauri `.setup()` (running only for the primary UI instance instead of duplicate `tauri-plugin-single-instance` launches that immediately exit), prevented overwriting an already-alive UI PID in `RegisterUiPid`, and updated daemon/guardian recovery spawns to launch with `--tray` so closing the window keeps FocusVault peacefully in the Windows System Tray without popping the main window back open.

## [1.1.0] - 2026-12-20

### Added & Improved
- **First-Time Setup Wizard (Unlocked Fresh Installs):** Brand-new installations now start unlocked with an empty schedule and whitelist, guiding new users to choose their daily study window, allowed websites, and tray auto-start preference before clicking **Save & Activate FocusVault** (while leaving existing user configurations untouched).
- **Silent System Tray Mode & Hidden Taskbar:** Runs cleanly in the Windows System Tray (`skipTaskbar: true`, `visible: false` with `--tray`/`--minimized`) with silent login auto-start (`tauri-plugin-autostart`) and single-instance protection (`tauri-plugin-single-instance`).
- **Streamlined Dashboard & System & Security Tab:** Decluttered the Dashboard (now focused on live countdown, daily window, activity chart, and block/whitelist monitor) and moved daemon telemetry, strict whitelist/firewall/DoH details, tamper protection bars, auto-start toggle, and update check into a dedicated **System & Security** sidebar tab.
- **Weekday & Weekend Study Schedules:** Added per-day (`Mon`–`Sun` + `Daily` / `Sat & Sun` quick presets) scheduling and safe removal of inactive secondary windows in **Schedule Manager**.
- **In-App Auto-Updater (`tauri-plugin-updater`):** Silent startup & tray/settings update checks against GitHub Releases (`latest.json`) with a glassmorphic update modal, release notes, download progress bar, signature verification, and automatic relaunch.
- **Buy Me a Coffee Support:** Added a subtle titlebar **Support** button, a **Support / Buy Me a Coffee** section in **System & Security**, and a support badge in `README.md` powered by `tauri-plugin-opener`.
- **100% Offline Local Engine & Proxy Stability:** IPv4-prioritized local forward proxy (`127.0.0.1:18492`), non-blocking socket fix, automatic Vedantu CDN/auth whitelist migration for existing configs, and 4–7s anti-End-Task UI recovery.
