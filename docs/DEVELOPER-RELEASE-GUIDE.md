# mDiff — Developer Installation, Update Pipeline & Release Operations Guide

**Application**: mDiff (Mavenir Diff Comparison Suite)  
**Current Version**: `v9.0.0`  
**Internal Server**: `bglocp-installer` (`10.10.84.22:8097`)  
**GitHub Repository**: `https://github.com/imarg97/mdiff`  
**Audience**: Primary Developer, Backup Engineers, & Release Administrators  

---

## 1. End-to-End Architecture (How Updates Reach Every Laptop)

mDiff uses a centralized internal distribution model over the **Mavenir Corporate VPN**:

1. **Internal Update & Web Host (`10.10.84.22:8097`)**:
   - Serves the web version of mDiff at `http://10.10.84.22:8097/`.
   - Serves the update manifest at `http://10.10.84.22:8097/version.json`.
   - Serves the Windows Program Files installer at `http://10.10.84.22:8097/downloads/mDiff-Setup-<VERSION>.exe`.
2. **Installed Desktop Clients (`C:\Program Files\mDiff\mDiff.exe`)**:
   - Every time an engineer opens mDiff (or clicks **Help -> Check for Updates...**), the app performs a fast 2.5-second check against `http://10.10.84.22:8097/version.json`.
   - If the server's `version` is newer than the locally installed version, a **green indicator** and **Software Update Center** pop-up appear.
   - Clicking **Download & Install** downloads the `.exe` directly into `%TEMP%` and launches the installer to upgrade `C:\Program Files\mDiff\` in-place.
   - If the laptop is off-VPN / air-gapped, the check silently times out with zero disruption.

---

## 2. One-Time Setup on the Internal Mavenir Server (`10.10.84.22`)

Any engineer with SSH access to `10.10.84.22` (while connected to **Mavenir VPN**) can perform this one-time setup in under 3 minutes:

### Step 1: Connect to the Internal Server
```bash
ssh root@10.10.84.22
```

### Step 2: Create the Standard Deployment Directory Structure
```bash
mkdir -p /root/mDiff/downloads
cd /root/mDiff
```

### Step 3: Deploy the Initial `v9.0.0` Web Bundle & Installer
From your **work laptop** (connected to Mavenir VPN), upload the two release files:
```bash
scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
scp mDiff-Setup-9.0.0.exe root@10.10.84.22:/root/mDiff/downloads/
```

Back on the **server (`10.10.84.22`)**, extract and launch the service on port `8097`:
```bash
cd /root/mDiff
tar -xvf mDiff-internal-web-deployment.tar.gz
cd mdiff
chmod +x *.sh *.py

# Link the downloads directory inside dist/ so port 8097 serves both version.json and the .exe
mkdir -p dist/downloads
cp -f ../downloads/*.exe dist/downloads/

# Restart the server on port 8097
./stop-server.sh || true
./start-server.sh 8097
```

### Step 4: Verify the Update Feed & Installer Download
Run these two checks from the server (or any browser/terminal on Mavenir VPN):
```bash
curl -s http://10.10.84.22:8097/version.json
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
Once verified, the one-time setup is complete.

---

## 3. Developer Workflow: Building & Publishing a Future Update (e.g. `v9.1.0` or `v9.5.0`)

### Scenario A: Developing on Personal MacBook Air -> Deploying via Mavenir Work Laptop

Because development happens on your **Personal MacBook Air** and Mavenir VPN/server access is on your **Mavenir Work Laptop**, you have **two streamlined options**:

#### Option 1 (Recommended — Automated via GitHub Releases, Zero Manual Mac-to-Laptop File Copying)
1. **On Personal MacBook Air (Build & Push)**:
   - Update version in `package.json`, `scripts/installer.nsi`, `scripts/package-desktop.py`, `Header.tsx`, `SettingsView.tsx`, `HomeView.tsx`, and `docs/`.
   - Run verification and build:
     ```bash
     npm test
     npm run lint
     npm run package
     python3 scripts/package-web.py
     python3 scripts/package-desktop.py
     python3 scripts/generate_all_pdfs.py
     ```
   - Commit and push with the new version tag (e.g. `v9.1.0`):
     ```bash
     git add -A
     git commit -m "release(v9.1.0): description of update"
     git tag -fa v9.1.0 -m "mDiff v9.1.0"
     git push origin main --tags -f
     git push mdiff main --tags -f
     ```
   - GitHub Actions (`.github/workflows/release.yml`) automatically builds and attaches `mDiff-Setup-9.1.0.exe` and `mDiff-internal-web-deployment.tar.gz` to the GitHub Release.
2. **On Mavenir Work Laptop (Connected to Mavenir VPN)**:
   - Download the two artifacts directly from `https://github.com/imarg97/mdiff/releases/tag/v9.1.0` (or pull via `curl`), then push to `10.10.84.22`:
     ```bash
     scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
     scp mDiff-Setup-9.1.0.exe root@10.10.84.22:/root/mDiff/downloads/
     ssh root@10.10.84.22 "cd /root/mDiff && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && mkdir -p dist/downloads && cp -f ../downloads/*.exe dist/downloads/ && ./stop-server.sh || true && ./start-server.sh 8097"
     ```

#### Option 2 (Direct Artifact Transfer if GitHub is Restricted on Work Laptop)
1. On **Personal MacBook Air**: Run `npm run package && python3 scripts/package-web.py && python3 scripts/package-desktop.py`.
2. Copy **only 2 files** from `release/` to your **Mavenir Work Laptop** (via approved internal drive / AirDrop / OneDrive):
   - `release/mDiff-internal-web-deployment.tar.gz` (~1.5 MB)
   - `release/mDiff-Setup-9.1.0.exe` (~75 MB)
3. Connect **Mavenir Work Laptop** to **Mavenir VPN** and run:
   ```bash
   scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
   scp mDiff-Setup-9.1.0.exe root@10.10.84.22:/root/mDiff/downloads/
   ssh root@10.10.84.22 "cd /root/mDiff && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && mkdir -p dist/downloads && cp -f ../downloads/*.exe dist/downloads/ && ./stop-server.sh || true && ./start-server.sh 8097"
   ```

---

## 4. Backup / Remote Delegation Runbook (For Colleagues When Primary Developer is Away)

If the primary developer is on leave and a colleague needs to publish an already-built release to `10.10.84.22:8097`:

1. Connect to **Mavenir VPN**.
2. Obtain `mDiff-internal-web-deployment.tar.gz` and `mDiff-Setup-<VERSION>.exe` from the release repository (`https://github.com/imarg97/mdiff/releases`).
3. Run the 3 commands below from any terminal (Git Bash / PowerShell / macOS Terminal):
   ```bash
   scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
   scp mDiff-Setup-<VERSION>.exe root@10.10.84.22:/root/mDiff/downloads/
   ssh root@10.10.84.22 "cd /root/mDiff && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && mkdir -p dist/downloads && cp -f ../downloads/*.exe dist/downloads/ && ./stop-server.sh || true && ./start-server.sh 8097"
   ```
4. Confirm live status:
   ```bash
   curl -s http://10.10.84.22:8097/version.json
   ```
5. Every mDiff desktop installation across the company will now detect the new version automatically on next launch or when clicking **Help -> Check for Updates...**.
