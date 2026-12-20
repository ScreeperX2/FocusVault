# Post-Feature Release Rule

- **NEVER** automatically bump the version number, create a git tag, or push a release after finishing a feature or bug fix.
- Every time a new feature or bug fix is finished, **stop and ask the user** with two clear options:
  1. **Push code only**: Commit and push changes to `main` without bumping the version or triggering a new GitHub Release.
  2. **Bump & release**: Suggest the next semantic version (`X.Y.Z` — e.g., `X.(Y+1).0` for a new feature or `X.Y.(Z+1)` for a small bug fix), and upon approval:
     - Update the version in `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` (and `installer/FocusVault.iss` if applicable).
     - Commit and push to `main`.
     - Create and push the matching `vX.Y.Z` tag so `.github/workflows/release.yml` builds, signs, and publishes the GitHub Release and `latest.json` automatically.
