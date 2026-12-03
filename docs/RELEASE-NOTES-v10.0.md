# mDiff v10.1 Release & Delivery Dossier

**Release Version**: `v10.1`  
**Release Tag**: `v10.1`  
**Application Name**: **mDiff** (Mavenir Diff Comparison Suite)  
**Date**: December 3, 2026  
**Author**: im_arg  
**Target Environments**: Windows 10/11 Enterprise (`mDiff.exe`), macOS (`mDiff.app`), and Mavenir Lab Web Server (`http://10.10.84.22:8097`)  

---

## 1. What's New in v10.0.0 (Beyond Compare Parity Edition)

### A. On-Demand Auto-Structure / Pretty Print (Off by Default)
- **Raw Fidelity First**: **Auto-Structure / Pretty Print** now defaults to **OFF (`false`)** so files open in their exact raw state without altering indentation, unescaping entities unexpectedly, or creating false diffs.
- **Toggle Anytime**: Enable **Auto-Structure / Pretty Print** only when comparing minified/single-line XML, JSON, YAML, HTML, or SQL-embedded XML payloads.

### B. Clean Beyond Compare-Style Gutter & Synchronized `Diffs` / `Same` Filtering
- **Separated Arrow & Bracket Gutter**: Removed cluttered line numbers (`lineNumbers: 'off'`) and separated the solid gold copy arrow (`left: 0`) from the `[` vertical bracket bar (`left: 15px`–`16px`) inside a `26px` gutter so the arrow and bracket never overlap.
- **Synchronized `Diffs` & `Same` Alignment**: `≠ Diffs` mode now uses synchronized unchanged-region collapsing with hidden-line banners, and `= Same` mode collapses diff gap view-zones cleanly so identical lines align 1:1 row-for-row.

### C. Wider Proportional Left Overview Map (`24px`)
- **Minute Visual Detail**: `DiffOverviewMap` (`w-6` / `24px`) renders proportional **left-half** bars for left-only lines, **right-half** bars for right-only lines, and **full-width** bars for modified blocks, with crisp `2px` ticks so every single-line difference is visible at a glance.

### D. Indentation Noise Suppression, Natural Sorting & Stacked Line Inspection
- **Zero Bogus Indentation Blocks**: Enabled `ignoreTrimWhitespace: true` by default so leading/trailing whitespace differences no longer turn hundreds of identical lines red or blue.
- **Natural Numeric Folder Sorting**: Upgraded `sortEntries` with `{ numeric: true, sensitivity: 'base' }` so numbered folders and files (e.g. `CRDLDB-2` before `CRDLDB-10`) sort in natural order while keeping directories grouped above files.
- **Stacked Vertical Line Inspection**: Upgraded `LineDetailInspector` so Left and Right lines stack vertically in a shared horizontal scroll pane, aligning every character 1:1 vertically with inline `⇨` / `⇦` copy buttons.
- **Capture-Phase Drag-and-Drop**: Added `onDragOverCapture` / `onDropCapture` handlers and safe directory-drop error handling across **Text Compare** and **Config & XML Compare** so dragging files works over both empty panes and active editors.
- **Real-Time Update Download Progress & Install Prompt**: `UpdateModal` and `app:download-and-install-update` now stream the installer with live MB / percentage progress bar, prompt with **Proceed with Installation**, and automatically close any running `mDiff.exe` before upgrading.
- **Smart Update Notification & "Don't Show Again"**: On startup, mDiff pops up when an update is available (`Please download it`). Clicking **Don't show again** silences future startup pop-ups for that version while keeping a **green dot** indicator on the **Help** tab.

---

## 2. Release Artifacts & Distribution Packages (`v10.0.0`)

| Package File | Format | Direct Clickable Local Link | Purpose & IT Guidance |
| :--- | :---: | :--- | :--- |
| **`mDiff-Setup-10.0.0.exe`** | **NSIS Setup** | [**`mDiff-Setup-10.0.0.exe`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-Setup-10.0.0.exe) | **Official Enterprise Installer.** Installs to `C:\Program Files\mDiff\`. Supports silent install (`/S`) and 1-click in-app updates. |
| **`mDiff-windows-x64.zip`** | **Portable Zip** | [**`mDiff-windows-x64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-windows-x64.zip) | **Portable Windows x64 Release (Zero Admin Rights Required).** Extract anywhere and run `mDiff.exe`. |
| **`mDiff-internal-web-deployment.tar.gz`** | **Web Tarball** | [**`mDiff-internal-web-deployment.tar.gz`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-internal-web-deployment.tar.gz) | **Browser Access & Update Feed Server.** Includes `version.json` update feed for `http://10.10.84.22:8097`. |
| **`mDiff-macOS-arm64.zip`** | **Standalone App** | [**`mDiff-macOS-arm64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-macOS-arm64.zip) | Apple Silicon macOS application (`mDiff.app`). |
