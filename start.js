'use strict';

/**
 * 跨环境启动器：避免 ELECTRON_RUN_AS_NODE=1 让 electron 以纯 Node 模式运行，
 * 从而保证 require('electron') 拿到的是 API 而不是可执行文件路径。
 */
const { spawn } = require('child_process');

let electronPath;
try {
  electronPath = require('electron');
} catch (e) {
  console.error('[start] 未找到 Electron，请先运行 npm install');
  process.exit(1);
}

if (typeof electronPath !== 'string') {
  console.error('[start] Electron 路径解析异常，请检查 node_modules/electron/path.txt');
  process.exit(1);
}

const env = Object.assign({}, process.env);
delete env.ELECTRON_RUN_AS_NODE;

const args = ['.'].concat(process.argv.slice(2));
const child = spawn(electronPath, args, { stdio: 'inherit', env });

child.on('close', (code) => process.exit(code == null ? 0 : code));
child.on('error', (err) => {
  console.error('[start] 启动失败:', err);
  process.exit(1);
});
