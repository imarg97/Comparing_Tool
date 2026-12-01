import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as path from 'path';
import * as fs from 'fs';
import {
  copySafeFile,
  deleteSafeFile,
  readSafeFile,
  saveSafeFile,
} from '../../src/main/fs-engine/safe-fs.js';

describe('Safe Filesystem Operations', () => {
  const fixturesDir = path.resolve(__dirname, '../fixtures');
  const tempTestDir = path.resolve(__dirname, '../fixtures/temp_test');

  beforeEach(async () => {
    if (!fs.existsSync(tempTestDir)) {
      await fs.promises.mkdir(tempTestDir, { recursive: true });
    }
  });

  afterEach(async () => {
    if (fs.existsSync(tempTestDir)) {
      await fs.promises.rm(tempTestDir, { recursive: true, force: true });
    }
  });

  it('safely reads valid text files and computes hash', async () => {
    const filePath = path.join(fixturesDir, 'left/identical.txt');
    const res = await readSafeFile(filePath);

    expect(res.error).toBeUndefined();
    expect(res.content).toContain('Hello DiffX Enterprise');
    expect(res.hash).toBeDefined();
    expect(res.hash.length).toBe(64); // SHA-256 hex string
    expect(res.isTruncated).toBe(false);
  });

  it('safely saves text files atomically with backup', async () => {
    const targetFile = path.join(tempTestDir, 'config.txt');
    await fs.promises.writeFile(targetFile, 'initial content');

    const saveRes = await saveSafeFile({
      filePath: targetFile,
      content: 'updated secure content',
      createBackup: true,
    });

    expect(saveRes.success).toBe(true);
    expect(saveRes.backupPath).toBeDefined();

    // Verify written content
    const updatedContent = await fs.promises.readFile(targetFile, 'utf-8');
    expect(updatedContent).toBe('updated secure content');

    // Verify backup content
    if (saveRes.backupPath) {
      const backupContent = await fs.promises.readFile(saveRes.backupPath, 'utf-8');
      expect(backupContent).toBe('initial content');
    }
  });

  it('safely saves over a read-only target file without EPERM', async () => {
    const targetFile = path.join(tempTestDir, 'readonly_values.yaml');
    await fs.promises.writeFile(targetFile, 'endpoint: 1000\n');
    await fs.promises.chmod(targetFile, 0o444);

    const saveRes = await saveSafeFile({
      filePath: targetFile,
      content: 'endpoint: 1164\n',
      createBackup: false,
    });

    expect(saveRes.success).toBe(true);
    const updatedContent = await fs.promises.readFile(targetFile, 'utf-8');
    expect(updatedContent).toBe('endpoint: 1164\n');
  });

  it('rejects save requests with path traversal sequences', async () => {
    const saveRes = await saveSafeFile({
      filePath: 'sub/../../forbidden.txt',
      content: 'exploit',
    });

    expect(saveRes.success).toBe(false);
    expect(saveRes.error).toContain('Path traversal');
  });

  it('safely copies files and enforces overwrite confirmation', async () => {
    const src = path.join(fixturesDir, 'left/left_only.txt');
    const dest = path.join(tempTestDir, 'dest.txt');

    // Initial copy without prior file
    const copyRes1 = await copySafeFile({
      sourcePath: src,
      destinationPath: dest,
      overwrite: false,
      createBackup: false,
    });
    expect(copyRes1.success).toBe(true);

    // Copying again when destination exists and overwrite=false should fail
    const copyRes2 = await copySafeFile({
      sourcePath: src,
      destinationPath: dest,
      overwrite: false,
      createBackup: false,
    });
    expect(copyRes2.success).toBe(false);
    expect(copyRes2.error).toContain('already exists');

    // Copying with overwrite=true and createBackup=true should succeed and create .bak
    const copyRes3 = await copySafeFile({
      sourcePath: src,
      destinationPath: dest,
      overwrite: true,
      createBackup: true,
    });
    expect(copyRes3.success).toBe(true);
    expect(copyRes3.backupPath).toBeDefined();
  });

  it('rejects copy requests with path traversal in source path', async () => {
    const copyRes = await copySafeFile({
      sourcePath: 'sub/../../etc/passwd',
      destinationPath: path.join(tempTestDir, 'dest.txt'),
      overwrite: true,
      createBackup: false,
    });

    expect(copyRes.success).toBe(false);
    expect(copyRes.error).toContain('Source contains path traversal');
  });

  it('rejects file operations with null bytes or reserved names', async () => {
    const readRes = await readSafeFile('safe\0file.txt');
    expect(readRes.error).toContain('Invalid file path or null byte');

    const saveRes = await saveSafeFile({
      filePath: 'safe\0file.txt',
      content: 'evil',
    });
    expect(saveRes.success).toBe(false);
    expect(saveRes.error).toContain('Null bytes detected');

    const copyRes = await copySafeFile({
      sourcePath: path.join(fixturesDir, 'left/left_only.txt'),
      destinationPath: 'safe\0dest.txt',
      overwrite: false,
      createBackup: false,
    });
    expect(copyRes.success).toBe(false);
    expect(copyRes.error).toContain('Null bytes detected');
  });

  it('safely deletes files with backup', async () => {
    const targetFile = path.join(tempTestDir, 'to_delete.txt');
    await fs.promises.writeFile(targetFile, 'content before delete');

    const delRes = await deleteSafeFile({
      filePath: targetFile,
      createBackup: true,
    });

    expect(delRes.success).toBe(true);
    expect(fs.existsSync(targetFile)).toBe(false);
    expect(delRes.backupPath).toBeDefined();
    if (delRes.backupPath) {
      expect(fs.existsSync(delRes.backupPath)).toBe(true);
      const backupContent = await fs.promises.readFile(delRes.backupPath, 'utf-8');
      expect(backupContent).toBe('content before delete');
    }
  });

  it('rejects delete requests on Windows reserved names or null bytes', async () => {
    const delNull = await deleteSafeFile({ filePath: 'file\0.txt' });
    expect(delNull.success).toBe(false);
    expect(delNull.error).toContain('Invalid file path or null byte');

    const delReserved = await deleteSafeFile({ filePath: 'CON' });
    expect(delReserved.success).toBe(false);
    expect(delReserved.error).toContain('Windows reserved device name');
  });
});
