# mDiff — Developer & Release Operations Guide

**Application**: mDiff (Mavenir Diff) Comparison Suite  
**Current Version**: `v9.0.0`  
**Internal Server**: `http://10.10.84.22:8097` (`bglocp-installer`)  
**GitHub Repository**: `https://github.com/imarg97/mdiff`  
**Target Install Directory (Windows)**: `C:\Program Files\mDiff\`  

---

## 1. Overview: How the Update & Delivery Pipeline Works

Instead of manually copying installers between machines or uploading files to external portals, mDiff uses a **centralized internal HTTP update feed** hosted on the Mavenir server (`http://10.10.84.22:8097`):

1. **Web Portal (`http://10.10.84.22:8097/`)**: Serves the browser-based mDiff application.
2. **Update Manifest (`http://10.10.84.22:8097/version.json`)**: A small JSON file stating the latest available version, release notes, and installer URL.
3. **Installer Downloads (`http://10.10.84.22:8097/downloads/mDiff-Setup-<version>.exe`)**: Serves the Windows Setup `.exe` directly over the Mavenir VPN.
4. **End-User Desktop App (`C:\Program Files\mDiff\mDiff.exe`)**: On startup (when on Mavenir VPN) or when clicking **Help -> Check for Updates...**, the app checks `version.json`. If a newer version is found, a green badge and pop-up appear with a **1-click `Download & Install`** button that downloads and runs the installer to upgrade `C:\Program Files\mDiff\` in-place.

---

## 2. One-Time Setup on the Internal Mavenir Server (`10.10.84.22`)

Perform this setup **once** on `bglocp-installer` (`10.10.84.22`) while connected to the Mavenir VPN.

### Step 1: Connect to the Server & Create Directory Structure
```bash
ssh root@10.10.84.22
mkdir -p /root/mDiff/downloads
cd /root/mDiff
```

### Step 2: Transfer & Extract the Initial Web Deployment Bundle
From your local workstation (in the `diffx` repository folder):
```bash
scp release/mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
scp release/mDiff-Setup-9.0.0.exe release/mDiff-windows-x64.zip root@10.10.84.22:/root/mDiff/downloads/
```

Back on the server (`ssh root@10.10.84.22`):
```bash
cd /root/mDiff
tar -xvf mDiff-internal-web-deployment.tar.gz
cd mdiff
chmod +x *.sh *.py

# Place downloadable Windows installers inside dist/downloads/ so the HTTP server serves them
mkdir -p dist/downloads
cp /root/mDiff/downloads/* dist/downloads/

# Start the mDiff web & update server on port 8097
./start-server.sh 8097
```

### Step 3: Verify the Server & Update Feed
Run these checks on the server (or from any laptop on Mavenir VPN):
```bash
# 1. Verify version.json is live
curl -s http://10.10.84.22:8097/version.json

# 2. Verify the installer download endpoint responds with HTTP 200
curl -I http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe
```

Expected `version.json` output:
```json
{
  "version": "9.0.0",
  "publishedAt": "2026-12-03",
  "downloadUrl": "http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe",
  "portableUrl": "http://10.10.84.22:8097/downloads/mDiff-windows-x64.zip",
  "releaseNotes": "mDiff v9.0.0 Enterprise Release..."
}
```

---

## 3. How to Prepare & Ship a Future Update (Example: `v9.1.0` or `v9.5.0`)

Follow these steps whenever you (or a backup developer) need to ship a bug fix or new feature.

### Step 1: Implement Changes & Bump Version (e.g. `9.1.0`)
Update the code and bump the version string (`9.0.0` -> `9.1.0`) in:
- `package.json` (`"version": "9.1.0"`)
- `src/renderer/components/Header.tsx` (`v9.1.0`)
- `src/renderer/views/Home/HomeView.tsx` (`MDIFF SUITE v9.1.0`)
- `src/renderer/views/Settings/SettingsView.tsx` (`v9.1.0`)
- `scripts/installer.nsi` (`mDiff-Setup-9.1.0.exe`, `9.1.0.0`, `9.1.0`)
- `scripts/package-desktop.py` (`mDiff-Setup-9.1.0.exe`)
- `scripts/publish-internal.sh` (`mDiff-Setup-9.1.0.exe`)
- `docs/RELEASE-NOTES-v9.1.md` (and `scripts/generate_all_pdfs.py`)

### Step 2: Run Automated Tests & TypeScript Verification
```bash
npm test
npm run lint
```
Ensure **100% of unit tests pass** and **0 TypeScript errors** are reported before packaging.

### Step 3: Build All Distribution Packages & PDFs
```bash
npm run package
python3 scripts/package-web.py
python3 scripts/package-desktop.py
python3 scripts/generate_all_pdfs.py
```
This produces the updated `release/` artifacts:
- `release/mDiff-Setup-9.1.0.exe` (Windows `C:\Program Files\mDiff\` installer)
- `release/mDiff-windows-x64.zip` (Portable Windows archive)
- `release/mDiff-internal-web-deployment.tar.gz` (Web bundle + fresh `version.json`)
- `release/mDiff-macOS-arm64.zip` (macOS app)

### Step 4: Commit & Push to GitHub (Triggers CI/CD)
```bash
git add -A
git commit -m "release(v9.1.0): <summary of changes>"
git tag -fa v9.1.0 -m "mDiff v9.1.0 Enterprise Release"
git push origin main --tags -f
git push mdiff main --tags -f
```
> Pushing a `v*` tag automatically triggers `.github/workflows/release.yml` to build and attach artifacts to GitHub Releases.

### Step 5: Publish to the Mavenir Internal Server (`10.10.84.22:8097`)

#### Option A: Automated 1-Command Publish (From Build Machine on Mavenir VPN)
```bash
./scripts/publish-internal.sh
```

#### Option B: Remote / Backup Teammate Publish (Pulling Directly from GitHub onto `10.10.84.22`)
If you are away or a teammate is deploying from another machine on Mavenir VPN without the build laptop:
```bash
ssh root@10.10.84.22
cd /root/mDiff

# Download the latest release assets from GitHub Releases (e.g. v9.1.0)
curl -L -o mDiff-internal-web-deployment.tar.gz https://github.com/imarg97/mdiff/releases/download/v9.1.0/mDiff-internal-web-deployment.tar.gz
curl -L -o downloads/mDiff-Setup-9.1.0.exe https://github.com/imarg97/mdiff/releases/download/v9.1.0/mDiff-Setup-9.1.0.exe

# Extract, place installer, and restart the web/update service
tar -xvf mDiff-internal-web-deployment.tar.gz
cd mdiff
chmod +x *.sh *.py
mkdir -p dist/downloads
cp /root/mDiff/downloads/mDiff-Setup-9.1.0.exe dist/downloads/
./stop-server.sh || true
./start-server.sh 8097
```

---

## 4. What Happens for End Users

1. Engineers install mDiff once into **`C:\Program Files\mDiff\`** using `mDiff-Setup-9.0.0.exe` (or via Microsoft Intune silent install `/S`).
2. Whenever you publish `v9.1.0` or `v9.5.0` to `10.10.84.22:8097`, every user connected to Mavenir VPN automatically sees:
   - A **green update badge** in **Help -> Check for Updates...**
   - An **Update Available** pop-up on launch
3. Clicking **`Download & Install v9.1.0`** downloads `mDiff-Setup-9.1.0.exe` from `10.10.84.22:8097` and launches the installer to upgrade `C:\Program Files\mDiff\` cleanly.

---

## 5. Handover Checklist for Backup Operators

- [ ] **Mavenir VPN Access**: Required to reach `10.10.84.22`.
- [ ] **SSH Access**: `root@10.10.84.22` (or authorized sudo user on `bglocp-installer`).
- [ ] **GitHub Access**: Read/push access to `https://github.com/imarg97/mdiff`.
- [ ] **Port 8097 Verification**: `curl -s http://10.10.84.22:8097/version.json` returns the new version.
