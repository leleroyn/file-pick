'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

/**
 * 确保目录存在（递归创建）
 * @param {string} dirPath
 */
function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * 流式复制单个文件
 * @param {string} srcPath
 * @param {string} destPath
 * @returns {Promise<void>}
 */
function copyFile(srcPath, destPath) {
  return new Promise((resolve, reject) => {
    const readStream = fs.createReadStream(srcPath);
    const writeStream = fs.createWriteStream(destPath);
    readStream.on('error', reject);
    writeStream.on('error', reject);
    writeStream.on('close', resolve);
    readStream.pipe(writeStream);
  });
}

/**
 * 还原文件时间戳：mtime / atime（Node.js 可直接设置），birthtime（Windows 专用 PowerShell）
 * @param {string} destPath
 * @param {Date} mtime
 * @param {Date} birthtime
 */
function restoreTimestamps(destPath, mtime, birthtime) {
  // 还原 mtime 和 atime
  fs.utimesSync(destPath, mtime, mtime);

  // 还原 birthtime（创建时间）：仅 Windows 下通过 PowerShell 写入
  if (process.platform === 'win32' && birthtime && birthtime instanceof Date && !isNaN(birthtime.getTime())) {
    try {
      // PowerShell 格式: "2026-03-30T10:30:00"
      const ts = birthtime.toISOString().replace('T', ' ').substring(0, 19);
      execSync(
        `powershell -NoProfile -Command "(Get-Item -LiteralPath '\\"${destPath}\\"').CreationTime = '\\"${ts}\\""`,
        { stdio: 'ignore', windowsHide: true }
      );
    } catch (_) {
      // 忽略 birthtime 还原失败，不影响主流程
    }
  }
}

/**
 * 将扫描结果复制到目标目录，保持原始相对路径结构
 * @param {object} options
 * @param {string}   options.dest       目标目录
 * @param {string}   options.srcDir     源目录（用于确定子目录名，可选）
 * @param {Array}    options.files      scanFiles 返回的文件列表
 * @param {boolean}  options.dryRun     是否仅预览（不实际复制）
 * @param {function} options.onFile     每个文件处理时的回调 ({relPath, status, error}) => void
 * @returns {Promise<{copied: number, skipped: number, errors: Array, destRoot: string}>}
 */
async function copyFiles(options) {
  const { dest, srcDir, files, dryRun = false, onFile } = options;

  // 如果提供了 srcDir，将 dest 扩展为 dest/srcDirName/
  let destRoot = dest;
  if (srcDir) {
    const srcBaseName = path.basename(srcDir);
    destRoot = path.join(dest, srcBaseName);
  }

  let copied = 0;
  let skipped = 0;
  const errors = [];

  for (const file of files) {
    const destPath = path.join(destRoot, file.relPath);
    const destDir = path.dirname(destPath);

    if (dryRun) {
      if (onFile) onFile({ relPath: file.relPath, srcPath: file.srcPath, status: 'dry-run', destPath });
      copied++;
      continue;
    }

    try {
      ensureDir(destDir);
      await copyFile(file.srcPath, destPath);
      // 还原时间戳
      restoreTimestamps(destPath, file.mtime, file.birthtime);
      if (onFile) onFile({ relPath: file.relPath, srcPath: file.srcPath, status: 'ok', destPath });
      copied++;
    } catch (err) {
      const errInfo = { relPath: file.relPath, srcPath: file.srcPath, error: err.message };
      errors.push(errInfo);
      if (onFile) onFile({ ...errInfo, status: 'error' });
      skipped++;
    }
  }

  return { copied, skipped, errors, destRoot };
}

module.exports = { copyFiles, ensureDir };
