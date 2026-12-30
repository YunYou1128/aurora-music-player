'use strict';

/**
 * 生成 Windows 免安装便携版：
 *   dist/Aurora-win32-x64/Aurora.exe
 *
 * 原理：复制 Electron 运行时，把应用放进 resources/app，
 * 再把 electron.exe 重命名为 Aurora.exe。无需联网下载打包器。
 */
const fs = require('fs');
const path = require('path');

const root = __dirname;
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const outRoot = process.env.AURORA_OUT
  ? path.resolve(root, process.env.AURORA_OUT)
  : path.join(root, 'dist', 'Aurora-win32-x64');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else if (entry.isSymbolicLink()) {
      try { fs.symlinkSync(fs.readlinkSync(s), d); } catch (e) { fs.copyFileSync(s, d); }
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) total += dirSize(p);
    else if (entry.isFile()) total += fs.statSync(p).size;
  }
  return total;
}

if (!fs.existsSync(path.join(electronDist, 'electron.exe'))) {
  console.error('未找到 Electron 运行时，请先确认 node_modules/electron/dist 完整');
  process.exit(1);
}

console.log('清理旧产物…');
fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(outRoot, { recursive: true });

console.log('复制 Electron 运行时…');
copyDir(electronDist, outRoot);

console.log('写入应用文件…');
const appDir = path.join(outRoot, 'resources', 'app');
fs.mkdirSync(path.join(appDir, 'electron'), { recursive: true });
fs.copyFileSync(path.join(root, 'electron', 'main.js'), path.join(appDir, 'electron', 'main.js'));
fs.copyFileSync(path.join(root, 'electron', 'preload.js'), path.join(appDir, 'electron', 'preload.js'));
copyDir(path.join(root, 'app'), path.join(appDir, 'app'));

const pkg = {
  name: 'aurora-music',
  productName: 'Aurora 极光音乐',
  version: '0.1.0',
  description: 'Aurora 极光音乐 — 轻量、纯净、发烧向的桌面音乐播放器',
  main: 'electron/main.js'
};
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(pkg, null, 2), 'utf8');

console.log('重命名可执行文件…');
const exeOld = path.join(outRoot, 'electron.exe');
const exeNew = path.join(outRoot, 'Aurora.exe');
if (fs.existsSync(exeOld)) fs.renameSync(exeOld, exeNew);

console.log('');
console.log('打包完成');
console.log('  可执行文件: ' + exeNew);
console.log('  总体积    : ' + (dirSize(outRoot) / 1024 / 1024).toFixed(1) + ' MB');
