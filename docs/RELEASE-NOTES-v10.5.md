# mDiff v10.5 Release & Delivery Dossier

**Release Version**: `v10.5`  
**Release Tag**: `v10.5`  
**Build Date**: December 7, 2026  
**Author / Maintainer**: `im_arg` (Internal Engineering Release)  
**Target Environments**: Windows 10/11 Enterprise (`mDiff.exe`), macOS (`mDiff.app`), and Mavenir Lab Web Server (`http://10.10.84.22:8097`)  

---

## 1. Key Enhancements in v10.5

### A. Single-Screen YAML, JSON & XML Syntax Checker (`yamlchecker.com` Parity)
- **Streamlined Home Dashboard Tile**: Added **YAML & JSON Checker** directly on the Home Launcher Grid alongside **Folder Compare**, **Text Compare**, and **Config & XML** (removing redundant Folder Sync and Table & Data shortcut tiles so every tile maps 1-to-1 to a distinct engine).
- **Single-Screen Editor**: Designed specifically for quick copy-paste and file-drop validation without requiring a side-by-side comparison pair.
- **Mode Switcher**: Switch cleanly between **YAML Checker** (`-Y-`), **JSON Checker** (`{ }`), and **XML Checker** (`< >`).
- **Live Indentation & Syntax Diagnostics**:
  - Validates Helm `values.yaml`, multi-document Kubernetes manifests (`---`), JSON payloads, and XML files in real time.
  - Detects indentation mismatches, leading tabs in YAML, missing colons/brackets, unclosed quotes, and mismatched/unclosed XML tags with exact **Line & Column** coordinates.
  - **Click-to-Jump**: Clicking any error in the diagnostic drawer scrolls and focuses the editor directly on the offending line.
  - **Beyond Compare Typography & Light/Dark Parity**: Uses crisp `Consolas` medium-bold (`500`) rendering with full syntax token contrast in both Light and Dark modes, `Ctrl/Cmd +` / `Ctrl/Cmd -` / `Ctrl/Cmd + 0` and `Ctrl/Cmd + Mouse Wheel` zoom scaling, capture-phase drag-and-drop on initial launch, and a compact single-row toolbar with **Open File**, **Format / Indentation**, **Copy**, and **Clear**, opening as its own closeable session tab.

### B. Help → Report Issue / Feedback to Developer
- **Direct Email Reporting**: Added **Help → Report Issue / Feedback to Developer...** pre-addressed by default to **`anurag.nair@mavenir.com`** with an optional **Additional Recipients (CC)** field (e.g. `xxxxxx.xxxxxx@mavenir.com`), launching the system mail client via native `mailto:` (`shell.openExternal`) so users can send bug reports or improvement requests via email instead of cluttering Teams chat.
- **Instant Screenshot Paste (`Ctrl+V`)**: Users can press `Ctrl+V` (or attach an image file) inside the modal to preview a screenshot, then click **Send via Email** to open a pre-filled `mailto:` draft (with `v10.5` version, OS metadata, and clipboard-copied screenshot ready to paste).

### C. Core Stability & Update Experience (Carried Forward)
- **Startup & Same-Version `buildId` Update Notification**: Automatically checks `http://10.10.84.22:8097/version.json` on launch (detecting both newer versions and newer `buildId` builds of `v10.5`), supports **Don't show again**, and keeps a green indicator dot in the **Help** menu when an update is pending.
- **NSIS Upgrade & Progress**: Live download progress bar (`%` and MB/s), **Proceed with Installation** launch flow, and automatic termination of running `mDiff.exe` instances before upgrade.
- **Beyond Compare Parity**: Clean top-of-chunk gutter arrows, bracket bars, proportional overview map, indentation noise suppression, and virtualized large-file diffing.

---

## 2. Deliverable Artifacts (v10.5)

| Artifact | Type | Description |
| :--- | :--- | :--- |
| `mDiff-Setup-10.5.exe` | Windows Installer | Standard Windows setup (`C:\Program Files\mDiff`) with upgrade-safe process termination. |
| `mDiff-windows-x64.zip` | Windows Portable | Zero-install portable archive; extract and run `mDiff.exe`. |
| `mDiff-internal-web-deployment.tar.gz` | Web Tarball | Internal web portal + `version.json` update feed (`deploy/start-server.sh`, `deploy/stop-server.sh`). |
| `mDiff-macOS-arm64.zip` | macOS Apple Silicon | Native macOS `.app` bundle. |
