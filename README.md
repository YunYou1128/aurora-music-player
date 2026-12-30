# Aurora 极光音乐

> 轻量、纯净、发烧向的 Windows 桌面音乐播放器
> 第一阶段 MVP：本地音乐库 → 播放 → 歌词 → 均衡器 → 频谱，完整闭环

---

## 一、技术栈

| 层 | 选型 | 说明 |
|----|------|------|
| 桌面壳 | **Electron 33.4.11** | 窗口、全局媒体键、系统集成 |
| 界面 | 原生 HTML / CSS / JavaScript | 零前端框架，启动快、体积小 |
| 音频引擎 | **Web Audio API** | MediaElementSource → 10 段 PEQ → 增益 → 分析器 → 输出 |
| 元数据 | 自研 **ID3v2 / ID3v1 解析器** | 零依赖，读取标题/歌手/专辑/封面 |
| 歌词 | 自研 **LRC 解析器** | 多时间戳、偏移、逐行同步 |
| 存储 | localStorage | 主题、音量、EQ、收藏持久化 |

> 选择 Electron + Web Audio 的原因：当前环境无 .NET SDK，而 Node 可用；该方案能最快跑通"播放闭环"，且界面层可直接复用到后续的 Tauri / 原生壳。音频核心保持独立，未来可替换为 WASAPI 独占。

---

## 二、目录结构

```
windows桌面音乐软件/
├─ package.json
├─ electron/
│  ├─ main.js          # 主进程：窗口、全局媒体键
│  └─ preload.js       # 安全桥：仅暴露媒体键回调
├─ app/
│  ├─ index.html       # 界面结构
│  ├─ styles.css       # 深/浅色主题、布局
│  └─ js/
│     ├─ id3.js        # ID3v2/ID3v1 标签解析
│     ├─ lrc.js        # LRC 歌词解析
│     ├─ audio-engine.js # Web Audio 播放引擎 + EQ
│     └─ app.js        # 应用逻辑
├─ scripts/
│  ├─ make-icon.py       # 生成应用图标
│  ├─ make-shortcut.js   # 用 Electron API 创建桌面快捷方式
│  ├─ create-shortcut.js # 快捷方式命令启动器
│  └─ build-installer.js # NSIS 安装包构建（带镜像环境）
├─ assets/             # aurora.ico / aurora.png
├─ sample/             # 示例音频 + LRC
├─ start.js            # 开发启动器（处理 ELECTRON_RUN_AS_NODE）
├─ build-portable.js   # 免安装便携版打包脚本
├─ dist/               # 便携版产物（Aurora-win32-x64/Aurora.exe）
├─ release/            # 安装包产物（Aurora-Setup-0.1.0.exe）
└─ README.md
```

分层对应调研文档的架构：**表现层（index.html/styles.css）→ 应用逻辑（app.js）→ 音频引擎（audio-engine.js）→ 数据解析（id3/lrc）**。

---

## 三、运行方式

### 方式 A：直接预览（最快）
用浏览器打开 `app/index.html` 即可（Chrome / Edge）。支持导入文件、拖拽、播放、EQ、歌词、频谱。

### 方式 B：作为桌面应用（推荐）
```bash
cd "X:/workspace/windows桌面音乐软件"
npm install          # 安装 Electron（首次约 115MB）
npm start            # 启动桌面窗口
```

开发模式（打开 DevTools）：
```bash
npm run dev
```

> 本项目已内置 `start.js`：即使系统设置了 `ELECTRON_RUN_AS_NODE=1`（会让 electron 退化为纯 Node 模式），也会自动清除该变量并以 GUI 模式正确启动。

### 示例素材
`sample/` 内含一段 20 秒示例音频与配套 `.lrc` 歌词。启动后点击「导入音乐 → 文件夹」选择 `sample/`，即可立刻体验播放、歌词同步、均衡器与频谱。

### 打包为桌面应用

#### 方式一：单文件安装包（推荐分发）
```bash
npm run build      # 生成 release/Aurora-Setup-0.1.0.exe
```
- NSIS 安装向导：可选择安装目录、创建桌面与开始菜单快捷方式、按用户安装（**无需管理员权限**）。
- 安装包约 84MB；安装后从桌面「Aurora 极光音乐」启动。
- 已实测：安装包内 `app.asar` 应用可正常加载（窗口标题与入口正确）。

#### 方式二：免安装便携版
```bash
npm run portable   # 生成 dist/Aurora-win32-x64/Aurora.exe
npm run shortcut   # 在桌面创建快捷方式（使用 assets/aurora.ico）
```
- 整个 `Aurora-win32-x64` 文件夹即完整应用（约 268MB，含 Electron 运行时）。
- 文件夹可整体移动到任意位置；移动后重新执行 `npm run shortcut` 更新快捷方式。
- 已实测：导入、播放、歌词同步正常，0 异常。

> Electron 应用需要同目录的 DLL 与 `resources`，所以便携版的 exe 不能单独拷走；安装包则会把它们统一装到安装目录。

> 若 npm 下载慢，可使用镜像：
> ```bash
> ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ \
> npm install --registry=https://registry.npmmirror.com
> ```

---

## 四、已实现功能

- **导入**：多选文件 / 整个文件夹 / 拖拽导入；自动去重
- **音乐库**：专辑墙、歌曲列表、搜索、按专辑筛选
- **元数据**：ID3v2/ID3v1 标题/歌手/专辑/年份/内嵌封面；无标签时按文件名推断
- **播放**：播放/暂停、上一首/下一首、进度拖拽、音量、随机、列表循环/单曲循环
- **歌词**：自动匹配同目录 `.lrc`、手动载入、逐行高亮滚动、全屏歌词
- **均衡器**：10 段参数均衡（31Hz–16kHz）、8 套预设、实时生效、防削波
- **频谱**：FFT 实时可视化
- **系统集成**：全局媒体键（桌面版）、键盘快捷键
- **外观**：深色 / 浅色主题，设置持久化
- **收藏**：「我喜欢的音乐」歌单（本地持久化）

## 五、快捷键

| 按键 | 功能 |
|------|------|
| `空格` | 播放 / 暂停 |
| `←` / `→` | 快退 / 快进 5 秒 |
| `↑` / `↓` | 音量 ±5 |
| `N` | 下一首 |
| `Esc` | 关闭全屏歌词 |

---

## 六、后续路线

- **P1（体验增强）**：桌面歌词悬浮窗、任务栏缩略图按钮、托盘菜单、迷你模式
- **P2（专业向）**：标签编辑、格式转换、CUE 分轨、ReplayGain 响度归一化
- **P3（扩展）**：歌单管理/导入导出、评论与云村式动态（方案 B 预留位）、多源媒体库（Navidrome/Jellyfin）
- **P4（音质）**：接入原生 WASAPI 独占（Electron 原生模块 或 Tauri/Rust 音频核心），实现 bit-perfect 输出

## 七、已知限制

- 浏览器/Electron 的 Web Audio 走系统共享混音，**暂不支持 WASAPI 独占 / ASIO**（P4 解决）
- 音频文件以 Blob URL 加载，**刷新后需重新导入**（尚未接入本地库索引）
- 歌词自动匹配依赖同一批导入的文件（文件夹导入时生效）
- 首次实现聚焦"播放闭环"，尚未接入在线曲库/登录/云同步

---

## 八、验证记录

- **语法检查**：`id3.js / lrc.js / audio-engine.js / app.js / electron/main.js / electron/preload.js` 全部通过 `node --check`。
- **解析器单测**：LRC（元信息、多时间戳、毫秒、当前行索引）6 项；ID3v2.3（标题/歌手/专辑/年份 + 文件名回退）5 项，全部 PASS。
- **浏览器端到端**（无头 Chromium）：导入示例 → 1 首、时长 0:20 → 播放进度推进 → 7 行歌词高亮 → 10 段 EQ / 8 预设 → 0 异常。
- **Electron 端到端**（真实桌面窗口，`file://` + Blob）：导入、播放、歌词同步均正常，0 异常、0 控制台错误。
- **打包形态**：Electron 33.4.11 已安装并通过 `npm start` 启动，渲染层日志 `[Aurora] ready`。

---

*Aurora v0.1.0 · 基于公开资料调研与方案 A/D 融合实现*
