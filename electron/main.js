'use strict';

const { app, BrowserWindow, globalShortcut, shell } = require('electron');
const path = require('path');

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 1000,
    minHeight: 660,
    backgroundColor: '#0d0f14',
    autoHideMenuBar: true,
    title: 'Aurora 极光音乐',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));

  win.webContents.on('did-finish-load', () => {
    console.log('[main] renderer loaded');
  });
  win.webContents.on('did-fail-load', (e, code, desc) => {
    console.error('[main] load failed', code, desc);
  });
  win.webContents.on('render-process-gone', (e, details) => {
    console.error('[main] renderer gone', details);
  });
  win.webContents.on('console-message', (e, level, message) => {
    if (message) console.log('[renderer]', message);
  });

  win.once('ready-to-show', () => win.show());

  if (process.argv.includes('--dev')) {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  // 外部链接用系统浏览器打开，避免在应用内跳转
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('closed', () => { win = null; });
}

function send(channel) {
  if (win && !win.isDestroyed()) win.webContents.send(channel);
}

app.whenReady().then(() => {
  createWindow();

  // 全局媒体键（Windows）
  const register = (accel, channel) => {
    try { globalShortcut.register(accel, () => send(channel)); } catch (e) { /* ignore */ }
  };
  register('MediaPlayPause', 'media:playpause');
  register('MediaNextTrack', 'media:next');
  register('MediaPreviousTrack', 'media:prev');
  register('MediaStop', 'media:stop');

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => globalShortcut.unregisterAll());

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
