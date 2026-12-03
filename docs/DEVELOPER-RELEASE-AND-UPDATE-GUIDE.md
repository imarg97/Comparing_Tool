# mDiff — Developer Release, Internal Server Setup & Auto-Update Guide

**Application**: mDiff (Mavenir Diff Comparison Suite)  
**Current Version**: `v9.0.0`  
**Internal Update Server**: `http://10.10.84.22:8097` (`bglocp-installer`)  
**Target Windows Install Path**: `C:\Program Files\mDiff\`  
**Audience**: Developers, Release Engineers, & IT Support (for remote handoff & future updates such as `v9.1.0` or `v9.5.0`)

---

## 1. Architecture Overview: Zero-WhatsApp Update Pipeline

Previously, distributing an update required manually zipping files, sending via WhatsApp, downloading onto a corporate laptop, and uploading to SharePoint.  
Starting with **v9.0.0**, mDiff uses a **direct internal update feed** hosted on the Mavenir lab server (`10.10.84.22:8097`):

1. **Developer / CI** builds `mDiff-Setup-<version>.exe` and `mDiff-internal-web-deployment.tar.gz` (which automatically contains `version.json`).
2. **One-Command Publish** (`./scripts/publish-internal.sh`) pushes both files straight to `10.10.84.22:8097`.
3. **Installed Clients** (`C:\Program Files\mDiff\mDiff.exe`) check `http://10.10.84.22:8097/version.json` on launch (or via **Help -> Check for Updates...**) whenever connected to Mavenir VPN.
4. **1-Click Upgrade**: When a newer version is detected, a pop-up and green **Available** badge appear. Clicking **Download & Install** downloads `mDiff-Setup-<version>.exe` directly to `%TEMP%` and launches it to upgrade `C:\Program Files\mDiff\` in-place.

---

## 2. One-Time Setup on the Internal Server (`10.10.84.22:8097`)

Perform these steps **once** on `bglocp-installer` (`10.10.84.22`) while connected to Mavenir VPN:

### Step 2.1: Create the Server Directory & Downloads Folder
```bash
ssh root@10.10.84.22
mkdir -p /root/mDiff/downloads
```

### Step 2.2: Transfer & Extract the Initial v9.0.0 Bundle
From your local machine (or a machine on Mavenir VPN):
```bash
scp release/mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
scp release/mDiff-Setup-9.0.0.exe release/mDiff-windows-x64.zip root@10.10.84.22:/root/mDiff/downloads/
```

Then on the server (`10.10.84.22`):
```bash
cd /root/mDiff
tar -xf mDiff-internal-web-deployment.tar.gz
cd mdiff
chmod +x *.sh *.py
mkdir -p dist/downloads
cp -f ../downloads/* dist/downloads/
./stop-server.sh || true
./start-server.sh 8097
```

### Step 2.3: Verify Both Endpoints
Run these checks from any laptop on Mavenir VPN:
```bash
# 1. Verify the update manifest returns JSON with "version": "9.0.0"
curl -s http://10.10.84.22:8097/version.json

# 2. Verify the installer download endpoint returns HTTP 200
curl -I http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe
```

Expected directory layout on `10.10.84.22`:
```text
/root/mDiff/
└── mdiff/
    ├── serve.py
    ├── start-server.sh
    ├── stop-server.sh
    └── dist/
        ├── index.html
        ├── version.json                  <-- Served at http://10.10.84.22:8097/version.json
        ├── assets/...
        └── downloads/
            ├── mDiff-Setup-9.0.0.exe     <-- Served at /downloads/mDiff-Setup-9.0.0.exe
            └── mDiff-windows-x64.zip     <-- Served at /downloads/mDiff-windows-x64.zip
```

---

## 3. How to Prepare & Release a Future Update (Example: `v9.1.0` or `v9.5.0`)

If you (or a teammate covering for you) need to ship a new release such as **`9.1.0`** or **`9.5.0`**, follow this exact 6-step checklist:

### Step 3.1: Update Version Numbers Everywhere
Replace `9.0.0` with the new version (e.g. `9.5.0`) in:
1. `package.json` (`"version": "9.5.0"`)
2. `src/renderer/components/Header.tsx` (`v9.5.0`)
3. `src/renderer/views/Settings/SettingsView.tsx` (`v9.5.0`)
4. `src/renderer/views/Home/HomeView.tsx` (`MDIFF SUITE v9.5.0`)
5. `scripts/installer.nsi` (`mDiff-Setup-9.5.0.exe`, `9.5.0.0`, `DisplayVersion "9.5.0"`)
6. `scripts/package-desktop.py` (`mDiff-Setup-9.5.0.exe`)
7. `scripts/generate_all_pdfs.py` (`v9.5.0` header & release notes mapping)
8. `deploy/start-server.sh`, `deploy/stop-server.sh`, `deploy/Dockerfile`, `deploy/docker-compose.yml`, `deploy/README-DEPLOYMENT.md`
9. Create `docs/RELEASE-NOTES-v9.5.md` and update `scripts/publish-internal.sh` (`mDiff-Setup-9.5.0.exe`).

### Step 3.2: Run Automated Tests & Security Checks
```bash
npm test
npm run lint
npm audit --omit=dev
```
All unit tests must pass (`100%`) with `0` TypeScript errors and `0` high/critical production vulnerabilities.

### Step 3.3: Build & Package All Deliverables
```bash
rm -f release/mDiff-Setup-*.exe
npm run package
python3 scripts/package-web.py
python3 scripts/package-desktop.py
python3 scripts/generate_all_pdfs.py
```
This produces:
- `release/mDiff-Setup-9.5.0.exe` (Windows x64 `Program Files` installer)
- `release/mDiff-windows-x64.zip` (Portable Windows x64 archive)
- `release/mDiff-internal-web-deployment.tar.gz` (includes freshly generated `deploy/dist/version.json`)
- `release/mDiff-macOS-arm64.zip` (macOS Apple Silicon app)
- `docs/*.pdf` (all updated PDF manuals)

### Step 3.4: Commit, Tag, and Push to Git
```bash
git add -A
git commit -m "release(v9.5.0): <summary of changes>"
git tag -fa v9.5.0 -m "mDiff v9.5.0 Enterprise Release"
git push origin main --tags -f
```
> **Note**: Pushing any `v*` tag to GitHub also automatically triggers `.github/workflows/release.yml`, which runs tests, builds Windows/Web/PDF artifacts, and attaches them to the GitHub Release page.

### Step 3.5: Publish to the Internal Server (Zero WhatsApp)
From any terminal connected to Mavenir VPN:
```bash
./scripts/publish-internal.sh
```
This uploads `mDiff-internal-web-deployment.tar.gz` (with the new `version.json`) and `mDiff-Setup-9.5.0.exe`, extracts them into `/root/mDiff/mdiff/`, copies the `.exe` into `dist/downloads/`, and restarts the Python server on port `8097`.

### Step 3.6: Verify Live Rollout
1. Open an already-installed `mDiff v9.0.0` on a Windows laptop connected to Mavenir VPN.
2. Either wait ~2 seconds after launch or click **Help -> Check for Updates...**.
3. Confirm the **Software Update Center** pop-up shows **New Update Available: v9.5.0** with the green badge.
4. Click **Download & Install v9.5.0** — verify it downloads `mDiff-Setup-9.5.0.exe` and updates `C:\Program Files\mDiff\` cleanly.

---

## 4. End-User Initial Installation Guide (`C:\Program Files\mDiff\`)

For first-time users on Windows 10/11:
1. Download **`mDiff-Setup-9.0.0.exe`** (from `http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe` or SharePoint).
2. Double-click **`mDiff-Setup-9.0.0.exe`** (or run `mDiff-Setup-9.0.0.exe /S` for silent IT deployment via Microsoft Intune).
3. mDiff installs to **`C:\Program Files\mDiff\`**, creates Desktop & Start Menu shortcuts, and registers in Windows Add/Remove Programs.
4. From that point onward, all future updates (`v9.1.0`, `v9.5.0`, etc.) are delivered automatically inside the app via **Help -> Check for Updates...**.

---

## 5. Remote Handoff Troubleshooting

| Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| App says *"Internal Update Server Unreachable (Offline Mode)"* | Laptop is not on Mavenir VPN, or `8097` server stopped. | Connect to Mavenir VPN; on `10.10.84.22`, run `cd /root/mDiff/mdiff && ./start-server.sh 8097`. |
| Pop-up says *"You are up to date"* after a new build | `version.json` on `10.10.84.22` was not overwritten. | Re-run `./scripts/publish-internal.sh` and verify `curl http://10.10.84.22:8097/version.json`. |
| Clicking **Download & Install** fails with HTTP 404 | `.exe` was not copied into `dist/downloads/` on the server. | Run `cp /root/mDiff/downloads/*.exe /root/mDiff/mdiff/dist/downloads/` on `10.10.84.22`. |
| User has no VPN access to `10.10.84.22` | External/remote contractor without VPN. | Configure **Update Feed URL** in **Help -> Check for Updates...** to point to your GitHub Releases or SharePoint manifest URL. |
