'use strict';

/**
 * 使用 Electron 官方 shell.writeShortcutLink 在桌面创建快捷方式。
 * 运行： electron scripts/make-shortcut.js
 */
const { app, shell } = require('electron');
const path = require('path');

app.whenReady().then(() => {
  const target = path.resolve(__dirname, '..', 'dist', 'Aurora-win32-x64', 'Aurora.exe');
  const cwd = path.dirname(target);
  const desktop = app.getPath('desktop');
  const lnkPath = path.join(desktop, 'Aurora 极光音乐.lnk');

  const iconPath = path.resolve(__dirname, '..', 'assets', 'aurora.ico');
  const ok = shell.writeShortcutLink(lnkPath, 'create', {
    target,
    cwd,
    description: 'Aurora 极光音乐 — 轻量、纯净的桌面音乐播放器',
    icon: iconPath,
    iconIndex: 0
  });

  console.log('[shortcut] path=' + lnkPath);
  console.log('[shortcut] target=' + target);
  console.log('[shortcut] created=' + ok);
  app.quit();
});
