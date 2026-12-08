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
  - **Beyond Compare Typography & Light/Dark Parity**: Uses crisp `Consolas` medium-bold (`500`) rendering with full syntax token contrast in both Light and Dark modes, `Ctrl/Cmd +` / `Ctrl/Cmd -` / `Ctrl/Cmd + 0` zoom scaling, and a compact single-row toolbar with **Open File / Drag & Drop**, **Format / Indentation**, **Copy**, and **Clear**, opening as its own closeable session tab.

### B. Instant Zero-Reload Tab Caching & Memory Optimization
- **Persistent In-Memory Workspaces**: **Folder Compare**, **Text Compare**, **Config & XML**, and **YAML & JSON Checker** remain cached in memory while their session tabs are open, so switching between tabs is instantaneous with zero file reloading or re-diffing. Closing a tab (`×`) immediately unmounts it and frees its Monaco models from RAM.
- **YAML / JSON / XML Checker History**: Opened/dropped files and editor contents persist in `localStorage` and appear in **Recent Comparisons** on the Home Dashboard.
- **Enterprise Air-Gapped Compliance**: In-app email reporting is disabled in this v10.5 enterprise build so zero mail/COM permissions are required.

### C. Core Stability & Update Experience (Carried Forward)
- **Startup & Same-Version Build Update Detection**: Automatically checks `http://10.10.84.22:8097/version.json` on launch (comparing both `version` and `buildId` timestamp so re-uploads of `v10.5` also trigger updates), supports **Don't show again for this build**, and keeps a green indicator dot in the **Help** menu when an update is pending.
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
