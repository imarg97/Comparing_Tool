# mDiff — Developer Release & Internal Update Operations Guide

**Application**: mDiff (Mavenir Diff Comparison Suite)  
**Version**: `v9.0.0`  
**Internal Update Server**: `http://10.10.84.22:8097` (`bglocp-installer`)  
**Audience**: Lead Developers, Release Managers, & Backup Operations Engineers  

---

## 1. Architecture Overview (How Updates Reach All Company Laptops)

mDiff is designed for **air-gapped / corporate VPN environments** where Mavenir work laptops cannot access external personal GitHub repositories. Instead of manually distributing installers to every engineer, mDiff uses a **centralized internal update feed** hosted on the Mavenir lab server (`10.10.84.22:8097`):

1. Every desktop installation (`C:\Program Files\mDiff\mDiff.exe`) automatically checks `http://10.10.84.22:8097/version.json` on startup (with a non-blocking 2.5-second timeout) or when a user clicks **Help -> Check for Updates...**.
2. If `version.json` reports a newer version (e.g. `9.1.0` > `9.0.0`), mDiff displays a **green update badge** and pops up the **Software Update Center**.
3. Clicking **Download & Install** downloads the new `mDiff-Setup-<version>.exe` directly from `http://10.10.84.22:8097/downloads/` into `%TEMP%` and launches the installer to upgrade `C:\Program Files\mDiff\` in place.

---

## 2. One-Time Setup on the Internal Server (`10.10.84.22`)

Perform this setup **once** on the Mavenir internal server (`bglocp-installer` at `10.10.84.22`). Once completed, any authorized team member can publish future updates in under 2 minutes.

### Step 2.1 — Connect to the Server
Connect to **Mavenir VPN**, then SSH into the server from your Mavenir laptop:
```bash
ssh root@10.10.84.22
```

### Step 2.2 — Create the Directory Structure
```bash
mkdir -p /root/mDiff/downloads
cd /root/mDiff
```

### Step 2.3 — Deploy the Initial `v9.0.0` Bundle
Copy these **two files** from your local `release/` folder to `/root/mDiff/` on the server (using `scp` or WinSCP):
1. `mDiff-internal-web-deployment.tar.gz` (~1.5 MB — contains the web app + `version.json` + server scripts)
2. `mDiff-Setup-9.0.0.exe` (~75 MB — official Windows `C:\Program Files\mDiff\` installer)

Example `scp` commands from your Mavenir work laptop:
```bash
scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
scp mDiff-Setup-9.0.0.exe root@10.10.84.22:/root/mDiff/downloads/
```

### Step 2.4 — Extract, Link Downloads, and Start the Service
Run these commands on `10.10.84.22`:
```bash
cd /root/mDiff
tar -xf mDiff-internal-web-deployment.tar.gz
cd /root/mDiff/mdiff
chmod +x *.sh *.py

# Expose the Windows installer under dist/downloads/ so the web server serves it
mkdir -p dist/downloads
cp -f /root/mDiff/downloads/mDiff-Setup-9.0.0.exe dist/downloads/

# Start the server on port 8097
./stop-server.sh || true
./start-server.sh 8097
```

### Step 2.5 — Verify the Update Feed & Download Link
From any laptop on **Mavenir VPN**, open a browser or run `curl`:
```bash
curl http://10.10.84.22:8097/version.json
```
Expected JSON response:
```json
{
  "version": "9.0.0",
  "publishedAt": "2026-12-03",
  "downloadUrl": "http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe",
  "portableUrl": "http://10.10.84.22:8097/downloads/mDiff-windows-x64.zip",
  "releaseNotes": "mDiff v9.0.0 Enterprise Release: ..."
}
```
Also verify `http://10.10.84.22:8097/downloads/mDiff-Setup-9.0.0.exe` downloads cleanly. Your one-time setup is now complete!

---

## 3. Standard Developer Update Workflow (Example: Releasing `v9.1.0` or `v9.5.0`)

Whenever you want to release a new update (for example, **`v9.1.0`** or **`v9.5.0`**) from your development MacBook Air to your Mavenir work laptop and internal server:

### Phase A — Build & Package on Personal Development MacBook Air
1. **Apply Code Changes & Bump Version** (e.g. `9.1.0`):
   - Update `"version": "9.1.0"` in `package.json`, UI badges (`Header.tsx`, `SettingsView.tsx`, `HomeView.tsx`), `scripts/installer.nsi`, `scripts/package-desktop.py`, and `docs/RELEASE-NOTES-v9.1.md`.
2. **Verify Tests & TypeScript**:
   ```bash
   npm test && npm run lint
   ```
3. **Build All Release Artifacts**:
   ```bash
   npm run package && python3 scripts/package-web.py && python3 scripts/package-desktop.py && python3 scripts/generate_all_pdfs.py
   ```
   This automatically generates:
   - `release/mDiff-Setup-9.1.0.exe` (~75 MB)
   - `release/mDiff-internal-web-deployment.tar.gz` (~1.5 MB, with updated `version.json` pointing to `9.1.0`)
   - Updated PDFs in `docs/`

### Phase B — Transfer Only 2 Files to Mavenir Work Laptop
Because corporate laptops cannot reach personal GitHub (`github.com/imarg97`), copy **only these 2 files** (~76.5 MB total) from your MacBook Air to your Mavenir work laptop (via corporate OneDrive/SharePoint, USB drive, or local transfer):
1. `mDiff-internal-web-deployment.tar.gz`
2. `mDiff-Setup-9.1.0.exe`

*(Optional: If you also want the portable zip available on the server, include `mDiff-windows-x64.zip`.)*

### Phase C — Publish to Internal Server (`10.10.84.22:8097`) from Mavenir Work Laptop
1. Connect your Mavenir work laptop to **Mavenir VPN**.
2. Open PowerShell / Git Bash / Terminal in the folder containing the 2 files and run:
   ```bash
   scp mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
   scp mDiff-Setup-9.1.0.exe root@10.10.84.22:/root/mDiff/downloads/
   ```
3. SSH into `10.10.84.22` and activate the new version:
   ```bash
   ssh root@10.10.84.22
   cd /root/mDiff
   tar -xf mDiff-internal-web-deployment.tar.gz
   cd /root/mDiff/mdiff
   chmod +x *.sh *.py
   mkdir -p dist/downloads
   cp -f /root/mDiff/downloads/mDiff-Setup-9.1.0.exe dist/downloads/
   ./stop-server.sh || true
   ./start-server.sh 8097
   ```
   *(Or, if deploying from a Linux/Mac terminal with SSH keys configured, simply run `./scripts/publish-internal.sh`.)*

### Phase D — Automatic End-User Rollout
- **No manual emails or file sharing required**: The next time any Mavenir engineer opens **mDiff** while on VPN (or clicks **Help -> Check for Updates...**), mDiff detects `version: "9.1.0"` from `http://10.10.84.22:8097/version.json`, shows the green **Update Available** pop-up, and clicking **Download & Install v9.1.0** automatically downloads and installs the update into `C:\Program Files\mDiff\`.

---

## 4. Delegating Releases When You Are Away / Remote

If you are unavailable and another engineer needs to publish a hotfix or update:
1. Send them the 2 build files (`mDiff-internal-web-deployment.tar.gz` and `mDiff-Setup-<version>.exe`) or point them to a shared Mavenir folder.
2. Have them connect to **Mavenir VPN** and execute **Phase C** above (takes ~2 minutes).
3. Verify the live version with:
   ```bash
   curl http://10.10.84.22:8097/version.json
   ```

---

## 5. Emergency Rollback Procedure

If a newly published version needs to be rolled back immediately:
```bash
ssh root@10.10.84.22
cd /root/mDiff/mdiff/dist
# Edit version.json back to the previous stable version (e.g. "9.0.0")
# and ensure the previous mDiff-Setup-9.0.0.exe is in dist/downloads/
```
No server restart is even required for `version.json` changes — the Python HTTP server serves the updated JSON immediately.
