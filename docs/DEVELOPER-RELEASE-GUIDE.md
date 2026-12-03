# mDiff — Developer Installation, Update Pipeline & Release Operations Guide

**Application**: mDiff (Mavenir Diff) Comparison Suite  
**Current Version**: `v9.0.0`  
**Internal Server Host**: `10.10.84.22` (`bglocp-installer`) • **Port**: `8097`  
**Update Feed URL**: `http://10.10.84.22:8097/version.json`  
**Target Install Path (Windows)**: `C:\Program Files\mDiff\`  

---

## 1. Overview: How the Automated Update Pipeline Works

mDiff uses a **two-part internal distribution model** designed for corporate air-gapped / VPN networks where company laptops cannot access personal GitHub repositories:

1. **Developer Build Station (macOS / Linux / Windows)**: Builds the updated application, runs automated tests, generates `version.json` inside `mDiff-internal-web-deployment.tar.gz`, and compiles `mDiff-Setup-<version>.exe`.
2. **Internal Mavenir Server (`10.10.84.22:8097`)**: Hosts both the Web App and the Update Feed (`version.json` + `/downloads/mDiff-Setup-<version>.exe`).
3. **End-User Workstations (`C:\Program Files\mDiff\`)**: Every installed copy of `mDiff.exe` automatically checks `http://10.10.84.22:8097/version.json` on launch (when connected to Mavenir VPN) or via **Help -> Check for Updates...**. When a newer version is detected, a green indicator and pop-up modal appear with a **1-click `Download & Install`** button that upgrades `C:\Program Files\mDiff\` directly.

---

## 2. One-Time Setup on the Internal Server (`10.10.84.22`)

Perform this setup **once** on `bglocp-installer` (`10.10.84.22`). Any team member with VPN + SSH access can run these commands:

### Step 1: Connect to Mavenir VPN and SSH into the Server
```bash
ssh root@10.10.84.22
```

### Step 2: Create the Persistent Directory Layout
Create `/root/mDiff` and `/root/mDiff/downloads`. Keeping `downloads/` outside the `mdiff/` web folder ensures that future web-bundle updates never overwrite or delete `.exe` / `.zip` installers:
```bash
mkdir -p /root/mDiff/downloads
cd /root/mDiff
```

### Step 3: Transfer Initial Release Files (from Your Work Laptop)
From your Mavenir work laptop terminal (PowerShell or Git Bash), copy the two release files to `/root/mDiff/`:
```bash
scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
scp mDiff-Setup-9.0.0.exe root@10.10.84.22:/root/mDiff/downloads/
```

### Step 4: Extract and Start the Service on Port `8097`
Back in your SSH session on `10.10.84.22`:
```bash
cd /root/mDiff
tar -xf mDiff-internal-web-deployment.tar.gz
cd mdiff
chmod +x *.sh *.py
./start-server.sh 8097
```

### Step 5: Verify Both the Web App and Update Feed
Run these two verification commands on the server (or from any laptop on Mavenir VPN):
```bash
curl -s http://10.10.84.22:8097/version.json
curl -I http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe
```
Expected result:
- `version.json` returns JSON containing `"version": "9.0.0"` and `"downloadUrl": "http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe"`.
- `mDiff-Setup-9.0.0.exe` returns `HTTP/1.0 200 OK` with `Content-Length` ~79 MB.

---

## 3. Preparing a New Release (Example: `v9.1.0` or `v9.5.0`)

Follow these steps whenever you want to ship a new version (e.g., `9.1.0` or `9.5.0`):

### Phase A: On the Development Machine (Build & Package)
1. **Update Version String**: Bump the version to `9.1.0` (or `9.5.0`) across:
   - `package.json` (`"version": "9.1.0"`)
   - `src/renderer/components/Header.tsx` (`v9.1.0`)
   - `src/renderer/views/Home/HomeView.tsx` (`v9.1.0`)
   - `src/renderer/views/Settings/SettingsView.tsx` (`v9.1.0`)
   - `scripts/installer.nsi` (`9.1.0.0`, `mDiff-Setup-9.1.0.exe`)
   - `scripts/package-desktop.py` (`mDiff-Setup-9.1.0.exe`)
   - `docs/RELEASE-NOTES-v9.1.md` (and `scripts/generate_all_pdfs.py`)
2. **Verify Code & Tests**:
   ```bash
   npm test && npm run lint
   ```
   All unit tests and `tsc --noEmit` must exit with `0` errors.
3. **Build All Packages & `version.json`**:
   ```bash
   npm run package
   python3 scripts/package-web.py
   python3 scripts/package-desktop.py
   python3 scripts/generate_all_pdfs.py
   ```
   This automatically generates the updated `version.json` inside `mDiff-internal-web-deployment.tar.gz` and compiles `release/mDiff-Setup-9.1.0.exe`.
4. **Commit & Tag in Git**:
   ```bash
   git add -A
   git commit -m "release(v9.1.0): description of changes"
   git tag -fa v9.1.0 -m "mDiff v9.1.0 Release"
   git push origin main --tags -f
   ```

### Phase B: Transfer to Work Laptop & Publish to `10.10.84.22`
Because corporate laptops cannot access personal GitHub repositories directly:
1. Copy **only these two files** from the build machine's `release/` folder to your Mavenir work laptop (via USB drive, local network transfer, or approved corporate storage):
   - `mDiff-internal-web-deployment.tar.gz` (~1.5 MB)
   - `mDiff-Setup-9.1.0.exe` (~75 MB)
2. Connect your Mavenir work laptop to **Mavenir VPN**.
3. Run the 2-step upload and restart:
   ```bash
   scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
   scp mDiff-Setup-9.1.0.exe root@10.10.84.22:/root/mDiff/downloads/
   ssh root@10.10.84.22 "cd /root/mDiff && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && ./stop-server.sh || true && ./start-server.sh 8097"
   ```
   *(If deploying directly from a machine that already has SSH access to `10.10.84.22`, simply run `./scripts/publish-internal.sh`.)*

---

## 4. Backup Operator Handover Checklist (When Primary Developer is Remote/Away)

If you are away or unavailable, any colleague with Mavenir VPN + SSH access to `10.10.84.22` can publish a release in **under 2 minutes**:

1. **Prerequisites**:
   - Mavenir VPN connected
   - SSH credentials for `root@10.10.84.22`
   - The two release files (`mDiff-internal-web-deployment.tar.gz` and `mDiff-Setup-<version>.exe`)
2. **Exact Commands to Run**:
   ```bash
   scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
   scp mDiff-Setup-<version>.exe root@10.10.84.22:/root/mDiff/downloads/
   ssh root@10.10.84.22 "cd /root/mDiff && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && ./stop-server.sh || true && ./start-server.sh 8097"
   ```
3. **Confirm Live**:
   - Open `http://10.10.84.22:8097/version.json` in Chrome/Edge and confirm `"version"` shows `<version>`.
   - Open `mDiff` on any Windows laptop -> **Help -> Check for Updates...** -> verify the green **"Update Available"** pop-up appears and **Download & Install** launches the new setup.

---

## 5. End-User Installation & Upgrade Experience (`C:\Program Files\mDiff\`)

- **First-Time Install**: Users run `mDiff-Setup-9.0.0.exe` once (or IT deploys silently via `mDiff-Setup-9.0.0.exe /S`). It installs into `C:\Program Files\mDiff\` and registers `mDiff` in Windows Add/Remove Programs.
- **Subsequent Updates (`v9.1.0`, `v9.5.0`, etc.)**:
  - Users do **not** need manual links or file-sharing messages.
  - When connected to Mavenir VPN, mDiff notifies them automatically on startup (and shows a green dot on **Help**).
  - Clicking **Download & Install** fetches the new setup from `10.10.84.22:8097/downloads/` and upgrades `C:\Program Files\mDiff\` in place.
