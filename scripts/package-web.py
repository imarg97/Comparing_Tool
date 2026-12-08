import os
import json
import shutil
import tarfile
import zipfile
import stat
from datetime import datetime

REPO_DIR = '/Users/anuabhi/.gemini/antigravity/scratch/diffx'
DEPLOY_DIR = os.path.join(REPO_DIR, 'deploy')
RELEASE_DIR = os.path.join(REPO_DIR, 'release')
TAR_PATH = os.path.join(RELEASE_DIR, 'mDiff-internal-web-deployment.tar.gz')
ZIP_PATH = os.path.join(RELEASE_DIR, 'mDiff-internal-web-deployment.zip')

# Sync fresh compiled production assets from dist/ to deploy/dist/
ROOT_DIST = os.path.join(REPO_DIR, 'dist')
DEPLOY_DIST = os.path.join(DEPLOY_DIR, 'dist')
if os.path.isdir(ROOT_DIST):
    print("Syncing fresh compiled assets from dist/ to deploy/dist/...")
    if os.path.exists(DEPLOY_DIST):
        shutil.rmtree(DEPLOY_DIST)
    shutil.copytree(ROOT_DIST, DEPLOY_DIST)

# Write version.json manifest for in-app Check for Updates feed
with open(os.path.join(REPO_DIR, 'package.json'), 'r', encoding='utf-8') as pf:
    raw_ver = json.load(pf).get('version', '10.5.0')
    pkg_version = raw_ver[:-2] if raw_ver.endswith('.0') and raw_ver.count('.') == 2 else raw_ver

build_id = datetime.now().strftime('%Y%m%d%H%M%S')
build_info_path = os.path.join(REPO_DIR, 'src', 'shared', 'build-info.ts')
if os.path.exists(build_info_path):
    with open(build_info_path, 'r', encoding='utf-8') as bf:
        import re as _re
        m = _re.search(r"APP_BUILD_ID\s*=\s*'([^']+)'", bf.read())
        if m:
            build_id = m.group(1)

version_manifest = {
    'version': pkg_version,
    'buildId': build_id,
    'publishedAt': datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
    'downloadUrl': f'http://10.10.84.22:8097/downloads/mDiff-Setup-{pkg_version}.exe',
    'portableUrl': 'http://10.10.84.22:8097/downloads/mDiff-windows-x64.zip',
    'releaseNotes': (
        f'mDiff v{pkg_version} Enterprise Edition:\n'
        '- New Single-Screen YAML, JSON & XML Syntax Checker (dark-slate editor, indentation, line/col jump, pretty format)\n'
        '- Instant zero-reload tab caching across Folder, Text, Config & XML, and Syntax Checker (frees RAM on tab close)\n'
        '- Startup & same-version buildId update detection with Help menu green dot indicator\n'
        '- Beyond Compare gutter, overview map, and high-speed virtualized diffing preserved'
    ),
}
os.makedirs(DEPLOY_DIST, exist_ok=True)
with open(os.path.join(DEPLOY_DIST, 'version.json'), 'w', encoding='utf-8') as vf:
    json.dump(version_manifest, vf, indent=2)

# Clean out any .DS_Store or ._* files in deploy directory
for root, dirs, files in os.walk(DEPLOY_DIR):
    for f in files:
        if f.startswith('._') or f == '.DS_Store':
            try:
                os.remove(os.path.join(root, f))
            except Exception:
                pass

# Create clean tar.gz with root folder 'mdiff/'
# Use GNU_FORMAT to ensure maximum compatibility with Linux GNU tar
with tarfile.open(TAR_PATH, 'w:gz', format=tarfile.GNU_FORMAT) as tar:
    # Add root directory
    root_ti = tarfile.TarInfo(name='mdiff')
    root_ti.type = tarfile.DIRTYPE
    root_ti.mode = 0o755
    root_ti.uname = 'root'
    root_ti.gname = 'root'
    root_ti.uid = 0
    root_ti.gid = 0
    tar.addfile(root_ti)

    for root, dirs, files in os.walk(DEPLOY_DIR):
        dirs[:] = sorted([d for d in dirs if not d.startswith('._') and d != '.DS_Store'])
        files = sorted([f for f in files if not f.startswith('._') and f != '.DS_Store'])
        rel_dir = os.path.relpath(root, DEPLOY_DIR)

        for d in dirs:
            dir_rel = os.path.normpath(os.path.join('mdiff', '' if rel_dir == '.' else rel_dir, d))
            ti = tarfile.TarInfo(name=dir_rel)
            ti.type = tarfile.DIRTYPE
            ti.mode = 0o755
            ti.uname = 'root'
            ti.gname = 'root'
            ti.uid = 0
            ti.gid = 0
            tar.addfile(ti)

        for f in files:
            full_p = os.path.join(root, f)
            arc_name = os.path.normpath(os.path.join('mdiff', '' if rel_dir == '.' else rel_dir, f))
            ti = tarfile.TarInfo(name=arc_name)
            ti.size = os.path.getsize(full_p)
            ti.mtime = int(os.path.getmtime(full_p))
            ti.uname = 'root'
            ti.gname = 'root'
            ti.uid = 0
            ti.gid = 0
            if f.endswith('.sh') or f.endswith('.py'):
                ti.mode = 0o755
            else:
                ti.mode = 0o644
            with open(full_p, 'rb') as fp:
                tar.addfile(ti, fp)

# Remove legacy web zip if present (only .tar.gz is needed)
if os.path.exists(ZIP_PATH):
    os.remove(ZIP_PATH)

print("SUCCESS: Web deployment (.tar.gz) packaged with mdiff/ root folder and zero Apple metadata.")
