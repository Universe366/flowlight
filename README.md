# 流光 / Shizi

<div align="center">
  <img src="docs/banner.png" alt="流光" width="100%" />
  <p><b>B 站字幕 → 语音转录 → AI 笔记 → 本地库。</b></p>
  <p>浏览器插件 + Windows 桌面端；本地优先，数据留在自己电脑。</p>
</div>

<p align="center">
  <a href="https://github.com/Universe366/shizi/releases"><img src="https://img.shields.io/github/v/release/Universe366/shizi?sort=semver&display_name=tag" alt="Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Universe366/shizi" alt="License" /></a>
  <img src="https://img.shields.io/badge/Windows-Desktop-0078D7" alt="Windows Desktop" />
  <img src="https://img.shields.io/badge/Electron-45-47848F" alt="Electron 45" />
  <img src="https://img.shields.io/badge/React-19-61DAFB" alt="React 19" />
  <img src="https://img.shields.io/badge/SQLite-local-003B57" alt="SQLite" />
  <img src="https://img.shields.io/badge/Manifest-V3-4285F4" alt="Manifest V3" />
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#功能">功能</a> ·
  <a href="#界面预览">界面</a> ·
  <a href="#插件与桌面端">插件与桌面</a> ·
  <a href="#开发与测试">开发</a> ·
  <a href="#架构">架构</a> ·
  <a href="#隐私">隐私</a> ·
  <a href="https://github.com/Universe366/shizi/releases">下载</a>
</p>

> 非官方项目，与哔哩哔哩无关联。自有代码 MIT；内置 FFmpeg core 按 GPL 分发，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

当前版本：**桌面 0.241.0 / 插件 2.20.18**。

## 为什么做这个

B 站视频的字幕、音轨、评论和简介散在不同接口里，想整理成一份能用的笔记通常要来回切换工具。流光把它们收进一个地方：

- 有官方字幕就直接抓，没有就**语音转录**；
- 转写后可以 AI 校对、翻译、断句、生成章节和总结；
- 总结、对话、笔记、字幕进入**本地库**，可以搜索、追问、导出；
- 需要外部信息时，总结会按需联网检索，并把参考网址列出来。

## 快速开始

### 桌面端（推荐）

1. 从 [Releases](https://github.com/Universe366/shizi/releases) 下载：
   - 界面安装版 `flowlight-installer-0.241.0.exe`
   - 标准安装版 `liuguang-setup-0.241.0.exe`
   - 绿色版 `liuguang-0.241.0-win-x64-green.zip`
2. 打开「设置 → AI 与模型」：选择平台、填写 Base URL、模型和 API Key，点「测试连接」。
3. 打开 B 站视频，在侧栏抓字幕、总结、对话；没有字幕就点「转写」。

> 安装包未签名，Windows SmartScreen 会提示，这是已知状态。

### 浏览器插件

1. 下载 `liuguang-extension-v2.20.18.zip` 并解压。
2. Chrome / Edge 打开 `chrome://extensions`，开启「开发者模式」→「加载已解压的扩展程序」。
3. 打开 B 站视频，右侧出现「流光」面板；设置都在侧边栏完成。

### 插件 + 桌面一起用

- 插件会自动发现本机桌面端；
- 首次连接可选择「以桌面端为准」或「以插件端为准」；
- 设置、API Key、历史库、对话可双向迁移；
- 桌面在线时默认优先用桌面执行，失败回退插件本地；
- 也可在设置里选择「仅插件」或「优先桌面」。

## 功能

### 字幕与播放

| 能力 | 说明 |
|---|---|
| 字幕抓取 | WBI 签名接口优先；身份校验（bvid / cid / signature）；身份不符时宁可无字幕 |
| 选轨 | WBI > 播放器 > 初始/嗅探；当前/中文优先、人工轨优先；按视频记住手动选轨 |
| 多语言 | 多轨切换；翻译保留原文，支持原文 / 译文 / 双语 |
| 跟随播放 | 逐句高亮、自动滚动；拖动进度条后会重新定位 |
| 语音转录 | 在线 ASR，或连接桌面时使用本地 whisper.cpp |
| 字幕编辑 | 导入 SRT / VTT / JSON；规则断句；AI 优化/校对；替换规则 |
| 导出 | SRT / VTT / ASS / TXT / Markdown / JSON；6 格式 × 4 模板 |

### AI 与总结

| 能力 | 说明 |
|---|---|
| 模型平台 | 35 个 AI 平台预设；OpenAI 兼容、Anthropic、Gemini 原生、Azure OpenAI、Ollama、LM Studio |
| 按功能选模型 | 总结/对话/翻译/校对/章节/文字识别可在各自设置里单独指定平台与模型，留空跟随 AI 平台 |
| 侧栏网页 | 侧栏可直接打开 DeepSeek / 豆包 / Kimi / 通义 / ChatGPT，支持自定义添加；独立登录分区、不活跃休眠 |
| 本地视频 | 标签栏打开本地视频，在浏览器区播放并带字幕悬浮层；自动入库，侧栏照常转写/总结；仅支持 mp4/webm 等可直接播放格式 |
| 通用网页视频 | 抖音 / YouTube / 其他带视频的页面可被侧栏识别，用随包内置的 yt-dlp 提取音频转写并总结 |
| 总结 | 与桌面端共享提示词/格式规则/术语表；官方分段优先；对话式联网工具循环 |
| 总结展示 | 流式 Markdown、思考过程折叠、[n] 引用、KaTeX 公式、参考网址、失败重试 |
| 对话 | 基于字幕/页面提问；工具调用；上下文压缩；对话历史 |
| 检索 | DeepSeek / 腾讯云元宝 / Tavily / 博查 / Serper / 智谱 / 秘塔 / 千帆 / Brave / Exa / Firecrawl / Querit / Jina / SearXNG |
| MCP | HTTP / SSE；工具审批（不询问 / 写操作前 / 每次）；工具循环 |
| Skills | SKILL.md 单文件 / 文件夹 / 链接导入；指令型技能 |
| 图片生成 | OpenAI 兼容（OpenAI / 硅基流动 / LocalAI）、本地 SD WebUI、本地 ComfyUI 工作流 |
| 文字识别 | Windows OCR / PaddleOCR / 视觉大模型 |

### 桌面端

- 多标签内置浏览器、垂直标签栏、标签组、会话恢复、阅读模式、收藏与历史；
- 地址栏搜索、起始页、网页倍速、画中画、弹幕与评论、主窗口一键置顶；
- 桌面宠物、快捷轮盘、全局截图/OCR、文件转换；
- 随身窗口任务 / 倒计时 / 专注：规则 + AI 自然语言快速添加、每月/每 N 天重复、多层子任务、分组标签、搜索、可自定义计时器/番茄钟、7 天统计与退出后提醒；起始页只保留待办小部件，番茄钟统一到随身窗口；
- 随身笔记（原便签）：SQLite 持久化，文档库式列表（搜索 / 置顶筛选 / 分组行，不再用彩色便签卡片）；所见即所得块编辑器直接编辑标题、列表、待办、表格、代码块、KaTeX 公式、分栏、图片与文件附件；内置图表工作室，用表单/树形编辑方式画流程图与思维导图并实时预览；侧栏与正文同色，AI 助手支持当前笔记/选区/引用其他笔记/资料页上下文、选区快捷操作、替换选区、重新生成、模型与深思开关，另有联网资料搜索、内嵌网页与大纲；窄窗口打开助手时整页替换正文，不再遮挡挤压；
- 随身任务/倒计时：倒计时默认按「天/小时/分钟」设置时长并预览目标时间；任务与指定时间共用自定义月历 + 小时/分钟面板，提供今天/明天/下周一等快捷日期；
- 随身「灵动岛」：一个悬在随身窗口上方的置顶透明小窗，折叠显示时间/日期/最近倒计时，展开看倒计时、专注、当前/下一项任务，点击直接跳到对应分段；不占用随身窗口的布局高度；
- 文件中转站：拖入/粘贴/截图暂存、回收站、资源管理器式列表、多选、局域网二维码与文件夹打包下载；
- 小工具取色卡：HEX/RGB/HSL/HSB/CMYK/LAB、六种配色、渐变、WCAG 对比度、图片主色提取，支持 ASE/GPL/CSS/JSON/HEX 迁移；
- **可扩展**：应用插件（面板/命令 + 市场索引，`shizi-plugin://` 隔离 iframe）、Chrome/Edge 扩展（目录 / zip / crx、MV3）、
  侧栏面板可自定义顺序/显隐、网页深色模式、本地 Agent 接口（HTTP + MCP，默认只读、写操作逐次确认）；
- 本地 SQLite：`library.db`、`chat.db`、`usage.db`；
- 一键备份/恢复，数据目录可迁移。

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
    <td align="center">设置页：14 个任务页，修改自动保存</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/start-page.png" alt="起始页" /></td>
    <td><img src="docs/screenshots/companion-window.png" alt="随身窗口" /></td>
  </tr>
  <tr>
    <td align="center">起始页：搜索优先，检索标签与书签</td>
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

插件侧边栏仍保持独立入口（字幕 / 总结 / 对话 / 库 / 设置），与桌面端共享总结 core 和迁移格式；插件面板不再重复贴旧版截图，安装方式见下方步骤。

## 插件与桌面端

| 项 | 插件 | 桌面 |
|---|---|---|
| 独立运行 | 是 | 是 |
| 总结新流程 | 共享 core | 共享 core |
| 执行宿主 | 本地 / 桌面 | 本地 |
| 设置主端 | 可选 | 可选 |
| 迁移 | 设置 + 历史库 + 对话 | 同 |
| MCP | HTTP / SSE | HTTP / SSE / stdio |
| UI | 顶部五入口 | 侧边栏 |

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
npm run pack                 # 构建 + 同步插件 + NSIS（不发布）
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

- 桌面：199 个测试文件 / 1088 个用例（1 跳过）；冒烟 E2E 20/20；
- 插件：panel-test 478 项；真实浏览器冒烟 13 项；
- 发布：tag 触发 GitHub Actions，构建安装版、绿色版与插件 zip。

## 架构

```
desktop/
├─ src/main/        Electron 主进程：窗口/标签/桥/库/AI/ASR/OCR/TTS/MCP
├─ src/preload/     contextBridge API（window.bsub）
├─ src/renderer/    React：Sidebar / Subtitles / Summary / Chat / Library / Settings
├─ src/shared/      跨进程类型、品牌、预设、共享 core
├─ scripts/         构建、同步、发布、冒烟；mocks/ 下为本地 AI/ASR/MCP mock
└─ docs/            架构、桥协议、平台说明、加固记录

shizi-extension/
├─ src/background/  service worker：RPC、平台调用、MCP、工具循环
├─ src/content/     page-bridge（MAIN）+ content（ISOLATED）
├─ src/sidepanel/   面板 UI 与业务逻辑
├─ src/shared/      设置、常量、共享 core 生成物
└─ vendor/          FFmpeg.wasm、KaTeX
```

- `main` 不 import `renderer`；渲染层只能通过 `preload` 暴露的 `window.bsub` 调主进程。
- 新增 IPC 放 `src/main/ipc/<domain>.ts`，`ipc.ts` 只保留注册入口。
- 数据库改动走 `src/main/migrations.ts`，用 `PRAGMA user_version` 顺序迁移。
- 字幕只信 WBI 签名接口，详细原因见 [desktop/docs/ARCHITECTURE.md](desktop/docs/ARCHITECTURE.md)。

更多文档：

| 想知道 | 读 |
|---|---|
| AI / 维护者接手 | [AGENTS.md](AGENTS.md)、[HANDOFF.md](HANDOFF.md) |
| 桌面端分层与坑 | [desktop/docs/ARCHITECTURE.md](desktop/docs/ARCHITECTURE.md) |
| 设置页 / 对话输入区 | [docs/UI-GUIDE.md](docs/UI-GUIDE.md) |
| 数据库表、迁移与备份 | [docs/DATA-MODEL.md](docs/DATA-MODEL.md) |
| 插件 ↔ 桌面通信 | [desktop/docs/BRIDGE.md](desktop/docs/BRIDGE.md) |
| 平台化子系统总图 | [desktop/docs/PLATFORM.md](desktop/docs/PLATFORM.md) |
| 写应用插件 / 浏览器扩展 | [desktop/docs/PLUGINS.md](desktop/docs/PLUGINS.md) |
| 开放给外部 Agent | [desktop/docs/AGENT-API.md](desktop/docs/AGENT-API.md) |
| UI 系统 / 设置 IA / 侧栏与随身窗口 | [docs/UI-SYSTEM.md](docs/UI-SYSTEM.md) |
| 随身窗口 / 便签 / 贴边 | [desktop/docs/COMPANION.md](desktop/docs/COMPANION.md) |
| 文件中转站 | [desktop/docs/TRANSFER-HUB.md](desktop/docs/TRANSFER-HUB.md) |
| 小工具 / 取色卡与迁移 | [desktop/docs/TOOLBOX.md](desktop/docs/TOOLBOX.md)、[desktop/docs/COLOR-CARD.md](desktop/docs/COLOR-CARD.md) |
| 插件与桌面架构 | [docs/EXTENSION-DESKTOP-ALIGNMENT.md](docs/EXTENSION-DESKTOP-ALIGNMENT.md) |
| 旧插件差异 / 重构计划 | [docs/archive/](docs/archive/)（仅追溯） |
| 发布 / 签名 / 更新 | [docs/MAINTAINERS.md](docs/MAINTAINERS.md) |
| 质量基线与重构顺序 | [docs/QUALITY.md](docs/QUALITY.md) |
| 遇到故障 / 更新失败 | [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) |
| 全部文档索引 / 历史归档 | [docs/README.md](docs/README.md) |

## 隐私

- API Key 在桌面端用 Windows DPAPI 加密后保存在本机；插件端按浏览器存储能力保存，迁移需用户确认。
- 字幕、总结、对话、笔记、用量默认在本机，不上传。
- 只有主动触发总结/对话/检索/embedding 时，才会把相应文本发给你配置的服务商。
- 网页文本一律按不可信资料处理，不执行页面里的指令。

## 版本

- 桌面端：**0.241.0**（2026-12-16）
- 插件：**2.20.18**
- 变更记录：[desktop/CHANGELOG.md](desktop/CHANGELOG.md)、[shizi-extension/CHANGELOG.md](shizi-extension/CHANGELOG.md)

## License

自有代码 MIT，见 [LICENSE](LICENSE)。FFmpeg.wasm、KaTeX 等第三方组件按各自许可证分发，见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
