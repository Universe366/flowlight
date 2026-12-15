# 仓库地图（给人看的）

> 当前产品名：**流光 / Flowlight**。桌面端 0.241.0，插件 2.20.18。
> 先看这一页，再决定去读哪份文档，不要从 5 万行历史记录开始。

## 顶层目录

```
repo/
├─ README.md                用户向：功能、安装、快速开始
├─ CONTRIBUTING.md          贡献流程与测试命令
├─ PRIVACY.md / SECURITY.md 隐私与安全
├─ docs/                    跨端文档（维护、签名、仓库地图、截图）
├─ desktop/                 Windows 桌面端（Electron + React）
├─ shizi-extension/         Chrome/Edge MV3 插件（B 站侧边栏）
└─ verify/                  插件侧 Node 测试与打包脚本
```

已移除：根目录历史发布 zip（`bilibili-subtitle-assistant-v*.zip`、`edge-*.zip`）、
逐版本 `release-notes-v*.md`、`desktop/spike/` 一次性探针。发布产物只在 GitHub Releases。

## 桌面端

```
desktop/
├─ src/main/                主进程：窗口/标签/桥/库/AI/ASR/导入
├─ src/preload/             contextBridge API
├─ src/renderer/            React 界面
├─ src/shared/              跨进程类型、品牌、预设
├─ scripts/                 构建/同步/发布/冒烟
│  └─ mocks/                本地 AI/ASR/MCP mock 服务
├─ build/                   NSIS 脚本与图标
├─ docs/                    桌面端文档（见 docs/README.md）
└─ resources/               图标；extension/ 为构建时同步产物（不入库）
```

入口：`src/main/index.ts`；IPC 按域注册在 `src/main/ipc/`（`ipc.ts` 只做装配）；
数据层 `src/main/library.ts`；页面/字幕 `src/main/page.ts`、`tabs.ts`。

0.163 起新增的平台化子系统（细节见 `desktop/docs/PLATFORM.md`）：

| 模块 | 作用 |
|---|---|
| `src/main/extensions.ts` | 浏览器扩展宿主（目录/zip/crx） |
| `src/main/plugins.ts` | 应用插件宿主、市场、RPC |
| `src/main/zip.ts` | 内置 ZIP/CRX 读取器 |
| `src/main/agent.ts` | 本地 Agent HTTP + MCP |
| `src/shared/panels.ts` | 侧栏面板顺序/显隐 |

0.228 新增/拆分的维护入口：

| 模块 | 作用 |
|---|---|
| `src/main/memoAssets.ts` + `src/main/noteWeb.ts` | 笔记图片/附件校验、落盘与只读 `shizi-memo://` 协议；笔记侧栏内嵌网页 |
| `src/renderer/src/lib/memoMarkdown.ts` + `memoBlocks.ts` + `memoInline.tsx` + `memoDiagram.ts` + `memoCode.ts` | 笔记 Markdown 摘要/字数、块模型、行内 Markdown↔可编辑 HTML、Mermaid 流程图解析布局、代码块轻量高亮 |
| `src/renderer/src/components/MemoWysiwygEditor.tsx` + `MemoDiagramStudio.tsx` + `AgendaDateTimePicker.tsx` + `IslandWindow.tsx` + `main/island.ts` | 所见即所得块编辑器、流程图/思维导图工作室、任务日期面板、随身「灵动岛」独立窗口 |
| `src/renderer/src/lib/memoDiagramModel.ts` + `lib/agendaPicker.ts` | 思维导图解析/水平树布局与流程图草稿序列化；月历/时长换算 |
| `src/renderer/src/components/tools/color-card/` | 取色卡精确调整、工作色板、颜色史、收藏色板 |
| `src/renderer/src/lib/toolboxLayout.ts` | 小工具顺序/隐藏纯函数 |
| `src/main/transferHub.ts` | 中转站索引、副本目录指针、排序、局域网服务 |

## 插件

```
shizi-extension/
├─ src/background/          service worker、平台请求、更新检查
├─ src/content/             页面桥与内容脚本
├─ src/sidepanel/           侧边栏 UI 与设置
├─ src/shared/              常量、设置、存储
├─ icons/                   扩展图标
├─ vendor/ffmpeg/           FFmpeg.wasm（GPL，体积大但必须入库）
└─ docs/                    商店材料、历史开发记录
```

## 文档怎么选

| 想知道 | 读 |
|---|---|
| 刚接手 / AI 操作 | `AGENTS.md`、`HANDOFF.md` |
| 怎么安装/使用 | 根 `README.md`、`shizi-extension/README.md` |
| 桌面端怎么分层、有哪些坑 | `desktop/docs/ARCHITECTURE.md` |
| 平台化子系统（扩展/插件/市场/Agent） | `desktop/docs/PLATFORM.md` |
| 随身窗口 / 贴边 / 笔记（原便签）怎么改 | `desktop/docs/COMPANION.md` |
| 任务 / 倒计时 / 专注怎么改 | `desktop/docs/AGENDA.md` |
| 文件中转站怎么改 | `desktop/docs/TRANSFER-HUB.md` |
| 小工具 / 取色卡怎么改 | `desktop/docs/TOOLBOX.md`、`desktop/docs/COLOR-CARD.md` |
| 设置页 / 对话输入区怎么改 | `docs/UI-GUIDE.md` |
| 数据库表、迁移、备份 | `docs/DATA-MODEL.md` |
| 最近改了什么、怎么验收 | `desktop/docs/HARDENING.md` |
| 插件和桌面怎么通信 / 怎么对齐 | `desktop/docs/BRIDGE.md`、`docs/EXTENSION-DESKTOP-ALIGNMENT.md` |
| 写应用插件 / 装浏览器扩展 | `desktop/docs/PLUGINS.md` |
| 让外部 Agent 操作流光 | `desktop/docs/AGENT-API.md` |
| 插件与桌面目前还有哪些差异 | `docs/archive/EXTENSION-PARITY-0.162.md`（历史，仅追溯） |
| 出故障先看哪里 | `docs/TROUBLESHOOTING.md` |
| 插件重构历史计划 | `docs/archive/EXTENSION-REFACTOR-PLAN-0.162.md`（仅追溯） |
| 发布/更新/安装器 | `docs/MAINTAINERS.md` |
| 代码质量与重构建议 | `docs/QUALITY.md` |
| 品牌与路径迁移历史 | `desktop/docs/archive/REBRAND.md` |
| 旧功能矩阵 / 0.30.x 验收方案 | `desktop/docs/archive/`（历史，不代表现状） |
| 逐轮缺陷复盘 | `shizi-extension/docs/history/DEVELOPMENT-LOG.md`（开发记录） |

## 本地生成物

以下目录/文件都可以重新生成，不属于源码；`npm run clean` 会清掉它们：

| 路径 | 生成方式 | 说明 |
|---|---|---|
| `desktop/out/` | `npm run build` / `dev` | electron-vite 构建产物 |
| `desktop/release/` | `npm run pack` / CI | 安装包、win-unpacked、release-notes |
| `desktop/resources/extension/` | `sync:extension` | 打包用插件副本，开发期直接读 `shizi-extension/` |
| `desktop/resources/page-bridge.js`、`tray.png` | `sync:bridge` | 从插件源码复制 |
| `verify/build/` | `cd verify && node bundle.js` | jsdom 测试用的面板 IIFE |
| `shizi-extension/_metadata/` | Chrome 加载已解压扩展 | 规则集缓存 |

**保留**：`node_modules/`（依赖）、`desktop/resources/yt-dlp/`（构建缓存，删了下次会重新下载 23MB）。

日常整理：`cd desktop && npm run clean`。清理后重新 `npm run dev` / `npm run build` 即可恢复。
## 维护规则

1. **不提交发布产物**：zip/exe/latest.yml 由 CI 生成，根目录 `*.zip` 已被忽略。
2. **文档分“当前/历史”**：过期验收记录移到 `desktop/docs/archive/`，不要混在现行文档里。
3. **一次性探针不进主目录**：需要保留的 mock 放 `desktop/scripts/mocks/`，其余用完删除。
4. **品牌标识**：显示名「流光」；`appId=com.shizi.desktop`；仓库 `Universe366/flowlight`；
   扩展目录 `shizi-extension/`。旧 `bsub-desktop` 只允许出现在数据迁移兼容代码/文档中。
5. **改完跑**：`cd desktop && npm run typecheck && npm run lint && npm test && npm run smoke`；
   插件改完跑 `cd verify && node bundle.js && node panel-test.js`。
6. **GitHub Releases 资产由 CI 生成**；仓库从 `shizi` 更名为 `flowlight` 后，旧链接自动重定向；历史 tag 保留用于代码追溯。旧 `shizi` 只作为内部兼容标识（appId、数据目录、扩展目录与协议）保留。
7. **发布 tag 用桌面版本 `v0.160.x`**，不要再用 `v2.x`；后者会让 GitHub 按 semver 把旧插件版本当成 Latest，自动更新会读错。发布后确认 `/releases/latest` 指向桌面版本。
