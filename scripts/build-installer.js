'use strict';

/**
 * 构建 Windows 单文件安装包（NSIS）。
 *   npm run build
 * 产物： release/Aurora-Setup-<version>.exe
 */
const { spawn } = require('child_process');
const path = require('path');

const env = Object.assign({}, process.env);
// 国内镜像：electron 运行时 + electron-builder 的 NSIS / winCodeSign 工具
env.ELECTRON_MIRROR = env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/';
env.ELECTRON_BUILDER_BINARIES_MIRROR =
  env.ELECTRON_BUILDER_BINARIES_MIRROR || 'https://npmmirror.com/mirrors/electron-builder-binaries/';

const cli = path.join(__dirname, '..', 'node_modules', 'electron-builder', 'cli.js');
const child = spawn(process.execPath, [cli, '--win', 'nsis'], {
  stdio: 'inherit',
  env
});

child.on('close', (code) => process.exit(code == null ? 0 : code));
child.on('error', (err) => {
  console.error('[build] 启动 electron-builder 失败:', err);
  process.exit(1);
});
