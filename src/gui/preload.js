'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('filePick', {
  /** 打开目录选择对话框，返回选中的路径或 null */
  openDirectory: (options) => ipcRenderer.invoke('dialog:openDirectory', options),

  /** 执行提取任务 */
  runTask: (params) => ipcRenderer.invoke('task:run', params),

  /** 监听日志消息 */
  onLog: (callback) => ipcRenderer.on('task:log', (_event, data) => callback(data)),

  /** 监听进度更新 */
  onProgress: (callback) => ipcRenderer.on('task:progress', (_event, data) => callback(data)),

  /** 移除所有监听器（任务结束后清理） */
  removeAllListeners: () => {
    ipcRenderer.removeAllListeners('task:log');
    ipcRenderer.removeAllListeners('task:progress');
  },
});
