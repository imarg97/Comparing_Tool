# mDiff v9.0.0 Release & Delivery Dossier

**Release Version**: `v9.0.0`  
**Release Tag**: `v9.0.0`  
**Application Name**: **mDiff** (Mavenir Diff Comparison Suite)  
**Date**: December 3, 2026  
**Author**: im_arg  
**Target Environments**: Windows 10/11 Enterprise (`mDiff.exe`), macOS (`mDiff.app`), and Mavenir Lab Web Server (`http://10.10.84.22:8097`)  

---

## 1. What's New in v9.0.0

### A. Enterprise Software Update Center & Automated Release Pipeline (Direct Server Delivery)
- **In-App Check for Updates & Auto Pop-Up**:
  - Added **Check for Updates...** directly inside the **Help** menu and **Preferences -> About mDiff** section.
  - Displays a **green status indicator dot / badge** whenever a newer version is published on the internal update feed (`http://10.10.84.22:8097/version.json`) or configured feed URL.
  - Automatically checks on startup (non-blocking 2.5s timeout; silent when offline/air-gapped) and pops up the **Software Update Center** modal with release notes and a direct 1-click download link.
- **Automated CI/CD & 1-Command Internal Publish**:
  - Added `.github/workflows/release.yml` to automatically run `npm test`, `npm run lint`, compile Windows/Web/PDF artifacts, and publish GitHub Releases on any `v*` tag push.
  - Added `scripts/publish-internal.sh` and `version.json` manifest generation in `scripts/package-web.py` so updates deploy directly from build to `http://10.10.84.22:8097` without manual file-sharing transfers.

### B. Direct Text Paste & Inline Editing on Empty Panes
- **Paste Text Without Creating Files**: On empty Left or Right panes in both **Text Compare** and **Config & XML Compare**, users can now press **`Ctrl+V`** directly or click **`Paste / Type Text`** to paste snippets from Notepad++ or any application straight into the side-by-side comparison editor.
- **Auto-Structure on Paste**: Pasted XML, JSON, YAML, HTML, or SQL-embedded XML payloads are automatically formatted when **Auto-Structure / Pretty Print** is enabled.

### C. Line Inspection Horizontal Scrollbar
- **Full-Line Horizontal Scrolling**: Removed text truncation (`truncate`) inside the bottom **Line Inspection** bar and added a clean horizontal scrollbar (`overflow-x-auto`) on both Left and Right panes so long lines (e.g. ECR container image tags) can be scrolled and inspected with inline character diff highlighting intact.

### D. Indentation (Blue) vs Content Diff (Red) & Compact Margins
- **Accurate Visual Differentiation**: `normalizeLineChanges` now inspects line models to detect pure indentation/whitespace-only differences (`isWhitespaceOnly`).
  - **Blue (`#2563eb`)**: Indentation / whitespace-only differences on both the left vertical **Diff Overview Map** and editor line highlights.
  - **Red (`#dc2626`)**: Content modifications, insertions, and deletions.
- **Compact Gutter & Line Numbers**: Reduced excessive margin spacing (`lineDecorationsWidth: 8`, dynamic `lineNumbersMinChars`, `folding: false`, and `w-3.5` overview map) for cleaner side-by-side code visibility without overlapping icons.

### E. Large Config XML Performance, Escaped XML Unescaping & Gutter Alignment Fixes
- **Large-File Fast Mode (800 KB – 1 MB+ XMLs)**: Added automatic large-file fast mode in `Config & XML Compare` (`> 250 KB`) that defers synchronous AST tree flattening unless the Inspector drawer is opened, while keeping Monaco's `advanced` diff alignment (`maxComputationTime: 3000`) so inserted lines (like embedded `<?xml ...?>` headers) align cleanly with empty gap lines instead of breaking downstream comparisons.
- **Intelligent Escaped XML Unescaping (`&lt;...&gt;`)**: `formatUnstructuredXml` now automatically detects and unescapes HTML-encoded XML fragments (such as `&lt;TRN&gt;...&lt;/TRN&gt;` or `&lt;InitialFilterCriteria&gt;...`) before indentation, ensuring right-side snapshots align 1:1 with unescaped left-side files when **Auto-Structure / Pretty Print** is enabled.
- **Gutter Box Arrows & 10,000+ Line Visibility**: Increased `lineDecorationsWidth` to `20px`, compacted line number font sizing (`11px`), and upgraded `.diffx-gap-gutter-chunk` / `.diffx-gap-gutter-arrow` into a crisp square-bordered arrow badge (`right: 2px; width: 16px;`) so copy-paste arrows remain clearly visible even past 10,000+ lines.
- **Direct Paste / Typing & Alignment Gap Cursor Fixes**: Clicking an empty pane in Text Compare or Config & XML Compare now focuses for immediate `Ctrl+V` pasting or direct typing without forcing the OS file picker open; clicking anywhere inside an empty alignment gap accurately places the gap cursor at the clicked row and column for immediate typing or pasting.

---

## 2. Release Artifacts & Distribution Packages (`v9.0.0`)

| Package File | Format | Direct Clickable Local Link | Purpose & IT Guidance |
| :--- | :---: | :--- | :--- |
| **`mDiff-Setup-9.0.0.exe`** | **NSIS Setup** | [**`mDiff-Setup-9.0.0.exe`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-Setup-9.0.0.exe) | **Official Enterprise Installer.** Installs to `C:\Program Files\mDiff\`. Creates `Uninstall mDiff.exe` and registers in Windows Registry. Supports silent install (`/S`) and 1-click in-app updates. |
| **`mDiff-windows-x64.zip`** | **Portable Zip** | [**`mDiff-windows-x64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-windows-x64.zip) | **Portable Windows x64 Release (Zero Admin Rights Required).** Unrestricted 0777 archive. Extract anywhere and run `mDiff.exe`. |
| **`mDiff-internal-web-deployment.tar.gz`** | **Web Tarball** | [**`mDiff-internal-web-deployment.tar.gz`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-internal-web-deployment.tar.gz) | **Browser Access & Update Feed Server.** Includes `version.json` update feed. Deployed on `bglocp-installer` (`http://10.10.84.22:8097`). |
| **`mDiff-macOS-arm64.zip`** | **Standalone App** | [**`mDiff-macOS-arm64.zip`**](file:///Users/anuabhi/.gemini/antigravity/scratch/diffx/release/mDiff-macOS-arm64.zip) | Apple Silicon macOS application (`mDiff.app`). |

---

## 3. Verification & Compliance Checklist

- [x] In-app Update Center (`Check for Updates...`), green update badge, startup pop-up, and `version.json` manifest verified.
- [x] GitHub Actions CI/CD release pipeline (`.github/workflows/release.yml`) and 1-command internal publisher (`scripts/publish-internal.sh`) added.
- [x] Direct clipboard paste (`Ctrl+V`) and `Paste / Type Text` verified on empty Text & Config Compare panes.
- [x] Line Inspection horizontal scrolling verified for long lines without truncation.
- [x] Indentation-only (Blue) vs Content (Red) differentiation verified in `DiffOverviewMap` and editor highlights.
- [x] Compact gutter & line number margins verified without icon/text overlap.
- [x] 100% test suite pass rate and 0 TypeScript errors.
