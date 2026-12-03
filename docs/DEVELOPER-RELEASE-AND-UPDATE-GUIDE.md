# mDiff — Developer Release, Internal Server Setup & Auto-Update Guide

**Application**: mDiff (Mavenir Diff) Comparison Suite  
**Current Version**: `v9.0.0`  
**Internal Server**: `http://10.10.84.22:8097` (`bglocp-installer`)  
**Source Repository**: `https://github.com/imarg97/mdiff`  
**Audience**: Lead Developer, Backup Engineers, and IT Release Managers  

---

## 1. End-to-End Update Workflow (Personal MacBook -> GitHub -> Internal Server -> Company Laptops)

When developing on a personal MacBook and releasing to Mavenir laptops installed in `C:\Program Files\mDiff\`, **you do not need to manually copy zips through chat apps or SharePoint**.

```
[1. Personal MacBook]  -->  Fix bug / add feature, bump version (e.g. 9.1.0), push tag v9.1.0 to GitHub
         |
         v
[2. GitHub Actions CI] -->  Automatically builds mDiff-Setup-9.1.0.exe, mDiff-windows-x64.zip,
                             mDiff-internal-web-deployment.tar.gz, and PDFs under GitHub Releases
         |
         v
[3. Mavenir VPN / Work] --> Pull release from GitHub onto 10.10.84.22:8097 (1 command)
         |
         v
[4. Company Laptops]   -->  mDiff.exe (in C:\Program Files\mDiff\) checks http://10.10.84.22:8097/version.json,
                             shows green update badge + pop-up, and runs 1-click "Download & Install"
```

---

## 2. One-Time Setup on the Internal Server (`10.10.84.22:8097`)

Perform these steps **once** on `bglocp-installer` (`10.10.84.22`) so the server hosts both the Web Portal and the Desktop Auto-Update feed (`version.json` + `/downloads/`).

### Step 2.1: Connect and Create Directories
```bash
ssh root@10.10.84.22
mkdir -p /root/mDiff/downloads
cd /root/mDiff
```

### Step 2.2: Upload the Initial v9.0.0 Bundle and Installer
From a machine that has the `release/` files (or downloaded from GitHub Releases):
```bash
scp release/mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
scp release/mDiff-Setup-9.0.0.exe root@10.10.84.22:/root/mDiff/downloads/
scp release/mDiff-windows-x64.zip root@10.10.84.22:/root/mDiff/downloads/
```

### Step 2.3: Extract, Link Downloads, and Start the Server
On `10.10.84.22`:
```bash
cd /root/mDiff
tar -xf mDiff-internal-web-deployment.tar.gz
cd mdiff
chmod +x *.sh *.py

# Make installers downloadable at http://10.10.84.22:8097/downloads/
mkdir -p dist/downloads
cp -f /root/mDiff/downloads/* dist/downloads/

# Start mDiff web & update server on port 8097
./stop-server.sh || true
./start-server.sh 8097
```

### Step 2.4: Verify the Update Feed and Download Endpoint
Run from any laptop connected to Mavenir VPN:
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
  "portableUrl": "http://10.10.84.22:8097/downloads/mDiff-windows-x64.zip"
}
```

---

## 3. How to Prepare & Release a New Update (Example: `v9.1.0` or `v9.5.0`)

Follow these exact steps whenever you or a backup developer prepares a new release (for example, `9.1.0`):

### Step 3.1: Update Version Numbers (Example: `9.0.0` -> `9.1.0`)
Update the version string in these files:
1. `package.json` -> `"version": "9.1.0"`
2. `src/renderer/components/Header.tsx` -> `v9.1.0` (badge & Help menu footer)
3. `src/renderer/views/Settings/SettingsView.tsx` -> `v9.1.0`
4. `src/renderer/views/Home/HomeView.tsx` -> `MDIFF SUITE v9.1.0`
5. `src/renderer/utils/browser-api.ts` -> `currentVersion = '9.1.0'` and `getAppVersion`
6. `scripts/installer.nsi` -> `mDiff-Setup-9.1.0.exe`, `9.1.0.0`, `DisplayVersion "9.1.0"`
7. `scripts/package-desktop.py` -> `mDiff-Setup-9.1.0.exe`
8. `scripts/generate_all_pdfs.py` -> `v9.1.0` and `RELEASE-NOTES-v9.1.md`
9. `docs/RELEASE-NOTES-v9.1.md` -> Document the new features/fixes.

### Step 3.2: Verify Code, Tests, and Security
```bash
npm test
npm run lint
npm audit --omit=dev
```
All unit tests must pass (`100%`) with `0` TypeScript errors and `0` production vulnerabilities.

### Step 3.3: Build All Release Packages & PDFs
```bash
npm run package
python3 scripts/package-web.py
python3 scripts/package-desktop.py
python3 scripts/generate_all_pdfs.py
```
Verify the 4 streamlined outputs in `release/`:
- `release/mDiff-Setup-9.1.0.exe` (Official `C:\Program Files\mDiff\` Windows x64 installer)
- `release/mDiff-windows-x64.zip` (Portable Windows x64 archive)
- `release/mDiff-internal-web-deployment.tar.gz` (Web portal + `version.json`)
- `release/mDiff-macOS-arm64.zip` (macOS app)

### Step 3.4: Commit, Tag, and Push to GitHub
```bash
git add package.json src/ docs/ scripts/ deploy/ .github/
git commit -m "release(v9.1.0): describe changes here"
git tag -fa v9.1.0 -m "mDiff v9.1.0 Enterprise Release"
git push origin main --tags -f
git push mdiff main --tags -f
```
> **Note**: Pushing tag `v9.1.0` to GitHub automatically triggers `.github/workflows/release.yml`, which builds and attaches the release files to **GitHub Releases** (`https://github.com/imarg97/mdiff/releases/tag/v9.1.0`).

---

## 4. Publishing an Update to `10.10.84.22:8097` (From Work Laptop or When Remote)

### Option A: Automated 1-Command Publish (If Your Machine Has VPN + SSH to `10.10.84.22`)
```bash
./scripts/publish-internal.sh
```

### Option B: Transferring From Personal MacBook via GitHub Releases (No Direct VPN on MacBook)
If your personal MacBook does not have Mavenir VPN, **never use chat apps to transfer zips**:
1. Push the release tag (`v9.1.0`) from your MacBook to GitHub (`git push mdiff main --tags`).
2. On your **Mavenir work laptop** (connected to VPN) or directly on `10.10.84.22`, download the release artifacts from `https://github.com/imarg97/mdiff/releases/tag/v9.1.0`.
3. Run on `10.10.84.22`:
```bash
cd /root/mDiff
# Upload or curl mDiff-internal-web-deployment.tar.gz and mDiff-Setup-9.1.0.exe
tar -xf mDiff-internal-web-deployment.tar.gz
cd mdiff && chmod +x *.sh *.py
mkdir -p dist/downloads
cp -f /root/mDiff/downloads/mDiff-Setup-9.1.0.exe dist/downloads/
cp -f /root/mDiff/downloads/mDiff-windows-x64.zip dist/downloads/
./stop-server.sh || true
./start-server.sh 8097
```

---

## 5. How End Users Receive the Update (`C:\Program Files\mDiff\`)

1. Users install **`mDiff-Setup-9.0.0.exe`** once (installs to `C:\Program Files\mDiff\`).
2. When you publish `v9.1.0` to `10.10.84.22:8097`, any user on Mavenir VPN opening mDiff sees:
   - A **green indicator dot** on the **Help** menu and **Check for Updates...**
   - An automatic **Software Update Center** pop-up showing `New Update Available: v9.1.0`
3. User clicks **`Download & Install v9.1.0`** -> mDiff downloads `mDiff-Setup-9.1.0.exe` to `%TEMP%` and launches the installer to upgrade `C:\Program Files\mDiff\` in-place.

---

## 6. Backup Engineer Quick-Handoff Checklist

If the primary developer is unavailable, a backup engineer only needs:
1. **GitHub Access**: `https://github.com/imarg97/mdiff`
2. **Internal Server SSH**: `ssh root@10.10.84.22` (Service Port: `8097`, Directory: `/root/mDiff`)
3. **Update Feed Endpoint**: `http://10.10.84.22:8097/version.json`
4. **Handoff Commands** (to deploy any new release from `release/` to `10.10.84.22`):
   ```bash
   scp release/mDiff-internal-web-deployment.tar.gz root@10.10.84.22:/root/mDiff/
   scp release/mDiff-Setup-*.exe release/mDiff-windows-x64.zip root@10.10.84.22:/root/mDiff/downloads/
   ssh root@10.10.84.22 "cd /root/mDiff && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && mkdir -p dist/downloads && cp -f ../downloads/* dist/downloads/ && ./stop-server.sh || true && ./start-server.sh 8097"
   ```
