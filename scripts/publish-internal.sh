#!/usr/bin/env bash
# mDiff v9.0.0 — One-Command Internal Mavenir Server Release Publisher
# Eliminates manual file transfers and deploys directly to the internal server.
set -euo pipefail

SERVER_HOST="${MDIFF_SERVER_HOST:-root@10.10.84.22}"
SERVER_DIR="${MDIFF_SERVER_DIR:-/root/mDiff}"
PORT="${MDIFF_PORT:-8097}"

echo "=================================================="
echo " Publishing mDiff Release to ${SERVER_HOST}:${PORT}"
echo "=================================================="

scp release/mDiff-internal-web-deployment.tar.gz "${SERVER_HOST}:${SERVER_DIR}/"
scp release/mDiff-Setup-9.0.0.exe release/mDiff-windows-x64.zip "${SERVER_HOST}:${SERVER_DIR}/downloads/" 2>/dev/null || true

ssh "${SERVER_HOST}" "cd ${SERVER_DIR} && tar -xf mDiff-internal-web-deployment.tar.gz && cd mdiff && chmod +x *.sh *.py && mkdir -p dist/downloads && mv ../downloads/* dist/downloads/ 2>/dev/null || true && ./stop-server.sh || true && ./start-server.sh ${PORT}"

echo "=================================================="
echo " Published! Users will automatically receive the"
echo " v9.0.0 update notification from:"
echo "   http://10.10.84.22:${PORT}/version.json"
echo "=================================================="
