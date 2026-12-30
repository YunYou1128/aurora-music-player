'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aurora', {
  isDesktop: true,
  platform: process.platform,
  onMediaKey: (cb) => {
    ipcRenderer.on('media:playpause', () => cb('playpause'));
    ipcRenderer.on('media:next', () => cb('next'));
    ipcRenderer.on('media:prev', () => cb('prev'));
    ipcRenderer.on('media:stop', () => cb('stop'));
  }
});
