# mDiff v8.5.0 Release & Delivery Dossier

**Release Version**: `v8.5.0`  
**Release Tag**: `v8.5.0`  
**Application Name**: **mDiff** (Mavenir Diff Comparison Suite)  
**Date**: November 30, 2026  
**Author**: im_arg  
**Target Environments**: Windows 10/11 Enterprise (`mDiff.exe`), macOS (`mDiff.app`), and Mavenir Lab Web Server (`http://10.10.84.22:8097`)  

---

## 1. What's New in v8.5.0

### A. Folder Comparison Session Preservation on File Tab Close
- **Isolated Tab Closing**: Closing an individual file comparison tab (e.g. `values.yaml` opened from Folder Compare) now closes **only** that file tab and returns cleanly to the active **Folder Compare** session with all scanned directories, tree expansions, and comparison results intact.
- **No Unwanted Folder Reset**: Fixed the state-clearing bug in `handleCloseSessionTab` where switching back to `folder-main` cleared `folderLeftPath` and `folderRightPath`.

### B. Zero-Glitch Per-Line Gutter Copy (No Multi-Line Flash / Snap-Back)
- **Eliminated 5-Line Flash & Pull-Back Jerk**: When clicking a single line's gutter transfer arrow inside a multi-line diff block (e.g. clicking 1 of 5 lines), `executeVisualRangeCopy` now detects partial-chunk copies and leaves the remaining diff mappings intact instead of prematurely clearing the entire chunk in Monaco's diff model.
- **Instant, Clean Single-Line Transfer**: Only the clicked line is transferred and highlighted, while the remaining lines keep their diff markers and gutter arrows without any visual flicker or snap-back.
- **Event Isolation on Arrow Clicks**: Gutter arrow clicks prevent default editor selection/cursor jumps.

### C. Reliable `Ctrl+R`, `F5`, `Ctrl+F`, and Compare Refresh
- **Menu Accelerator & IPC Wiring**: Exposed `onMenuCommand` in `preload.cjs` so native Electron menu shortcuts (`Ctrl+R`, `Ctrl+N`, `Ctrl+Alt+S`, `F7`, `Shift+F7`, `Alt+Right`, `Alt+Left`, `Ctrl+/`) dispatch directly to the active comparison view.
- **Active Comparison Refresh**: Pressing `Ctrl+R` or `F5` (or clicking **Compare** / **Refresh Comparison**) refreshes the active Folder, Text, or Config & XML comparison without reloading the Electron window.
- **`Ctrl+F` Consistency**: Eliminated double-triggering in Monaco editors when already focused, and wired `Ctrl+F` in Folder Compare to focus the `"Search files..."` filter.

### D. Intelligent Multi-Language Auto-Structuring & Embedded SQL Support
- **Auto-Structure / Pretty Print**: Intelligently detects and formats **XML**, **JSON**, **YAML**, **HTML**, and **SQL files with embedded XML/JSON literals** (e.g. `Normalization_Changes_*.sql`) with a live language badge in the toolbar.
- **Streamlined Distribution**: Removed redundant `mDiff-v8.0_Tool.zip` duplicate archive; `mDiff-windows-x64.zip` serves as the canonical portable Windows x64 package alongside `mDiff-Setup-8.5.0.exe`.

### E. Resilient Windows File Saving & Permission Lock Recovery (`EPERM` / Post-Sleep Fix)
- **Read-Only & `EPERM` Save Protection**: Hardened `saveSafeFile`, `copySafeFile`, `deleteSafeFile`, and `renameSafeFile` in `safe-fs.ts` to automatically clear Windows Read-Only attributes (`0o444`), retry transient `EPERM` / `EACCES` / `EBUSY` locks (such as post-sleep Windows Defender or Search Indexer handle locks) with backoff, and fall back to direct in-place write if `CopyFileW` overwrite is blocked.
- **UI Save State & Error Sync**: Saving left or right files in Text Compare and Config & XML Compare now clears any previous save error banner, updates raw content refs (`rawLeftContentRef` / `rawRightContentRef`) so toggling Auto-Structure preserves saved edits, and wraps IPC save calls cleanly.

---

## 2. Release Artifacts & Distribution Packages (`v8.5.0`)

| Package File | Size | Format | Direct Clickable Local Link | Purpose & IT Guidance |
| :--- | :---: | :---: | :--- | :--- |
| **`mDiff-Setup-8.5.0.exe`** | **96 MB** | **NSIS Setup** | [**`mDiff-Setup-8.5.0.exe`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-Setup-8.5.0.exe) | **Official Enterprise Installer.** Installs to `C:\Program Files\mDiff\`. Creates `Uninstall mDiff.exe` and registers in Windows Registry. Supports silent install (`/S`) for **Microsoft Intune / Mavenir Company Portal**. |
| **`mDiff-Setup-x64.exe`** | **96 MB** | **NSIS Setup** | [**`mDiff-Setup-x64.exe`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-Setup-x64.exe) | Standard IT naming identical to `mDiff-Setup-8.5.0.exe`. |
| **`mDiff-Setup-arm64.exe`** | **91 MB** | **NSIS Setup** | [**`mDiff-Setup-arm64.exe`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-Setup-arm64.exe) | Windows ARM64 NSIS Installer. |
| **`mDiff-windows-x64.zip`** | **406 MB** | **Portable Zip** | [**`mDiff-windows-x64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-windows-x64.zip) | **Canonical Portable Windows x64 Release (Zero Admin Rights Required).** Unrestricted 0777 archive. Extract anywhere and run `mDiff.exe`. |
| **`mDiff-windows-arm64.zip`** | **419 MB** | **Portable Zip** | [**`mDiff-windows-arm64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-windows-arm64.zip) | Portable Windows ARM64 archive. |
| **`mDiff-internal-web-deployment.tar.gz`** | **1.5 MB** | **Web Tarball** | [**`mDiff-internal-web-deployment.tar.gz`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-internal-web-deployment.tar.gz) | **Browser Access over Mavenir VPN.** Deployed on `bglocp-installer` (`http://10.10.84.22:8097`). Zero installation on client laptops. |
| **`mDiff-internal-web-deployment.zip`** | **5.0 MB** | **Web Zip** | [**`mDiff-internal-web-deployment.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-internal-web-deployment.zip) | Windows/ZIP format of the internal web deployment bundle. |
| **`mDiff-macOS-arm64.zip`** | **514 MB** | **Standalone App** | [**`mDiff-macOS-arm64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-macOS-arm64.zip) | Apple Silicon macOS application (`mDiff.app`). |

---

## 3. Verification & Compliance Checklist

- [x] Closing `values.yaml` (or any file tab) preserves the active Folder Compare session intact.
- [x] Single-line gutter arrow click in multi-line chunks transfers only that line with zero multi-line flash/snap-back.
- [x] `Ctrl+R`, `F5`, `Ctrl+F`, and Compare button refresh verified across all comparison modes.
- [x] Intelligent multi-language formatting verified across XML, JSON, YAML, HTML, and SQL with embedded XML/JSON.
- [x] 100% test suite pass rate (115 passing tests across 13 test suites) and 0 TypeScript errors.
- [x] Zero telemetry, 100% offline air-gapped operation verified.
