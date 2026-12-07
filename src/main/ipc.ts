/**
 * IPC Handler Registration & Dispatcher (Main Process)
 */

import { app, dialog, ipcMain, shell, BrowserWindow } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import {
  CopyRequest,
  DeleteRequest,
  FolderComparisonOptions,
  FolderComparisonResult,
  RenameRequest,
  SaveRequest,
  ScanProgress,
  StructuredDiffRequest,
} from '../shared/types.js';
import { scanDirectory, ScanContext } from './fs-engine/scanner.js';
import { matchEntries } from '../shared/comparison-engine/matcher.js';
import { copySafeFile, deleteSafeFile, readSafeFile, renameSafeFile, saveSafeFile } from './fs-engine/safe-fs.js';
import { compareStructuredData } from '../shared/comparison-engine/structured.js';

let activeScanContext: ScanContext | null = null;

export function registerIpcHandlers(mainWindow: BrowserWindow): void {
  // Folder Selection
  ipcMain.handle('dialog:select-directory', async (_event, defaultPath?: string, side?: string) => {
    const title = side ? `Select ${side.toUpperCase()} Directory to Compare` : 'Select Directory to Compare';
    const result = await dialog.showOpenDialog(mainWindow, {
      title,
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  // File Selection
  ipcMain.handle('dialog:select-file', async (_event, defaultPath?: string, side?: string) => {
    const title = side ? `Select ${side.toUpperCase()} File to Compare` : 'Select File to Compare';
    const result = await dialog.showOpenDialog(mainWindow, {
      title,
      defaultPath: defaultPath || undefined,
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  // Confirmation Modal
  ipcMain.handle('dialog:confirm', async (_event, options) => {
    const response = await dialog.showMessageBox(mainWindow, {
      type: options.type || 'question',
      buttons: ['Confirm', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: options.title,
      message: options.message,
      detail: options.detail,
    });
    return response.response === 0;
  });

  // Folder Compare
  ipcMain.handle(
    'folder:compare',
    async (
      _event,
      leftPath: string,
      rightPath: string,
      options: FolderComparisonOptions
    ): Promise<FolderComparisonResult> => {
      const startTime = Date.now();

      // Reset any previous scan
      if (activeScanContext) {
        activeScanContext.isCancelled = true;
      }

      activeScanContext = {
        isCancelled: false,
        onProgress: (progress: ScanProgress) => {
          if (!mainWindow.isDestroyed()) {
            mainWindow.webContents.send('folder:scan-progress', progress);
          }
        },
      };

      const leftItems = await scanDirectory(leftPath, options, activeScanContext, 'scanning-left');
      const rightItems = await scanDirectory(rightPath, options, activeScanContext, 'scanning-right');

      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('folder:scan-progress', {
          currentPath: 'Reconciling comparison entries...',
          scannedCount: leftItems.size + rightItems.size,
          phase: 'comparing',
        });
      }

      const { flatList, tree, summary } = matchEntries(leftItems, rightItems, options);
      summary.scanDurationMs = Date.now() - startTime;

      if (!mainWindow.isDestroyed()) {
        mainWindow.webContents.send('folder:scan-progress', {
          currentPath: 'Complete',
          scannedCount: summary.total,
          phase: 'complete',
        });
      }

      activeScanContext = null;

      return {
        leftRoot: path.resolve(leftPath),
        rightRoot: path.resolve(rightPath),
        options,
        summary,
        tree,
        flatList,
        timestamp: Date.now(),
      };
    }
  );

  ipcMain.handle('folder:cancel', async () => {
    if (activeScanContext) {
      activeScanContext.isCancelled = true;
      activeScanContext = null;
    }
    return true;
  });

  // Safe File Read
  ipcMain.handle('file:read', async (_event, filePath: unknown, maxBytes?: unknown) => {
    if (typeof filePath !== 'string' || !filePath) {
      return {
        path: '',
        content: '',
        encoding: 'utf-8',
        size: 0,
        mtime: 0,
        isTruncated: false,
        hash: '',
        error: 'Invalid file path argument provided to IPC.',
      };
    }
    const safeMaxBytes =
      typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0
        ? Math.min(maxBytes, 100 * 1024 * 1024)
        : undefined;

    return await readSafeFile(filePath, safeMaxBytes);
  });

  // Safe File Save
  ipcMain.handle('file:save', async (_event, request: unknown) => {
    if (!request || typeof request !== 'object' || typeof (request as SaveRequest).filePath !== 'string') {
      return {
        success: false,
        filePath: '',
        bytesWritten: 0,
        error: 'Invalid SaveRequest payload provided to IPC.',
      };
    }
    return await saveSafeFile(request as SaveRequest);
  });

  // Safe File Copy
  ipcMain.handle('file:copy', async (_event, request: unknown) => {
    if (
      !request ||
      typeof request !== 'object' ||
      typeof (request as CopyRequest).sourcePath !== 'string' ||
      typeof (request as CopyRequest).destinationPath !== 'string'
    ) {
      return {
        success: false,
        sourcePath: '',
        destinationPath: '',
        error: 'Invalid CopyRequest payload provided to IPC.',
      };
    }
    return await copySafeFile(request as CopyRequest);
  });

  // Safe File / Directory Delete
  ipcMain.handle('file:delete', async (_event, request: unknown) => {
    if (
      !request ||
      typeof request !== 'object' ||
      typeof (request as DeleteRequest).filePath !== 'string'
    ) {
      return {
        success: false,
        filePath: '',
        error: 'Invalid DeleteRequest payload provided to IPC.',
      };
    }
    return await deleteSafeFile(request as DeleteRequest);
  });

  // Safe File / Directory Rename
  ipcMain.handle('file:rename', async (_event, request: unknown) => {
    if (
      !request ||
      typeof request !== 'object' ||
      typeof (request as RenameRequest).oldPath !== 'string' ||
      typeof (request as RenameRequest).newPath !== 'string'
    ) {
      return {
        success: false,
        oldPath: '',
        newPath: '',
        error: 'Invalid RenameRequest payload provided to IPC.',
      };
    }
    return await renameSafeFile(request as RenameRequest);
  });

  // Structured Compare
  ipcMain.handle('structured:compare', async (_event, request: unknown) => {
    if (!request || typeof request !== 'object') {
      return {
        identical: false,
        items: [],
        cleanLeft: '',
        cleanRight: '',
        parseError: 'Invalid StructuredDiffRequest payload.',
      };
    }
    return compareStructuredData(request as StructuredDiffRequest);
  });

  // Shell explorer
  ipcMain.handle('system:open-explorer', async (_event, targetPath: unknown) => {
    if (typeof targetPath !== 'string' || !targetPath || targetPath.includes('\0')) {
      return false;
    }
    const resolved = path.resolve(targetPath);
    if (!fs.existsSync(resolved)) {
      return false;
    }
    shell.showItemInFolder(resolved);
    return true;
  });

  // Safe external URL open (http/https/mailto)
  ipcMain.handle('system:open-external', async (_event, url: unknown) => {
    if (
      typeof url !== 'string' ||
      (!url.startsWith('https://') && !url.startsWith('http://') && !url.startsWith('mailto:'))
    ) {
      return false;
    }
    await shell.openExternal(url);
    return true;
  });

  // Check for Updates (Internal Mavenir server feed or configured manifest URL)
  ipcMain.handle('app:check-updates', async (_event, feedUrl?: unknown) => {
    const currentVersion = app.getVersion() || '10.5';
    let currentBuildId = '';
    try {
      const pkgRaw = fs.readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf-8');
      currentBuildId = String((JSON.parse(pkgRaw) as { buildId?: string }).buildId || '');
    } catch {
      currentBuildId = '';
    }
    const targetUrl =
      typeof feedUrl === 'string' && (feedUrl.startsWith('http://') || feedUrl.startsWith('https://'))
        ? feedUrl
        : 'http://10.10.84.22:8097/version.json';

    const compareSemver = (a: string, b: string): number => {
      const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
      const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < 3; i++) {
        if ((pa[i] || 0) > (pb[i] || 0)) return 1;
        if ((pa[i] || 0) < (pb[i] || 0)) return -1;
      }
      return 0;
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const resp = await fetch(targetUrl, { signal: controller.signal, cache: 'no-store' });
      clearTimeout(timeoutId);
      if (!resp.ok) {
        return {
          updateAvailable: false,
          currentVersion,
          latestVersion: currentVersion,
          source: 'offline',
          error: `HTTP ${resp.status}`,
        };
      }
      const data = (await resp.json()) as {
        version?: string;
        buildId?: string;
        tag_name?: string;
        releaseNotes?: string;
        body?: string;
        downloadUrl?: string;
        html_url?: string;
        publishedAt?: string;
      };
      const latest = (data.version || data.tag_name || currentVersion).replace(/^v/i, '');
      const remoteBuildId = String(data.buildId || '');
      const semverCmp = compareSemver(latest, currentVersion);
      const sameVersionNewBuild =
        semverCmp === 0 && Boolean(remoteBuildId) && remoteBuildId !== currentBuildId && remoteBuildId > currentBuildId;
      const updateAvailable = semverCmp > 0 || sameVersionNewBuild;
      return {
        updateAvailable,
        currentVersion,
        latestVersion: latest,
        currentBuildId,
        buildId: remoteBuildId,
        releaseNotes: data.releaseNotes || data.body || '',
        downloadUrl: data.downloadUrl || data.html_url || 'http://10.10.84.22:8097',
        publishedAt: data.publishedAt || '',
        source: targetUrl.includes('github.com') ? 'github' : 'internal',
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        updateAvailable: false,
        currentVersion,
        latestVersion: currentVersion,
        source: 'offline',
        error: msg,
      };
    }
  });

  // Stream installer update with real-time progress (prompts user before launching)
  ipcMain.handle('app:download-and-install-update', async (event, downloadUrl: unknown) => {
    if (typeof downloadUrl !== 'string' || (!downloadUrl.startsWith('http://') && !downloadUrl.startsWith('https://'))) {
      return { success: false, error: 'Invalid update download URL.' };
    }
    try {
      const urlObj = new URL(downloadUrl);
      const rawName = path.basename(urlObj.pathname) || 'mDiff-Setup-Update.exe';
      const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_');
      const destPath = path.join(app.getPath('temp'), safeName);

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 300000);
      const resp = await fetch(downloadUrl, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!resp.ok) {
        return { success: false, error: `Download failed with HTTP ${resp.status}` };
      }

      const totalBytes = Number(resp.headers.get('content-length') || 0);
      const writer = fs.createWriteStream(destPath);
      let downloadedBytes = 0;
      let lastReportTime = 0;

      if (resp.body) {
        const reader = resp.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            writer.write(Buffer.from(value));
            downloadedBytes += value.byteLength;
            const now = Date.now();
            if (now - lastReportTime >= 100 || downloadedBytes === totalBytes) {
              lastReportTime = now;
              const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
              event.sender.send('app:update-download-progress', {
                percent,
                downloadedBytes,
                totalBytes,
              });
            }
          }
        }
      } else {
        const arrayBuf = await resp.arrayBuffer();
        downloadedBytes = arrayBuf.byteLength;
        writer.write(Buffer.from(arrayBuf));
      }

      await new Promise<void>((resolve, reject) => {
        writer.on('finish', () => resolve());
        writer.on('error', reject);
        writer.end();
      });

      event.sender.send('app:update-download-progress', {
        percent: 100,
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
      });

      return { success: true, filePath: destPath };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  // Launch verified downloaded installer only after user confirms installation prompt
  ipcMain.handle('app:launch-downloaded-installer', async (_event, filePath: unknown) => {
    if (typeof filePath !== 'string' || !filePath.toLowerCase().endsWith('.exe')) {
      return { success: false, error: 'Invalid installer path.' };
    }
    const resolved = path.resolve(filePath);
    const tempDir = path.resolve(app.getPath('temp'));
    if (!resolved.startsWith(tempDir + path.sep)) {
      return { success: false, error: 'Installer path must reside in temp directory.' };
    }
    const openErr = await shell.openPath(resolved);
    if (openErr) {
      return { success: false, error: openErr };
    }
    // Quit the running app cleanly so the NSIS installer can overwrite files without Windows file-lock errors
    setTimeout(() => {
      app.quit();
    }, 400);
    return { success: true };
  });

  // Metadata
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('app:platform', () => process.platform);
}
