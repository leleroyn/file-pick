'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const { scanFiles, parseSinceDate } = require('../core/scanner');
const { copyFiles } = require('../core/copier');

function createWindow() {
  const win = new BrowserWindow({
    width: 820,
    height: 680,
    minWidth: 700,
    minHeight: 560,
    title: 'FilePick - 文件提取工具',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    autoHideMenuBar: true,
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // 外部链接在系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- IPC 处理 ----

/** 选择文件夹对话框 */
ipcMain.handle('dialog:openDirectory', async (event, options = {}) => {
  const result = await dialog.showOpenDialog({
    title: options.title || '选择文件夹',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

/** 执行提取任务 */
ipcMain.handle('task:run', async (event, params) => {
  const { src, dest, since, exclude, dryRun } = params;

  const sinceDate = parseSinceDate(since);
  if (!sinceDate || isNaN(sinceDate.getTime())) {
    throw new Error(`日期格式无效: "${since}"`);
  }

  const excludeRules = exclude
    ? exclude.split(',').map(r => r.trim()).filter(Boolean)
    : [];

  // 扫描
  event.sender.send('task:log', { type: 'info', text: '开始扫描文件...' });

  let scannedCount = 0;
  const files = await scanFiles({
    src,
    since: sinceDate,
    exclude: excludeRules,
    onProgress: (item) => {
      scannedCount++;
      if (scannedCount % 20 === 0 || scannedCount <= 5) {
        event.sender.send('task:log', {
          type: 'scan',
          text: `[扫描] ${item.relPath}`,
          count: scannedCount,
        });
      }
    },
  });

  event.sender.send('task:log', {
    type: 'info',
    text: `扫描完成，共发现 ${files.length} 个符合条件的文件`,
  });

  if (files.length === 0) {
    return { copied: 0, skipped: 0, errors: [] };
  }

  // 复制
  if (!dryRun) {
    event.sender.send('task:log', { type: 'info', text: '开始复制文件...' });
  } else {
    event.sender.send('task:log', { type: 'info', text: '预览模式（不实际复制）：' });
  }

  let doneCount = 0;
  const result = await copyFiles({
    dest,
    srcDir: src,
    files,
    dryRun,
    onFile: ({ relPath, status, error, destPath }) => {
      doneCount++;
      if (dryRun) {
        event.sender.send('task:log', { type: 'preview', text: `[预览] ${relPath}` });
      } else if (status === 'ok') {
        if (doneCount % 20 === 0 || doneCount <= 5) {
          event.sender.send('task:log', { type: 'copy', text: `[复制] ${relPath}` });
        }
      } else if (status === 'error') {
        event.sender.send('task:log', { type: 'error', text: `[错误] ${relPath}: ${error}` });
      }
      // 进度
      event.sender.send('task:progress', { done: doneCount, total: files.length });
    },
  });

  // 带上实际输出目录供界面显示
  return { ...result, destRoot: result.destRoot };
});
