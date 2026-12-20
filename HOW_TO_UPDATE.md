# How to Ship a New FocusVault Release

## Post-Feature Release Rule (Mandatory for AI Assistants)
- **NEVER** automatically bump the version number, create a git tag, or push a release after finishing a feature or bug fix.
- After completing any feature or fix, **stop and ask** with two options:
  1. **Push code only** — Commit and push changes to `main` without bumping the version or triggering a new GitHub Release.
  2. **Bump & release** — Suggest the next version (`1.1.0` for a new feature, `1.0.1` for a small bug fix), bump `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, commit & push to `main`, and push the `vX.Y.Z` tag.

---

Every time you approve a release, follow these 3 steps (or ask your AI assistant to run them):

---

## 1. Bump the Version Number
Update the version (for example `1.0.0` → `1.1.0`) in all three files:
1. `package.json` → `"version": "1.1.0"`
2. `src-tauri/tauri.conf.json` → `"version": "1.1.0"`
3. `src-tauri/Cargo.toml` → `version = "1.1.0"`

*(Optional: update `AppVersion=1.1.0` in `installer/FocusVault.iss` if building a custom local Inno Setup EXE as well.)*

---

## 2. Commit and Push to `main`
```powershell
git add -A
git commit -m "Release v1.1.0"
git push origin main
```

---

## 3. Tag and Push to Trigger Automated Build & Release
```powershell
git tag v1.1.0
git push origin v1.1.0
```

GitHub Actions (`.github/workflows/release.yml`) will automatically:
1. Compile the Windows release installer and `AppBlocker.exe`.
2. Sign the update bundle using `TAURI_SIGNING_PRIVATE_KEY`.
3. Generate `latest.json` for the in-app updater.
4. Publish a new GitHub Release for `v1.1.0` so existing FocusVault users immediately get the **"Update Available"** popup.
