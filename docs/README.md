# 文档索引

> 适用版本：桌面 0.228.0 / 插件 2.20.16。先读根目录 [AGENTS.md](../AGENTS.md) 与 [HANDOFF.md](../HANDOFF.md)。

## 当前文档

| 文档 | 用途 |
|---|---|
| [REPO-MAP.md](REPO-MAP.md) | 目录地图、文档选择、维护规则 |
| [UI-SYSTEM.md](UI-SYSTEM.md) | 设计变量、统一规则、设置 IA、侧栏/随身窗口与 2026-12 复核 |
| [AI-NATIVE.md](AI-NATIVE.md) | AI 原生浏览路线图：三层 AI、浏览器差距矩阵、Phase 1–4 |
| [BROWSER-FLOW.md](BROWSER-FLOW.md) | 浏览闭环规划与落地 |
| [../desktop/docs/COMPANION.md](../desktop/docs/COMPANION.md) | 随身窗口当前实现、头部高度契约、快捷键与标签生命周期 |
| [../desktop/docs/AGENDA.md](../desktop/docs/AGENDA.md) | 任务/倒计时/专注：数据模型、提醒、重复、子任务、退出助手、AI 解析 |
| [../desktop/docs/TRANSFER-HUB.md](../desktop/docs/TRANSFER-HUB.md) | 文件中转站：暂存、回收站、本机浏览、局域网与文件格式 |
| [../desktop/docs/TOOLBOX.md](../desktop/docs/TOOLBOX.md) | 小工具窗口：计算器、取色卡、随机类工具与自定义工具 |
| [../desktop/docs/COLOR-CARD.md](../desktop/docs/COLOR-CARD.md) | 取色卡：颜色空间、配色、渐变、对比度、ASE/GPL/CSS 迁移 |
| [UI-GUIDE.md](UI-GUIDE.md) | 起始页 / 对话 / 成片 / 浏览器的界面结构与改动入口（旧版起始页段落已标历史） |
| [DATA-MODEL.md](DATA-MODEL.md) | SQLite 表、迁移、备份与恢复 |
| [QUALITY.md](QUALITY.md) | 当前测试基线、技术债与拆分顺序 |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | 桌面/插件/桥/字幕/AI/ASR/更新/发布的故障排查 |
| [MAINTAINERS.md](MAINTAINERS.md) | 发布、签名、版本与 Release 检查 |
| [SIGNING.md](SIGNING.md) | Windows 签名与安装包说明 |
| [../desktop/docs/ARCHITECTURE.md](../desktop/docs/ARCHITECTURE.md) | 桌面端模块边界与数据流 |
| [../desktop/docs/SUMMARY-FLOW.md](../desktop/docs/SUMMARY-FLOW.md) | 字幕总结全流程 |
| [../desktop/docs/BRIDGE.md](../desktop/docs/BRIDGE.md) | 插件 ↔ 桌面桥协议 |
| [../desktop/docs/PLATFORM.md](../desktop/docs/PLATFORM.md) | 平台化子系统（扩展/插件/市场/Agent） |
| [../desktop/docs/PLUGINS.md](../desktop/docs/PLUGINS.md) | 应用插件与浏览器扩展 |
| [../desktop/docs/AGENT-API.md](../desktop/docs/AGENT-API.md) | 本地 Agent HTTP/MCP |
| [EXTENSION-DESKTOP-ALIGNMENT.md](EXTENSION-DESKTOP-ALIGNMENT.md) | 插件与桌面端对齐：连接/数据/能力三层 |
| [../desktop/docs/PLATFORMS.md](../desktop/docs/PLATFORMS.md) | AI / 检索 / ASR 平台目录 |

## 历史归档

只用于追溯，不代表当前实现：

- [archive/](archive/)：旧验收、UI 审计、品牌迁移记录
- [archive/BROWSER-CLEANUP-0.165.md](archive/BROWSER-CLEANUP-0.165.md)、[archive/BROWSER-ROADMAP-0.174.md](archive/BROWSER-ROADMAP-0.174.md)：旧浏览器清理/路线图
- [archive/EXTENSION-PARITY-0.162.md](archive/EXTENSION-PARITY-0.162.md)、[archive/EXTENSION-REFACTOR-PLAN-0.162.md](archive/EXTENSION-REFACTOR-PLAN-0.162.md)：旧插件对齐/重构计划
- [../desktop/docs/archive/](../desktop/docs/archive/)：0.30.x 验收、PARITY、REBRAND

## 本地工作区（不进 Git）

仓库外层通常还有：

- `tools/`：CDP 验证脚本，见 `../tools/README.md`
- `artifacts/`：截图与审计 JSON，见 `../artifacts/README.md`

这些内容不要提交到仓库。可重新生成的产物由 `npm run clean` 统一清理：

```bash
cd repo/desktop
npm run clean
```

会清掉 `out/`、`release/`、`resources/extension/`、`resources/page-bridge.js`、`resources/tray.png`、`verify/build/` 和 `shizi-extension/_metadata/`。`node_modules/` 与 `resources/yt-dlp/` 保留；前者删了要 `npm ci`，后者删了下次构建会重新下载 23MB。

## 文档维护约定

1. 当前文档只写“现在怎么做”；过期内容移到 `docs/archive/` 或 `desktop/docs/archive/`。
2. 版本号、测试数、分组数必须和代码一致；改完至少更新 HANDOFF、QUALITY、README。
3. 不提交安装包、截图、探针、日志和真实用户数据。
4. 新增 Markdown 相对链接后，跑一次链接检查；不要留死链。
