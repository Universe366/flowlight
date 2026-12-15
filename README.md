# 流光 / Flowlight

<div align="center">
  <img src="docs/banner.png" alt="流光 Flowlight" width="100%" />
  <p><b>随身优先的本地 AI 浏览器与笔记工作台。</b></p>
  <p>浏览、字幕、AI 对话、笔记、白板、任务与文件中转站，收进一个 Windows 桌面端。</p>
  <p>插件只是入口之一；日常从「随身窗口」开始，主窗口负责资料库、设置和深度编辑。</p>
</div>

<p align="center">
  <a href="https://github.com/Universe366/flowlight/releases"><img src="https://img.shields.io/github/v/release/Universe366/flowlight?sort=semver&display_name=tag" alt="Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Universe366/flowlight" alt="License" /></a>
  <img src="https://img.shields.io/badge/Windows-Desktop-0078D7" alt="Windows Desktop" />
  <img src="https://img.shields.io/badge/Electron-45-47848F" alt="Electron 45" />
  <img src="https://img.shields.io/badge/React-19-61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/SQLite-local-003B57" alt="SQLite" />
  <img src="https://img.shields.io/badge/Manifest-V3-4285F4" alt="Manifest V3" />
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#核心能力">核心能力</a> ·
  <a href="#界面预览">界面</a> ·
  <a href="#浏览器插件">插件</a> ·
  <a href="#开发与测试">开发</a> ·
  <a href="#仓库导航维护者">维护者导航</a> ·
  <a href="https://github.com/Universe366/flowlight/releases">下载</a>
</p>

> 非官方项目，与哔哩哔哩无关联。自有代码 MIT；内置 FFmpeg core 按 GPL 分发，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

当前版本：**桌面 0.243.0 / 插件 2.20.18**。

## 为什么做这个

现在的内容工作大多发生在浏览器、视频字幕、AI 对话、笔记和临时文件之间。流光把它们放进同一个本机工作台：

- **随身窗口是日常主入口**：浏览器、任务/倒计时/专注、笔记、白板、中转站和灵动岛随时呼出；主窗口负责资料库、设置、批量任务、插件与深度编辑；
- **浏览器即工作区**：通用浏览器内核、垂直标签、标签组、起始页、下载、侧栏固定网页，并针对 B 站做了字幕适配；
- **内容能留下来**：字幕和网页可以转写、总结、对话，再保存为笔记、白板或任务；对象链接可以在窗口之间跳转；
- **资料不乱跑**：安装版数据默认在安装目录的 `data` 下，可整体迁移/备份；API Key 用 Windows DPAPI 加密，核心数据不上传。

## 快速开始

### 桌面端（推荐）

1. 从 [Releases](https://github.com/Universe366/flowlight/releases) 下载：
   - 界面安装版 `flowlight-installer-0.243.0.exe`（浅色玻璃安装器，自动识别旧安装位置；自动更新也使用它）
   - 内层安装包 `liuguang-setup-0.243.0.exe`
   - 绿色版 `liuguang-0.243.0-win-x64-green.zip`
2. 安装后默认进入随身窗口；需要完整设置时，点随身窗口顶部的齿轮打开主窗口设置页。
3. 打开设置 → AI 与模型：选择平台、填写 Base URL、模型和 API Key，点「测试连接」。
4. 在浏览器里打开视频/网页，用侧栏抓字幕、总结、对话；没有字幕就点「转写」。

> 安装包未签名，Windows SmartScreen 会提示，这是已知状态。

### 浏览器插件

1. 下载 `liuguang-extension-v2.20.18.zip` 并解压。
2. Chrome / Edge 打开 `chrome://extensions`，开启「开发者模式」→「加载已解压的扩展程序」。
3. 打开 B 站视频，右侧出现「流光」面板；设置都可以在侧边栏完成。

### 插件 + 桌面一起用

- 插件会自动发现本机桌面端；
- 首次连接可选择「以桌面端为准」或「以插件端为准」；
- 设置、API Key、历史库、对话可双向迁移；
- 桌面在线时默认优先用桌面执行，失败回退插件本地；
- 也可在设置里选择「仅插件」或「优先桌面」。

## 核心能力

### 随身入口：随身窗口 / 灵动岛 / 任务

- 灵动岛：浅色液态玻璃小窗，折叠显示时间/日期/最近倒计时，展开看倒计时、专注、任务，点击直接跳转；
- 随身窗口：浏览器、聊天、笔记、白板、任务/专注、中转站等视图可从顶部切换，支持拖动排序、右键隐藏，隐藏后可在视图菜单恢复；
- 任务 / 倒计时 / 专注：分组、标签、多层子任务、每月/每 N 天重复、自定义计时器/番茄钟、7 天统计与退出后提醒；
- 笔记：SQLite 持久化，所见即所得块编辑器，支持标题、列表、待办、表格、代码块、KaTeX、分栏、图片和文件附件；内置图表工作室（流程图 / 思维导图）、AI 助手、联网资料搜索与大纲；
- 白板：无限画布、文字/便签/图形/连线/图片，支持导出 JSON/SVG/PNG；
- 跨窗口对象链接：`shizi://memo/<id>`、`shizi://whiteboard/<id>`、`shizi://transfer/<id>` 等可在笔记和窗口之间打开对应内容。

### 浏览器与资料收集

- 多标签内置浏览器、垂直标签栏、标签组、会话恢复、阅读模式、收藏与历史；
- 地址栏搜索、起始页（快捷方式 + 侧栏网页）、网页倍速、画中画、弹幕与评论、深色模式、缩放；
- 侧栏固定网页（DeepSeek / 豆包 / Kimi / 通义 / ChatGPT 等）与独立登录分区；
- 地址栏工具栏按钮可拖动排序、右键隐藏，隐藏后进入「更多」菜单并可恢复；
- 文件中转站：拖入/粘贴/截图暂存、回收站、资源管理器式列表、多选、局域网二维码与文件夹打包下载；下载完成后默认自动加入中转站（可关闭）；条目可发送到笔记/白板；
- 有下载、历史、标签与会话恢复等浏览器基础设施，详见 [desktop/docs/ARCHITECTURE.md](desktop/docs/ARCHITECTURE.md)。

### 字幕、转写与 AI

| 能力 | 说明 |
|---|---|
| 字幕抓取 | B 站 WBI 签名接口优先；身份校验；身份不符时宁可无字幕 |
| 选轨 | WBI > 播放器 > 初始/嗅探；当前/中文优先、人工轨优先；按视频记住手动选轨 |
| 多语言 | 多轨切换；翻译保留原文，支持原文 / 译文 / 双语 |
| 跟随播放 | 逐句高亮、自动滚动；拖动进度条后重新定位 |
| 语音转录 | 在线 ASR 或桌面本地 whisper.cpp |
| 字幕编辑 | 导入 SRT / VTT / JSON；规则断句；AI 优化/校对；替换规则；6 格式 × 4 模板导出 |
| 视频与网页 | 本地视频工作台、通用网页视频（yt-dlp 提取音频）、YouTube/B 站等 |
| 模型平台 | 35+ AI 平台预设；OpenAI 兼容、Anthropic、Gemini 原生、Azure OpenAI、Ollama、LM Studio 等 |
| 按功能选模型 | 总结/对话/翻译/校对/章节/文字识别可分别指定平台与模型 |
| 总结与对话 | 流式 Markdown、思考过程、引用、KaTeX、参考网址、工具调用、MCP 与 Skills；可保存为笔记 |
| 检索与 OCR | 多搜索服务；Windows OCR / PaddleOCR / 视觉大模型；TTS、听写 |

### 小工具与桌面增强

- 小工具窗口：计算器、取色卡、随机/骰子/硬币、密码、文本、二维码、时间等，工具入口为单行可滚动工具条；支持拖动排序和显示/隐藏（管理模式）；
- 取色卡：HEX/RGB/HSL/HSB/CMYK/LAB、六种配色、渐变、WCAG 对比度、图片主色提取，支持 ASE/GPL/CSS/JSON/HEX 迁移；
- 桌面宠物、快捷取词、全局截图/OCR、文件转换、快捷轮盘与系统托盘入口；
- 可扩展：应用插件（面板/命令 + 市场索引，`shizi-plugin://` 隔离 iframe）、Chrome/Edge 扩展、Chrome MV3 插件、本地 Agent 接口（HTTP + MCP，默认只读、写操作逐次确认）。

### 插件端

- 五个入口：**字幕 / 总结 / 对话 / 库 / 设置**；
- 设置 8 个顶层分组；共享设置与桌面端双向迁移；
- 库页可查看桌面库、回写总结/笔记/标签/合集；
- 对话页支持当前视频对话与历史会话预览；
- 独立运行也使用新总结流程，不依赖桌面端。

## 界面预览

<table>
  <tr>
    <td width="62%"><img src="docs/screenshots/desktop-main.png" alt="桌面端主界面" /></td>
    <td width="38%"><img src="docs/screenshots/settings-page.png" alt="设置页" /></td>
  </tr>
  <tr>
    <td align="center">桌面端：侧栏字幕 / 总结 / 对话 + 内置浏览器</td>
    <td align="center">设置页：修改自动保存，关闭前会先写入</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/start-page.png" alt="起始页" /></td>
    <td><img src="docs/screenshots/companion-window.png" alt="随身窗口" /></td>
  </tr>
  <tr>
    <td align="center">起始页：搜索优先，侧栏网页与检索入口</td>
    <td align="center">随身窗口：网址、搜索、快捷入口</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/companion-agenda.png" alt="任务与子任务" /></td>
    <td><img src="docs/screenshots/companion-focus.png" alt="专注" /></td>
  </tr>
  <tr>
    <td align="center">任务：分组、标签、多层子任务</td>
    <td align="center">专注：计时器 / 番茄钟</td>
  </tr>
</table>

插件侧边栏保持独立入口（字幕 / 总结 / 对话 / 库 / 设置），与桌面端共享总结 core 和迁移格式。

## 插件说明：实现与限制

插件源代码在 [`shizi-extension/`](shizi-extension/)，目录名与 `shizi` 内部标识是历史兼容项，不影响对外品牌「流光 / Flowlight」。

已知限制：

- 浏览器扩展不能运行本地 `stdio` MCP；
- 插件与桌面视觉布局未逐像素一致；
- 插件 AI 平台不保存桌面 DPAPI 加密的 Key，迁移时按用户选择复制。

更细的差异与验收项见 [docs/EXTENSION-DESKTOP-ALIGNMENT.md](docs/EXTENSION-DESKTOP-ALIGNMENT.md)。

## 开发与测试

```bash
# 桌面端
cd desktop
npm ci
unset ELECTRON_RUN_AS_NODE   # Windows 本机若为 1，必须先清掉
npm run dev
npm run check                # typecheck + lint + 单测
npm run verify               # check + 真实 Electron 冒烟
npm run pack                 # build + 同步插件 + NSIS（不发布）
npm run build:installer-ui   # 自绘浅色玻璃安装器（embed 内层 NSIS）
```

```bash
# 插件
cd verify
npm ci
node bundle.js
node panel-test.js
node browser-smoke-test.js   # 需要本机 Edge/Chrome + 网络
```

环境：Node 24.x（`node:sqlite` 需要 22+）。

当前基线：

- 桌面：230 个测试文件 / 1243 个用例（1 跳过）；冒烟 E2E 20/20；
- 插件：panel-test 478 项；真实浏览器冒烟 13 项；
- 发布：tag 触发 GitHub Actions，构建界面安装器、标准安装版、绿色版与插件 zip；
- 安装版默认数据目录：`<安装目录>\data`；默认安装位置：`%LOCALAPPDATA%\Programs\Flowlight`。

## 仓库导航（维护者）

第一次接手，先读：

1. [AGENTS.md](AGENTS.md)：仓库边界、硬约束、完成标准与发布纪律；
2. [HANDOFF.md](HANDOFF.md)：当前状态、最近改动、已知风险；
3. [docs/REPO-MAP.md](docs/REPO-MAP.md)：目录地图与文档选择；
4. [docs/QUALITY.md](docs/QUALITY.md)：测试基线与技术债；
5. [docs/README.md](docs/README.md)：全部文档索引。

常用入口：

| 想知道 | 读 |
|---|---|
| 桌面端分层与坑 | [desktop/docs/ARCHITECTURE.md](desktop/docs/ARCHITECTURE.md) |
| 随身窗口 / 灵动岛 / 笔记 | [desktop/docs/COMPANION.md](desktop/docs/COMPANION.md) |
| 任务 / 倒计时 / 专注 | [desktop/docs/AGENDA.md](desktop/docs/AGENDA.md) |
| 文件中转站 | [desktop/docs/TRANSFER-HUB.md](desktop/docs/TRANSFER-HUB.md) |
| 小工具 / 取色卡 | [desktop/docs/TOOLBOX.md](desktop/docs/TOOLBOX.md)、[desktop/docs/COLOR-CARD.md](desktop/docs/COLOR-CARD.md) |
| 设置页 / 对话输入区 | [docs/UI-GUIDE.md](docs/UI-GUIDE.md)、[docs/UI-SYSTEM.md](docs/UI-SYSTEM.md) |
| 数据库表、迁移与备份 | [docs/DATA-MODEL.md](docs/DATA-MODEL.md) |
| 插件 ↔ 桌面通信 | [desktop/docs/BRIDGE.md](desktop/docs/BRIDGE.md) |
| 平台化子系统 / 插件 / Agent | [desktop/docs/PLATFORM.md](desktop/docs/PLATFORM.md)、[desktop/docs/PLUGINS.md](desktop/docs/PLUGINS.md)、[desktop/docs/AGENT-API.md](desktop/docs/AGENT-API.md) |
| 发布 / 签名 / 更新 | [docs/MAINTAINERS.md](docs/MAINTAINERS.md)、[docs/SIGNING.md](docs/SIGNING.md) |
| 故障排查 | [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) |

## 架构

```
desktop/
├─ src/main/        Electron 主进程：窗口/标签/浏览器/桥/资料库/AI/ASR/OCR/TTS/MCP
├─ src/preload/     contextBridge API（window.bsub）
├─ src/renderer/    React：主窗口、随身窗口、白板、中转站、小工具等
├─ src/shared/      跨进程类型、品牌、预设、共享 core
├─ scripts/         构建、同步、发布、安装器/卸载器 UI、冒烟
├─ build/           NSIS 脚本与图标
└─ docs/            架构、桥协议、平台说明、模块文档

shizi-extension/     Chrome/Edge MV3 插件（目录名为历史兼容）
├─ src/background/   service worker：RPC、平台调用、更新检查
├─ src/content/      page-bridge（MAIN）+ content（ISOLATED）
├─ src/sidepanel/    面板 UI 与业务逻辑
├─ src/shared/       设置、常量、Release 解析
└─ vendor/           FFmpeg.wasm、KaTeX
```

- `main` 不 import `renderer`；渲染层只能通过 `preload` 暴露的 `window.bsub` 调主进程；
- 新增 IPC 放 `src/main/ipc/<domain>.ts`，`ipc.ts` 只保留注册入口；
- 数据库改动走 `src/main/migrations.ts`，用 `PRAGMA user_version` 顺序迁移；
- 字幕只信 WBI 签名接口，详细原因见 [desktop/docs/ARCHITECTURE.md](desktop/docs/ARCHITECTURE.md)。

## 隐私

- API Key 在桌面端用 Windows DPAPI 加密后保存在本机；插件端按浏览器存储能力保存，迁移需用户确认；
- 字幕、总结、对话、笔记、用量默认在本机，不上传；
- 只有主动触发总结/对话/检索/embedding 时，才会把相应文本发给你配置的服务商；
- 网页文本一律按不可信资料处理，不执行页面里的指令。
详见 [PRIVACY.md](PRIVACY.md)。

## 版本

- 桌面端：**0.243.0**（2026-12-16）
- 插件：**2.20.18**
- 变更记录：[desktop/CHANGELOG.md](desktop/CHANGELOG.md)、[shizi-extension/CHANGELOG.md](shizi-extension/CHANGELOG.md)

## License

自有代码 MIT，见 [LICENSE](LICENSE)。FFmpeg.wasm、KaTeX 等第三方组件按各自许可证分发，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
