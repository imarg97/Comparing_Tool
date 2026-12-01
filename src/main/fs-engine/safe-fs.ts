/**
 * Safe Filesystem Operations (Main Process)
 */

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  CopyRequest,
  CopyResult,
  DeleteRequest,
  DeleteResult,
  FileContentResult,
  RenameRequest,
  RenameResult,
  SaveRequest,
  SaveResult,
} from '../../shared/types.js';
import {
  containsPathTraversal,
  isWindowsReservedDeviceName,
} from '../../shared/comparison-engine/path-security.js';
import { computeFileHash } from './hasher.js';

export const MAX_SAFE_FILE_SIZE = 5 * 1024 * 1024; // 5 MB threshold for warning / preview

export async function readSafeFile(
  filePath: string,
  maxBytes: number = MAX_SAFE_FILE_SIZE
): Promise<FileContentResult> {
  if (!filePath || typeof filePath !== 'string' || filePath.includes('\0')) {
    return {
      path: filePath || '',
      content: '',
      encoding: 'utf-8',
      size: 0,
      mtime: 0,
      isTruncated: false,
      hash: '',
      error: 'Invalid file path or null byte detected.',
    };
  }

  if (isWindowsReservedDeviceName(filePath)) {
    return {
      path: filePath,
      content: '',
      encoding: 'utf-8',
      size: 0,
      mtime: 0,
      isTruncated: false,
      hash: '',
      error: 'Access to Windows reserved device name is prohibited.',
    };
  }

  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    return {
      path: resolved,
      content: '',
      encoding: 'utf-8',
      size: 0,
      mtime: 0,
      isTruncated: false,
      hash: '',
      error: `File does not exist: ${resolved}`,
    };
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(resolved);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      path: resolved,
      content: '',
      encoding: 'utf-8',
      size: 0,
      mtime: 0,
      isTruncated: false,
      hash: '',
      error: `Cannot stat file: ${msg}`,
    };
  }

  if (stat.isDirectory()) {
    return {
      path: resolved,
      content: '',
      encoding: 'utf-8',
      size: 0,
      mtime: stat.mtimeMs,
      isTruncated: false,
      hash: '',
      error: `Selected path is a directory, not a regular file.`,
    };
  }

  const isTruncated = stat.size > maxBytes;
  let buffer: Buffer;

  try {
    if (isTruncated) {
      // Read only maxBytes
      const handle = await fs.promises.open(resolved, 'r');
      buffer = Buffer.alloc(maxBytes);
      await handle.read(buffer, 0, maxBytes, 0);
      await handle.close();
    } else {
      buffer = await fs.promises.readFile(resolved);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      path: resolved,
      content: '',
      encoding: 'utf-8',
      size: stat.size,
      mtime: stat.mtimeMs,
      isTruncated: false,
      hash: '',
      error: `Failed to read file contents: ${msg}`,
    };
  }

  // Detect binary content (null bytes check)
  const isBinary = buffer.slice(0, 1024).includes(0);
  if (isBinary) {
    return {
      path: resolved,
      content: `[DiffX Warning: Binary file detected (${stat.size} bytes). Raw text display disabled to prevent corruption.]`,
      encoding: 'binary',
      size: stat.size,
      mtime: stat.mtimeMs,
      isTruncated: false,
      hash: '',
      error: 'Binary file detected',
    };
  }

  let hash = '';
  try {
    hash = await computeFileHash(resolved);
  } catch {
    // Non-critical hash failure
  }

  return {
    path: resolved,
    content: buffer.toString('utf-8'),
    encoding: 'utf-8',
    size: stat.size,
    mtime: stat.mtimeMs,
    isTruncated,
    hash,
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientWindowsError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';
}

/**
 * Clears Windows Read-Only attribute (mode 0o444) on an existing target file if present.
 */
async function ensureWritable(targetPath: string): Promise<void> {
  try {
    if (!fs.existsSync(targetPath)) return;
    const stat = await fs.promises.stat(targetPath);
    if ((stat.mode & 0o200) === 0) {
      await fs.promises.chmod(targetPath, stat.mode | 0o222);
    }
  } catch {
    // Best-effort; ignore if unsupported
  }
}

export async function saveSafeFile(request: SaveRequest): Promise<SaveResult> {
  if (!request || typeof request.filePath !== 'string' || !request.filePath) {
    return {
      success: false,
      filePath: '',
      bytesWritten: 0,
      error: 'Invalid save request: filePath is required.',
    };
  }

  if (request.filePath.includes('\0')) {
    return {
      success: false,
      filePath: request.filePath,
      bytesWritten: 0,
      error: 'Security exception: Null bytes detected in path.',
    };
  }

  if (isWindowsReservedDeviceName(request.filePath)) {
    return {
      success: false,
      filePath: request.filePath,
      bytesWritten: 0,
      error: 'Security exception: Cannot save to Windows reserved device name.',
    };
  }

  if (containsPathTraversal(request.filePath)) {
    return {
      success: false,
      filePath: request.filePath,
      bytesWritten: 0,
      error: 'Security exception: Path traversal sequence detected.',
    };
  }

  const targetPath = path.resolve(request.filePath);

  let backupPath: string | undefined;

  // Create backup if requested and file already exists
  if (request.createBackup && fs.existsSync(targetPath)) {
    try {
      backupPath = `${targetPath}.bak.${Date.now()}`;
      await fs.promises.copyFile(targetPath, backupPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        filePath: targetPath,
        bytesWritten: 0,
        error: `Failed to create safety backup: ${msg}`,
      };
    }
  }

  // Atomic write via temp file in same directory
  const parentDir = path.dirname(targetPath);
  await fs.promises.mkdir(parentDir, { recursive: true });

  const tempFile = path.join(
    parentDir,
    `.diffx_tmp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
  );

  try {
    await fs.promises.writeFile(tempFile, request.content, 'utf-8');
    await ensureWritable(targetPath);

    let replaced = false;
    let lastErr: unknown;
    const delays = [0, 50, 150];

    for (const delay of delays) {
      if (delay > 0) {
        await sleepMs(delay);
        await ensureWritable(targetPath);
      }
      try {
        await fs.promises.rename(tempFile, targetPath);
        replaced = true;
        break;
      } catch (renameErr) {
        lastErr = renameErr;
        try {
          await fs.promises.copyFile(tempFile, targetPath);
          await fs.promises.unlink(tempFile).catch(() => {});
          replaced = true;
          break;
        } catch (copyErr) {
          lastErr = copyErr;
          if (!isTransientWindowsError(copyErr)) {
            break;
          }
        }
      }
    }

    // Final fallback on Windows EPERM/EACCES/EBUSY (e.g. AV/OneDrive/filter driver blocking CopyFileW overwrite)
    if (!replaced) {
      if (isTransientWindowsError(lastErr)) {
        await ensureWritable(targetPath);
        await fs.promises.writeFile(targetPath, request.content, 'utf-8');
        await fs.promises.unlink(tempFile).catch(() => {});
      } else {
        throw lastErr;
      }
    }

    const stat = await fs.promises.stat(targetPath);

    return {
      success: true,
      filePath: targetPath,
      bytesWritten: stat.size,
      backupPath,
    };
  } catch (err: unknown) {
    // Clean up temp file
    if (fs.existsSync(tempFile)) {
      try {
        await fs.promises.unlink(tempFile);
      } catch {
        // ignore
      }
    }
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      filePath: targetPath,
      bytesWritten: 0,
      error: `Failed to write file: ${msg}`,
    };
  }
}

export async function copySafeFile(request: CopyRequest): Promise<CopyResult> {
  if (
    !request ||
    typeof request.sourcePath !== 'string' ||
    typeof request.destinationPath !== 'string' ||
    !request.sourcePath ||
    !request.destinationPath
  ) {
    return {
      success: false,
      sourcePath: String(request?.sourcePath || ''),
      destinationPath: String(request?.destinationPath || ''),
      error: 'Invalid copy request: sourcePath and destinationPath are required.',
    };
  }

  if (request.sourcePath.includes('\0') || request.destinationPath.includes('\0')) {
    return {
      success: false,
      sourcePath: request.sourcePath,
      destinationPath: request.destinationPath,
      error: 'Security exception: Null bytes detected in path.',
    };
  }

  if (
    isWindowsReservedDeviceName(request.sourcePath) ||
    isWindowsReservedDeviceName(request.destinationPath)
  ) {
    return {
      success: false,
      sourcePath: request.sourcePath,
      destinationPath: request.destinationPath,
      error: 'Security exception: Reserved device names cannot be accessed.',
    };
  }

  if (containsPathTraversal(request.destinationPath)) {
    return {
      success: false,
      sourcePath: request.sourcePath,
      destinationPath: request.destinationPath,
      error: 'Security exception: Destination contains path traversal sequences.',
    };
  }

  if (containsPathTraversal(request.sourcePath)) {
    return {
      success: false,
      sourcePath: request.sourcePath,
      destinationPath: request.destinationPath,
      error: 'Security exception: Source contains path traversal sequences.',
    };
  }

  const src = path.resolve(request.sourcePath);
  const dest = path.resolve(request.destinationPath);

  if (!fs.existsSync(src)) {
    return {
      success: false,
      sourcePath: src,
      destinationPath: dest,
      error: `Source file does not exist: ${src}`,
    };
  }

  const destExists = fs.existsSync(dest);
  if (destExists && !request.overwrite) {
    return {
      success: false,
      sourcePath: src,
      destinationPath: dest,
      error: `Destination file already exists and overwrite flag was not confirmed.`,
    };
  }

  let backupPath: string | undefined;
  if (destExists && request.createBackup) {
    try {
      backupPath = `${dest}.bak.${Date.now()}`;
      await fs.promises.copyFile(dest, backupPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        sourcePath: src,
        destinationPath: dest,
        error: `Could not create safety backup before copy: ${msg}`,
      };
    }
  }

  try {
    await fs.promises.mkdir(path.dirname(dest), { recursive: true });
    if (destExists) {
      await ensureWritable(dest);
    }
    try {
      await fs.promises.copyFile(src, dest);
    } catch (err) {
      if (isTransientWindowsError(err)) {
        await sleepMs(100);
        await ensureWritable(dest);
        await fs.promises.copyFile(src, dest);
      } else {
        throw err;
      }
    }

    return {
      success: true,
      sourcePath: src,
      destinationPath: dest,
      backupPath,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      sourcePath: src,
      destinationPath: dest,
      error: `Failed to copy file: ${msg}`,
    };
  }
}

export async function deleteSafeFile(request: DeleteRequest): Promise<DeleteResult> {
  const { filePath, createBackup = false } = request;

  if (!filePath || typeof filePath !== 'string' || filePath.includes('\0')) {
    return {
      success: false,
      filePath: filePath || '',
      error: 'Invalid file path or null byte detected.',
    };
  }

  if (isWindowsReservedDeviceName(filePath)) {
    return {
      success: false,
      filePath,
      error: 'Access to Windows reserved device name is prohibited.',
    };
  }

  const resolved = path.resolve(filePath);

  if (!fs.existsSync(resolved)) {
    return {
      success: false,
      filePath: resolved,
      error: `Target path does not exist: ${resolved}`,
    };
  }

  let backupPath: string | undefined;
  if (createBackup) {
    try {
      backupPath = `${resolved}.bak.${Date.now()}`;
      await fs.promises.copyFile(resolved, backupPath);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        filePath: resolved,
        error: `Could not create safety backup before deletion: ${msg}`,
      };
    }
  }

  try {
    const stat = await fs.promises.stat(resolved);
    const performDelete = async () => {
      if (stat.isDirectory()) {
        await fs.promises.rm(resolved, { recursive: true, force: true });
      } else {
        await fs.promises.unlink(resolved);
      }
    };
    try {
      await performDelete();
    } catch (err) {
      if (isTransientWindowsError(err)) {
        await ensureWritable(resolved);
        await sleepMs(80);
        await performDelete();
      } else {
        throw err;
      }
    }

    return {
      success: true,
      filePath: resolved,
      backupPath,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      filePath: resolved,
      error: `Failed to delete path: ${msg}`,
    };
  }
}

export async function renameSafeFile(request: RenameRequest): Promise<RenameResult> {
  const { oldPath, newPath } = request;
  if (!oldPath || !newPath || oldPath.includes('\0') || newPath.includes('\0')) {
    return {
      success: false,
      oldPath: oldPath || '',
      newPath: newPath || '',
      error: 'Invalid file path or null byte detected.',
    };
  }

  if (isWindowsReservedDeviceName(oldPath) || isWindowsReservedDeviceName(newPath)) {
    return {
      success: false,
      oldPath,
      newPath,
      error: 'Access to Windows reserved device name is prohibited.',
    };
  }

  const resolvedOld = path.resolve(oldPath);
  const resolvedNew = path.resolve(newPath);

  if (!fs.existsSync(resolvedOld)) {
    return {
      success: false,
      oldPath: resolvedOld,
      newPath: resolvedNew,
      error: `Source path does not exist: ${resolvedOld}`,
    };
  }

  if (fs.existsSync(resolvedNew)) {
    return {
      success: false,
      oldPath: resolvedOld,
      newPath: resolvedNew,
      error: `A file or folder with this name already exists: ${path.basename(resolvedNew)}`,
    };
  }

  try {
    try {
      await fs.promises.rename(resolvedOld, resolvedNew);
    } catch (err) {
      if (isTransientWindowsError(err)) {
        await ensureWritable(resolvedOld);
        await sleepMs(80);
        await fs.promises.rename(resolvedOld, resolvedNew);
      } else {
        throw err;
      }
    }
    return {
      success: true,
      oldPath: resolvedOld,
      newPath: resolvedNew,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      oldPath: resolvedOld,
      newPath: resolvedNew,
      error: `Failed to rename path: ${msg}`,
    };
  }
}
