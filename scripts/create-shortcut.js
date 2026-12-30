'use strict';

/**
 * 在桌面创建快捷方式（跨环境安全启动 Electron 脚本）。
 * 运行： npm run shortcut
 */
const { spawn } = require('child_process');
const path = require('path');

let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error('[shortcut] 未找到 Electron，请先运行 npm install');
  process.exit(1);
}

if (typeof electronPath !== 'string') {
  console.error('[shortcut] Electron 路径解析异常');
  process.exit(1);
}

const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, [path.join(__dirname, 'make-shortcut.js')], {
  stdio: 'inherit',
  env
});

child.on('close', (code) => process.exit(code == null ? 0 : code));
child.on('error', (err) => {
  console.error('[shortcut] 启动失败:', err);
  process.exit(1);
});
