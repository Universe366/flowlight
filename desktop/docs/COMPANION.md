# 随身窗口（Companion）

> 适用版本：桌面 0.233.0+。随身窗口是浏览器与对话的日常入口；主窗口只负责资料库、设置与插件。
> 改这一块之前先读本文和 [ARCHITECTURE.md](ARCHITECTURE.md) 第 13.21 / 13.22 节；
> 任务 / 倒计时 / 专注的数据与提醒细节见 [AGENDA.md](AGENDA.md)。

## 1. 角色

- 随身窗口 = 轻量浏览器（多标签、地址栏、查找、倍速、缩放）+ 对话 + 任务 + 笔记 + 白板 + 中转站 + 小工具；贴边收起后只留 6px 细边。
- 贴边支持上下左右四边；贴边可见时仍可拖动改大小，拖离停靠边会自动取消贴边并保留当前位置。
- 随身窗口、侧栏网页与主窗口标签页共用默认 session：同一站点登录一次即可通用（升级后旧侧栏分区需要重登一次）。
- 关闭按钮 = 收进细边，不销毁窗口；只有设置里关掉「贴边收起」才会真正关闭。
- 主窗口仍由托盘 / 随身窗口「更多」菜单进入，用于资料库、设置、插件与批量任务。

## 2. 模块

| 文件 | 职责 |
|---|---|
| `main/companion.ts` | 窗口生命周期、对话/网页投递、贴边/置顶/会话状态联动 |
| `main/companionTabs.ts` | 多标签、地址栏数据、查找、倍速/缩放、音频/静音、休眠、拖动排序 |
| `main/companionSession.ts` | `userData/companion-session.json`：标签 URL 与活动下标 |
| `main/companionDock.ts` + `companionDockMath.ts` | 四边贴边、细边命中、动画、自动收起、贴边改尺寸/拖离取消 |
| `main/mainWindowShow.ts` | 主窗口按需加载与动作排队 |
| `main/library/agenda.ts` + `main/ipc/agenda.ts` + `main/agendaNotifier.ts` | 任务 / 倒计时 / 子任务 / 统计数据、IPC 与到点通知 |
| `main/library/focus.ts` + `main/ipc/focus.ts` | 计时器 / 番茄钟单例状态、专注记录与到点切换 |
| `main/agendaMigration.ts` | 桌宠旧待办一次性合并进任务 |
| `main/quitReminders.ts` | 完全退出后派生的无窗口提醒助手（按时间弹通知） |
| `main/agendaAi.ts` + `shared/agendaAiParse.ts` | 规则解析失败时用已配置 AI 理解一句话并校验 JSON |
| `renderer/src/CompanionWindow.tsx` + `companion.css` | 标题栏、标签栏、地址栏、对话、任务、起始页、浮层 |
| `renderer/src/components/CompanionCommandPalette.tsx` | 快捷命令面板（Ctrl+K）：切换视图、新建笔记/任务/倒计时/对话、搜索笔记与任务、打开主窗口/切换置顶 |
| `renderer/src/components/CompanionAgenda.tsx` | 任务 / 倒计时列表、快速添加、筛选、表单、子任务 |
| `renderer/src/components/CompanionFocus.tsx` + `CompanionAgendaStats.tsx` | 专注视图与统计回顾 |
| `renderer/src/components/CompanionMemos.tsx` + `MemoWysiwygEditor.tsx` + `MemoAssistantPanel.tsx` + `memo.css` | 笔记列表 / 搜索 / 所见即所得块编辑器 / 侧栏（AI、资料、大纲）/ 颜色 / 置顶 / 自动保存 |
| `main/island.ts` + `main/islandLayout.ts` + `main/ipc/island.ts` + `renderer/src/IslandWindow.tsx` + `island.css` | 随身「灵动岛」：透明液态玻璃独立小窗，显示时间/日期/倒计时/专注/任务；`islandLayout.ts` 负责在屏幕工作区里选择不遮挡随身窗口的位置（上方→右/左/下）；`window=island` 入口 |
| `renderer/src/components/MemoDiagramStudio.tsx` + `lib/memoDiagramModel.ts` + `lib/diagramExport.ts` | 流程图/思维导图键盘快捷编辑器、思维导图解析与水平树布局、SVG/PNG/Markdown/OPML/JSON/Mermaid 导出 |
| `main/whiteboardStore.ts` + `main/whiteboardWindow.ts` + `main/ipc/whiteboard.ts` + `renderer/src/WhiteboardWindow.tsx` + `whiteboard.css` + `lib/whiteboardModel.ts` | 白板：默认作为随身窗口顶层视图嵌入（`<WhiteboardWindow embedded />`），无限画布（平移/缩放、手绘、图形、箭头、文字、便签、图片拖入/粘贴/截图导入、选择/移动/缩放/旋转/锁定、流程图与思维导图、缩略导航与全屏预览、撤销重做、导入/复制/导出）；数据保存在 `userData/whiteboards.json`；`window=whiteboard` 仅作为可选弹出窗口 |
| `renderer/src/components/Markdown.tsx` + `MemoDiagram.tsx` + `lib/memoBlocks.ts` + `lib/memoInline.tsx` + `lib/memo*.ts` | Markdown 扩展、块模型与行内 Markdown↔HTML 转换、分栏/流程图/思维导图/附件卡片/公式 |
| `main/library/memos.ts` + `main/ipc/memos.ts` + `main/memoAssets.ts` | 笔记 SQLite 读写（migration 15）、附件落盘与只读协议、附件打开 IPC |
| `main/noteWeb.ts` + `main/ipc/noteWeb.ts` | 笔记侧栏内嵌网页（原生 `WebContentsView`，挂在随身窗口） |
| `main/transferHub.ts` / `main/toolboxWindow.ts` | 文件中转站、小工具独立窗口（入口在托盘；随身窗口内用顶部视图） |
| `shared/agendaParse.ts` | 自然语言快速添加解析 |
| `main/pageTheme.ts` | 网页深浅色（与主窗口共用） |

## 3. 头部高度契约（重要）

- 标题栏 `40px`；网页头部 = 标签栏（单行 `28px`；≤560px 时工具收进一个「⋯」菜单，不再占第二行）+ 间距 `6px` + 地址栏 `34px`（错误条出现时再 +24px）。
- **灵动岛不占随身窗口布局**：`island.ts` 用独立的透明无边框置顶窗口浮在随身窗口上方，因此既不改变 `.companion-web-head` 高度，也不挤占任何视图；网页头部/`note-web` 的坐标上报逻辑无需为它改动。旧的内嵌「现在」状态条（`CompanionNowBar` / `.companion-nowbar`）已移除。
- **原生网页视图的顶部由渲染层实测后上报**：`.companion-web-head` 的 `getBoundingClientRect().bottom` 经 `companion:web-top` 发给主进程，`companionTabs.setCompanionWebTop()` 更新并重排视图。
- 不要重新写死 `WEB_TOP`。任何改变头部高度的 CSS 都必须保证渲染层能测到（元素在 `.companion-web-head` 内）。
- 原生视图会盖住渲染层；需要跨出头部边界的浮层用 Electron 原生 `Menu`，不要用应用内长浮层。
- 标题栏最左侧的 `.companion-grip`（14px）**始终是拖动区**：窄窗口下七个视图按钮会占满顶栏，没有它就没法移动窗口。
- 视口 ≤560px 时视图标签只留图标、隐藏「贴边」文字与字体按钮；视图标签可横向滚动/拖动排序，鼠标滚轮在标签栏上会转为横向滚动，活动标签自动滚入可见区域，不被右侧视图管理按钮遮挡；`Alt+1…7` 可直接切换对应当前顺序的视图（输入框聚焦时不拦截）。
- 顶栏放大镜按钮 / `Ctrl+K` 打开快捷命令面板：默认列出七个视图与快捷操作，输入关键词后同时搜索笔记标题/正文与任务标题/分组/标签；键盘 ↑/↓ 选择、Enter 执行、Esc 关闭。打开面板时会临时隐藏原生网页视图，避免盖住面板。
- 网页标签保持**单行横向滚动**，不按标签数量堆高；鼠标滚轮可横向滚动，活动标签自动滚入可见区域。右侧「全部标签」按钮用原生菜单列出所有标签，也可以用 `Ctrl+Tab` 切换。
- ≤560px 时倍速/缩放/问当前页/查找/新标签/全部标签收进标签栏右侧「⋯」菜单，标签栏和地址栏各一行。

## 4. 标签生命周期

- `+` 创建**空白标签**（无原生视图），地址栏聚焦；首次导航时才创建 `WebContentsView`。
- `target=_blank` / `window.open` 通过 `setWindowOpenHandler` 变成同一窗口的新标签。
- 标签关闭后 URL 进 `closedUrls`（最多 10 个），`Ctrl+Shift+T` 重开。
- 标签很多时点标签栏右侧的列表按钮（`companionTabListMenu`）打开原生「全部标签」菜单，当前标签带黑点，点任意项切换。
- 非活动标签空闲超过 `general.suspendMinutes` 且没有声音时销毁视图（`suspended=true`），再次激活重新加载。
- 会话落盘：标签变化后 1.2s 合并写入 `companion-session.json`；窗口关闭时强制 flush。
- 缩放按站点（`general.companionSiteZoom`）记忆；倍速按站点（`general.mediaSiteRates`）记忆。

## 5. 快捷键

| 快捷键 | 作用 |
|---|---|
| `Ctrl+T` / `Ctrl+W` | 新建 / 关闭标签 |
| `Ctrl+Shift+T` | 重开关闭的标签 |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | 切换标签 |
| `Ctrl+L` / `Ctrl+R` / `Ctrl+F` | 地址栏 / 刷新 / 查找 |
| `Ctrl+= / Ctrl+- / Ctrl+0`、`Ctrl+滚轮` | 缩放 |
| `Shift+←/→` | 倍速 ±0.1 |
| `F11` | 全屏 |
| `Ctrl+K` | 打开/关闭快捷命令面板：搜索并切换视图、新建笔记/任务/倒计时/对话、搜索并打开笔记与任务 |
| `Alt+1…7` | 按当前视图顺序快速切换随身视图（输入框聚焦时不拦截） |
| `Ctrl+Alt+C` | 呼出 / 收起随身窗口（全局） |

### 5.1 顶部按钮与「更多」菜单

- 贴边方向由“把窗口拖到哪条边”决定；不提供方向菜单，也不显示「取消贴边」按钮。右侧 X 是「贴边隐藏」，贴边后把窗口从边缘拖开即可取消贴边。
- 自动贴边只在窗口边缘真正贴到工作区边缘（0–2px）时触发；停在边缘附近不会自动收起，拖动后还要等 320ms 才判定。
- 「更多」菜单保留主窗口、白板（切到随身白板视图）、快捷键说明与退出；不再在菜单里重复其余视图，也不打开中转站/小工具的独立窗口。
- 顶栏只保留一个「A」字体按钮，点开选择 85%–130%；不再常驻 A−/A+ 两个按钮占位置。
- 地址栏的搜索引擎是原生下拉选择，不再弹出应用内的搜索设置浮层；自定义模板统一在主窗口设置里维护。

网页里的键盘活动也会刷新贴边自动收起计时；在页面搜索框打字时窗口不会被收走。

## 6. 设置项

| 字段 | 含义 |
|---|---|
| `startSurface: 'main' \| 'companion'` | 启动面；随身模式延迟加载主窗口 |
| `companionEdgeDock` | 关闭按钮收进细边 / 自动贴边 |
| `companionDockEdge` | 标题栏「贴边」与快捷键使用的边 |
| `companionRestoreTabs` | 打开时恢复上次标签 |
| `companionSiteZoom` | 站点缩放记忆 |
| `companionViewOrder` | 顶部七个视图（对话/网页/任务/笔记/白板/中转站/小工具）的显示顺序，可在标题栏拖动或设置里用箭头调整 |
| `companionHiddenViews` | 被关闭的顶部视图；至少保留一个 |
| `mediaRate` / `mediaSiteRates` / `mediaRememberSite` | 倍速与站点记忆（与主窗口共用） |

## 6.1 笔记（memo）

> 当前开发版起界面上的「便签」升级为「笔记」；表名、IPC、资源目录继续用 `memo`，旧数据无需迁移。

- 随身窗口的第四个顶层视图，数据仍在 `library.db` 的 `memos` 表（migration 15），随库备份。
- **界面定位（0.231.0 起）**：列表是文档库样式（「笔记」标题 + 新建按钮 + 搜索 + 置顶筛选 + 置顶/全部笔记分组行），不再使用彩色便签卡片；编辑器是文档画布（面包屑/保存状态 + 大标题 + 时间与字数 + 吸顶工具栏 + 居中正文）。数据层的 `color` 字段继续保留以兼容旧数据，但界面不再露出便签配色/色块，避免“像便签而不是笔记软件”。
- 列表按「置顶 → 更新时间」排序，支持标题/内容搜索、置顶筛选与排序方式（最近编辑 / 最近创建 / 按标题 / 按字数，保存在 `localStorage['memo-sort']`）；输入 700ms 自动保存，切走视图会补一次落盘。
- **笔记级操作**：列表顶部可导入 `.md / .markdown / .txt` 为笔记；编辑器顶栏支持导出 Markdown / 纯文本、复制整篇笔记（副本）与删除；导出走 `file:save-text`，顶部短暂提示结果。
- **所见即所得块编辑器（0.230.0 起）**：不再有「编辑 / 实时预览 / 纯预览」三种模式和左右/上下分栏。正文直接以渲染后的块显示：标题就是标题样式、列表就是列表、任务就是勾选框、表格就是可编辑单元格、分栏就是左右两栏、流程图/公式直接显示结果；点哪里就在哪里写。正文仍以 Markdown 存在 SQLite，`lib/memoBlocks.ts` 负责 Markdown ↔ 块（包括分栏子块、表格、代码块、公式、流程图），`lib/memoInline.tsx` 负责行内 Markdown ↔ 可编辑 HTML。
- 工具栏：段落样式下拉（正文 / 标题 1–3 / 无序列表 / 有序列表 / 待办 / 引用 / 代码块），粗体、斜体、高亮、删除线、行内代码、链接、公式、图片、文件、表格、分栏、图表；工具栏在窄窗口横向滚动，不占第二行。
- **表格增强**：表格上方有常驻工具栏，可相对当前单元格上/下插行、删行、左/右插列、删列，并按列设置左/中/右对齐（对齐写回 Markdown 分隔行）；单元格内 `Tab` / `Shift+Tab` 切换，`Enter` 跳到下一行（末行自动新增），`Shift+Enter` 在下方插行。
- **多栏分栏**：`::: columns` 支持任意多栏；每个栏顶部有「第 N 栏」工具条，可左移/右移/在右侧添加一栏/删除该栏，底部还有「添加一栏」；栏数写入 `--memo-cols`，窄容器下仍按多列排布（极窄时折为单列）。
- 块交互：Enter 在当前光标处拆出新块（标题后拆出正文、列表/待办后拆出同类块）；空块 Backspace 删除，段首 Backspace 合并到上一个文本块；每个块悬停/聚焦时右侧显示上移、下移、删除；底部有「添加内容」。
- 行内格式：粗体、斜体、`==高亮==`、`~~删除线~~`、行内代码、链接、行内公式都由工具栏直接作用于选区；链接/公式对话框打开前先记住选区，应用后替换回原位置。
- 块级语法：`==高亮==`、`~~删除线~~`、任务清单、代码块（语言输入框 + Tab 两格缩进）、表格（单元格直接编辑，支持加减行列）、KaTeX 公式（点「编辑公式」改 LaTeX）、`::: columns` 分栏（内部用 `|||` 分隔各栏；编辑器内按容器宽度自动左右或上下排）、` ```mermaid ` 流程图与思维导图（点「编辑图表」打开可视化编辑器）、`[[笔记标题]]` 点击跳转到其他笔记。
- **图表工作室**：工具栏「图表」按钮打开 `MemoDiagramStudio`。流程图按方向（LR/RL/TB/BT）+ 节点（文字、矩形/圆角/菱形/圆形）+ 连线（起止节点、标签、实线/虚线/粗线、是否有箭头）编辑并实时预览；思维导图按「中心主题 + 缩进树」编辑，实时预览为水平树；存储为 Mermaid 的 `mindmap` / `flowchart` 文本，`lib/memoDiagramModel.ts` 负责解析/布局，`MemoDiagram.tsx` 同时渲染 flowchart 与 mindmap。已插入的图表块右上角「编辑图表」可重新打开工作室继续修改，保存后只更新该块。
  - **键盘快捷编辑**：思维导图节点内 `Tab` 加子项、`Enter` 加同级、`↑/↓` 切换节点、清空文字后 `Backspace` 删除；流程图节点内 `Enter` 直接连出下一步、`Tab` 添加分支、`↑/↓` 切换、清空后 `Backspace` 删除。`Ctrl+Enter` 保存并插入，`Esc` 关闭。
  - **多格式导出**：头部「导出」菜单支持 PNG、SVG、Mermaid 源码、Markdown（思维导图为大纲，流程图为 mermaid 代码块）、OPML（思维导图）、JSON（结构化数据）与复制源码；PNG 由 `lib/diagramExport.ts` 通过 SVG→Canvas 栅格化，导出统一走 `file:save-text`（支持 base64 与自定义 filters）。
- 代码块：编辑时是等宽 textarea（不再额外叠加语法颜色，减少小窗口干扰）；非编辑场景（AI 对话、资料卡片等）的 Markdown 仍使用轻量高亮与复制按钮。
- 图片：粘贴、拖入或工具栏选图；单张 ≤ 15MB，只接受 png/jpeg/gif/webp/bmp/avif/svg，主进程按文件头校验后写到 `userData/memo-assets/<uuid>.<ext>`，通过 `shizi-memo://asset/<file>` 只读协议加载（CSP `img-src` 已放行）。
- 文件：工具栏「文件」、拖入或粘贴任意文件，单文件 ≤ 25MB；`memo:add-file` 只收 base64 + 展示名，主进程生成 UUID 文件名并清理展示名。正文用 `[文件名](shizi-memo://asset/...)` 引用，编辑器与预览都渲染为附件卡片，点击经 `memo:open-asset` 调用系统默认程序打开。出于安全考虑，可执行/脚本类附件（exe/bat/cmd/ps1/vbs/js 等）不允许从笔记直接拉起。
- 链接对话框支持 http/https、mailto 与 `shizi-memo://asset/...`；网页链接在随身窗口的「网页」新标签打开。
- 公式：工具栏「公式」输入 LaTeX，插入 `$...$` 或 `$$...$$`，带即时预览，沿用 Markdown/KaTeX。
- 快捷键：Ctrl+S 保存、Esc 返回列表（输入框内不拦截 Esc；公式/链接面板打开时 Esc 先关闭面板）。
- 空标题显示「无标题笔记」；旧纯文本便签不做一次性迁移，按 Markdown 渲染。列表卡片会剥掉 Markdown 标记，图片/公式/流程图显示为「[图片]」「[公式]」「[流程图]」，字数按去标记后的可见字符统计。

### 6.1.1 笔记侧栏（AI 助手 / 资料 / 大纲）

- **大纲独立入口（0.231.0 起）**：编辑器顶栏有独立的「助手」和「大纲」两个按钮；点「大纲」直接打开侧栏的大纲 tab，不必先打开助手再切 tab。大纲 tab 仍保留在侧栏 tabs 里，两个入口共用同一个受控 tab 状态（`sideTab`）。
- **响应式与可拖动分栏（重要）**：侧栏与正文在**任何窗口宽度下都并排显示**，不再整页替换正文；两者之间的 `.memo-resizer`（`role=separator`）始终可见、可拖动调整宽度，宽度保存在 `localStorage['memo-side-width']`（默认 360px，最大 760px；宽窗口下侧栏至少 170px、正文至少 240px，窄窗口按比例约束，例如 420px 时侧栏最大约 286px、正文至少约 134px；双击恢复默认，聚焦后 ←/→ 每次 16px，Home/End 到极限）。组件用 `ResizeObserver` 监听工作区宽度，窗口缩放后自动重新约束侧栏，不会把正文挤没。
- **配色一致**：`.memo`、`.memo-editor`、`.memo-bar`、`.memo-side` 全部使用同一个 `--surface` 背景；助手不再是另一种底色，只有气泡/输入框/卡片用细边框和轻微底色区分层次。
- **AI 助手**：每个笔记独立保存最近 24 条对话（`localStorage` 的 `memo-ai:<id>`）。请求沿用 `chat:send`，传入 `systemPrompt`（当前笔记、选区、引用的其他笔记、资料页当前网页）替代默认主窗口提示词。
  - 上下文芯片：`当前笔记` 始终带入；有选区时显示 `选区` 并出现「润色选区 / 解释选区 / 精简选区 / 译成英文」快捷动作；`引用笔记` 可从其他笔记里最多选 5 篇作为参考资料；资料页打开网页时显示 `资料页`。
  - 快捷动作：总结要点、续写下一段、列行动项、整理成提纲。回答流式渲染，支持「插入笔记」「替换选区」（有选区时；多行回答退化为插入到当前块之后）「复制」「重新生成」；来源 chips 可点开资料 tab 内嵌网页。
  - 模型与模式：可在输入框下方切换已配置的模型；「联网」开关控制本轮联网；「深思」开关传 `deepThink`（取决于模型支持）。选项保存在 localStorage（`memo-ai:web/deep/model`）。
  - 对话可在面板内清空；重新生成会保留最后一条用户消息并重跑，不会叠加重复回答。
- **资料**：搜索框调用现有 `testSearch`（复用「设置 → 联网搜索」的平台与缓存），结果支持「在此打开」「引用链接」「问 AI」；未搜索时展示主窗口侧栏已保存的网页（`general.sidebarPages`），一键在笔记内打开。
- **内嵌网页**：`main/noteWeb.ts` 维护一个原生 `WebContentsView`，由 `note-web:*` IPC 控制，渲染层把 `.memo-web-stage` 的实时矩形通过 `note-web:bounds` 上报。支持后退/前进/刷新/停止、地址栏（输入关键词会走 Bing 搜索）、外部浏览器打开与网页右键菜单。工具条上的 ✨ 可以「就当前网页问 AI」；切换侧栏 tab、收起侧栏或离开笔记视图会立即 `note-web:hide` 摘掉原生视图，避免盖住正文。使用默认 session，与随身网页/主窗口共享登录态。
- **大纲**：从编辑器内部块实时生成（使用块 id，保证点击能定位；分栏里的标题也包含），跳过代码块内假标题，并剥掉行内 Markdown 标记；点击条目把焦点移到对应块。
- 相关 IPC：`memo:add-file`、`memo:open-asset`；`note-web:open / bounds / visible / hide / back / forward / reload / stop / external / state` 与事件 `note-web:state`；`chat:send` 请求体新增可选 `systemPrompt`。

### 6.2 白板（whiteboard）

- **白板是随身窗口的顶层视图**（顶栏铅笔图标 / `Alt+5`，可在设置里排序或隐藏），和笔记、任务等一样在随身窗口内部占满内容区，不再默认弹出独立窗口；「更多」菜单也可直接切到白板视图。内嵌时标题栏不使用窗口拖动区、不显示最小化/最大化/关闭按钮，右侧提供「在新窗口打开白板」作为可选弹出方式（`?window=whiteboard`）。
- 画布是无限画布：滚轮以鼠标为中心缩放（20%–400%），空格拖动 / 抓手工具 / 中键拖动画布；选择工具在空白处拖动为框选多选，Shift+点击追加/取消单选；支持 Ctrl+C/X/V/D/A 复制/剪切/粘贴/快速复制/全选；右下角显示操作提示与元素数，另有缩略导航与全屏预览。
- 工具：选择/移动/拉伸（右下角手柄）、画笔（自由曲线平滑）、橡皮（点击删除元素）、矩形、椭圆、菱形、直线、箭头、文字、便签、图片、截图导入、插入图表；颜色、线宽与虚实线可调；
- 文字/便签点击后直接输入，点击画布空白处结束编辑；空白文字会自动移除。
- 图片支持工具栏选择、直接拖入画布、粘贴或「截图导入」（框选屏幕区域；通过主进程 shot:capture-region 的 whiteboard 模式回传，内存 File 走 base64 保存，不依赖 fetch(data:)）；大图会压缩到最长边 1800px，数据随白板保存。粘贴纯文本会生成文字元素。选中图片后可拖动/右下角等比缩放/上方圆点旋转（Shift 按 15° 吸附）/锁定（锁定后不可移动、缩放、旋转、删除），也可用工具栏按钮旋转 90° 与解锁。
- 选中任意元素可锁定/解锁（锁定后不可移动、缩放、编辑、删除）；可用层级按钮置于底层/下移一层/上移一层/置于顶层；矩形/椭圆/菱形/直线/箭头可切换虚线与实线；矩形/椭圆/菱形/便签/图片/图表均可旋转（拖动手柄或 90° 按钮，Shift 按 15° 吸附），多选时可批量移动/复制/删除/锁定/改虚实线。
- 图表：工具栏「插入图表」打开流程图/思维导图工作室（支持 AI 生成与修改），插入后是可移动、缩放的原生图表元素；双击图表可再次编辑。
- 预览与归位：右下角缩略导航（小地图）显示整块白板与当前视口，可点击/拖动定位、双击归位；工具栏「归位」（House 图标 / Ctrl+0）适应全部内容并回到元素位置；「预览」打开全屏只读总览；工具栏橡皮旁另有「清空白板全部元素」（可 Ctrl+Z 撤销）。
- 独立设置窗口：从随身窗口、桌宠、小工具、主窗口地址栏或起始页打开设置时，统一打开独立窗口 `?window=settings`（`main/settingsWindow.ts`），关闭设置不会强制显示主窗口；设置里的「字幕」入口会唤起主窗口并切到字幕面板。
- 快捷键：`V` 选择、`H` 抓手、`P` 画笔、`E` 橡皮、`R` 矩形、`O` 椭圆、`L` 直线、`A` 箭头、`T` 文字、`N` 便签；`Delete/Backspace` 删除选中，`Ctrl+D` 复制，`Ctrl+Z` 撤销，`Ctrl+Shift+Z / Ctrl+Y` 重做，`Esc` 取消选中。
- 多白板：标题栏可切换、新建、复制（生成当前白板副本）、导入 JSON、改名、删除；自动保存 550ms 防抖，**切换随身视图导致白板组件卸载时会立即补一次落盘**，数据在 `userData/whiteboards.json`（`whiteboardStore.ts`），不写入 `AppSettings`。
- 导出：PNG、SVG、JSON；导出 SVG 使用 `lib/whiteboardModel.ts` 的 `boardToSvg`（内联样式、白色背景、包含全部元素）。
- IPC：`whiteboard:open / list / load / save / delete / minimize / maximize-toggle / close / focus-main`；preload 暴露对应的 `window.bsub.whiteboard*` 与 `openWhiteboardWindow`、`onWhiteboardMaximized`。

## 7. 任务 / 倒计时 / 专注

- 随身窗口的第三个顶层视图，不是独立 BrowserWindow；内含「任务 / 倒计时 / 专注」三个分段。标题栏「任务」、随身窗口「更多」菜单、托盘「任务与倒计时」和桌宠「任务与倒计时」都能进入。
- **随身「灵动岛」（0.231.0 起）**：`main/island.ts` 在随身窗口创建时挂载一个独立的 `BrowserWindow`（`?window=island`，透明/无边框/`focusable:false`/`skipTaskbar`/`alwaysOnTop('screen-saver')`），跟随随身窗口 `move/resize/show/hide/minimize/restore/closed` 更新位置与显隐；贴边收起/展开通过 `setCompanionIslandHidden` 同步隐藏/显示。位置由 `islandLayout.ts` 的 `placeIsland` 计算：依次尝试正上方居中、右侧、左侧、正下方，优先选择完全在工作区内且不遮挡随身窗口的位置；当随身窗口贴顶或占满工作区导致无处可放时，取与随身窗口重叠面积最小的位置，避免展开面板盖住随身窗口。外观为半透明液态玻璃（高光/描边/内阴影 + `backdrop-filter`），Windows 11 22H2+ 额外启用系统 `acrylic` 背景材质；不抢输入焦点。
  - 折叠（312×46）：显示当前时间、日期周几、最近一个未完成倒计时（标题 + 剩余秒数）或「暂无倒计时」；点击展开/收起。
  - 展开（398×350）：显示大号时间/日期、最多 4 个未完成倒计时（标题、目标时间、剩余）、运行中的专注、进行中/下一项任务；点击任意条目会调用 `islandOpenView` 展开并聚焦随身窗口，切到任务视图对应分段（倒计时/任务/专注）后自动收起。
  - 数据每 2 秒轮询 `agendaList` / `focusState`，时间每秒本地更新；没有事项时折叠态仍显示时间/日期。
  - 快捷操作：倒计时条目可直接 +5 分钟或标记完成；专注条目可暂停/继续；进行中任务可标记完成；展开后 20 秒无鼠标操作自动收起，鼠标在岛内移动会重置计时。
  - IPC：`island:set-expanded`、`island:open-view`；`companion:show-agenda` 事件可携带 `task | countdown` 模式。
- 数据：`agenda_items`（migration 11–14）存任务与倒计时；`agenda_subtasks` 存可多层嵌套的勾选清单；`focus_state`（单行）存计时器/番茄钟状态与自定义时长；`focus_sessions` 存已完成的专注时段。全部随 `library.db` 备份。
- 任务字段：`start_at` + `end_at`（可跨天）、`lead_minutes`、`repeat_kind` / `repeat_interval` / `repeat_unit` / `repeat_mode`、`group_name`、`tags`、`completed_at`。倒计时只有 `end_at`。
- 重复：每天 / 工作日 / 每周 / 每月 / 每 N 天·周·月；`repeat_mode = complete` 完成时生成下一段，`= schedule` 到点自动生成下一段。下一段保留墙钟时间与跨天时长，并自动滚到未来；完成/取消/再完成有去重保护。每月按日历推进并夹到目标月最后一天。
- 自然语言快速添加：`shared/agendaParse.ts` 先解析「明天 9:00-10:00 写周报」「25分钟后 泡茶」「每天 9:00 喝水」「工作日 9:00-10:00 站会」「每 2 天 9:00 浇花」，支持 `#标签`、`@分组`；规则解析失败时用程序已配置的 AI 模型，把一句话解析成 JSON 再校验（`agendaAi.ts` + `agendaAiParse.ts`）。没有配置 AI 时会提示手动新建。
- 分组 / 标签 / 搜索：任务表单可填分组与逗号分隔标签；列表顶部按标题/标签/分组搜索，分组下拉筛选，点卡片标签可只看该标签；还可按完成状态（全部/未完成/已完成）筛选，并按默认/时间/标题排序。
- 子任务：任务卡片可展开多层子任务，每层都能继续加子任务、勾选/删除；删除父级会级联删除；父任务完成时所有层级一并勾选。最多 8 个标签，子任务不单独提醒。
- 提前提醒：任务作用于开始（开始前 N 分钟），倒计时作用于目标时间；选项 0 / 5 / 10 / 15 / 30 / 60 分钟。提前窗口已经过去时仍会在下一次扫描补发。
- 专注：只保留番茄钟（工作/短休/长休均可自定义，默认 25/5/15，每 4 轮长休）。原来的「计时器」已并入倒计时：倒计时视图顶部有一键「快速计时 5/10/25/45/60 分钟」，到点仍由系统通知提醒。旧版 `focus_mode = timer` 且未运行时会在首次打开自动切回番茄钟。
- 状态由主进程按 `started_at + remaining_ms` 计算；应用关太久时停在下一阶段。点击通知回到「专注」视图（`companion:show-focus`）。
- 统计与回顾：`agenda:stats` 汇总最近 7 天的任务/倒计时完成数、专注秒数、未完成与累计完成；专注面板另显示今日/近 7 天专注分钟。
- 编辑：卡片右侧铅笔可改标题、时间、提醒、重复、重复方式、分组与标签；改时间会重置提醒标记，只改标题不会。删除是行内二次确认；「清除已完成」只清当前类型。
- 对话历史：每条可删除；当前对话可用「清空当前对话」保留标题只删消息；历史面板可「清空全部」随身对话。
- 对话输入区新增「提示词模板」按钮（星光图标）：总结要点、翻译成英文、润色表达、列一个计划、解释概念、解释代码，点击即把模板插入输入框并聚焦。
- 新建任务表单有「今天 / 明天 / 下周」和「30 分钟 / 1 小时 / 2 小时」快捷按钮。
- 桌宠旧待办在启动时由 `agendaMigration.ts` 一次性导入：有截止时间的保留，无截止/已过期的归到今天 23:59，导入时抑制补发通知；导入后清空 `settings.general.petTodos`，桌宠面板改为「任务与倒计时」入口。
- 起始页本地待办一次性导入任务，起始页待办小部件读写 agenda；起始页番茄钟小部件已移除（在起始页不方便操作），专注统一在随身窗口。
- 网页起始页新增「最近访问」：读取 `browse-history:list` 最近 10 条，点击在新标签打开，可一键清空浏览历史；网页「更多」菜单新增复制当前页链接、外部浏览器打开、添加到侧栏网页；地址栏新增「最近访问与收藏」按钮（`companion:address-menu` 原生菜单，列出最近书签与历史，点击直接打开）。
- 随身窗口会记住最后停留的视图（`localStorage['companion-last-view']`），重新打开时回到上次的对话/网页/任务/笔记/白板/中转站/小工具；`Alt+1…7` 按当前顺序快速切换。
- 完全退出：`quitReminders.ts` 在 `before-quit` 收集未来 30 天的提醒，派生一个无窗口 Electron 助手进程；助手按时间弹系统通知，最后一个提醒结束后退出。重新打开应用会先停掉旧助手，交给应用内提醒。
- IPC：`agenda:list / create / update / remove / clear-completed / stats / subtask-add / subtask-update / subtask-remove / ai-parse`，`focus:state / start / pause / reset / skip / set-mode / set-timer / set-phases / check`。
- `main/agendaNotifier.ts` 每 15 秒扫一次：任务开始 / 结束、倒计时到点、专注阶段结束发系统通知；提醒标记与专注状态落库，重启不重复提醒。
- 渲染层每秒刷新剩余时间；任务按「进行中 → 未开始 → 已结束 → 已完成」排序。倒计时支持 +5 分钟、编辑、完成、删除。
- 标记完成视为已提醒，重新打开且未到点时会恢复提醒；已完成条目不再补发通知。

## 8. 验证

```bash
cd desktop
npm run check
npm run smoke
npm run build
```

真实探针建议：打开两个标签 → 关闭/重开应用验证会话恢复；页面内把 `playbackRate` 重置为 1 后仍应为设定值；`window.open` 应变成新标签；关闭按钮后 `docked=true / hidden=true` 且进程仍存活；改头部 CSS 后确认网页视图与地址栏不重叠。
任务页用 CDP 验证：快速添加「明天 9:00-10:00 写周报 #工作 @项目」→ 卡片出现分组/标签；展开子任务并回车添加；搜索无结果与清空筛选；统计弹层打开；计时器启动后读数减少，运行中切番茄钟会提示先暂停；320×620 无横向溢出。
更完整的探针：编辑表单预填 → 改标题 / 提醒 / 重复（含每 2 周）→ 完成重复任务后出现下一段 → 清除已完成只剩下一段 → 切换倒计时看到「提前 5 分钟」标签。
退出提醒探针：创建 25 秒后的任务 → 触发关闭并选择「退出」→ 检查 `quit-reminders.json` / `.pid` 出现、主进程退出；约 35 秒后助手进程与两个文件都消失。
打包版必须用 `app.getPath('userData')` 作为助手进程的 cwd：`app.getAppPath()` 是 `resources/app.asar`（文件），当 cwd 会让 `spawn` 异步抛 ENOENT，进而弹出主进程报错窗口。

网页 / 对话探针：打开网页 → 地址栏在加载中显示停止、后退前进按历史禁用；点工具栏「对话」按钮把当前页（或选中文字）带进对话；点星标收藏后资料库出现书签；开启网页后恢复的标签默认静音。
笔记/状态条探针（本地脚本在 `tools/`，不进仓库）：

- `tools/memo-redesign-probe.mjs`：文档库列表（无彩色便签卡片/色块）、宽窗口并排分栏与配色一致、图表工作室（流程图加步骤、思维导图加分支、插入与再次编辑）、工具栏横向滚动、无横向溢出。
- `tools/new-features-probe.mjs`：420px 窄窗口笔记与助手并排（正文 `display:flex`、分栏线可见、无横向溢出）、表格工具栏、三栏分栏、图表工作室 Enter 快捷加节点与导出菜单、白板窗口打开/手绘/便签输入/自动保存落盘。
- `tools/island-probe.mjs`：灵动岛窗口存在且不占随身窗口布局（无 `.companion-nowbar`）、初始只显示时间/日期、创建倒计时后折叠显示标题与剩余、倒计时每秒变化、展开显示倒计时/专注/任务、点击条目跳转并收起、随身窗口隐藏后岛也隐藏。
- `tools/memo-resizer-probe.mjs`：顶栏「助手 / 大纲」独立按钮、点头部大纲直接进入大纲、拖动分栏（鼠标 -80px / 键盘 -16px / 双击复位）、宽度持久化、≤859px resizer 隐藏且侧栏整页。
- `tools/nowbar-probe.mjs` 与 `CompanionNowBar` 已随灵动岛方案移除。
- `tools/memo-ai-probe.mjs`：mock 模型下选区上下文/选区快捷动作、引用其他笔记、回答、重新生成、插入笔记、320px 聊天面板。
- `tools/agenda-picker-probe.mjs`：倒计时时长表单、任务日期面板、结束后时间自动顺延、320px 面板。
- 旧的 `memo-wysiwyg-probe.mjs` / `memo-notes-probe.mjs` 已随文档界面改版移除；侧栏/附件/内嵌网页按新 DOM 重新回归。
起始页探针：写入旧 `start-clean-todos` 并关闭所有标签 → 起始页待办显示该条、旧 localStorage 被清空；起始页不再出现番茄钟小组件。

## 9. 不要做

- 不要为随身窗口再写第二套对话/网页逻辑（共用 `chat` 与 `WebContentsView`）。
- 白板默认内嵌在随身窗口里；不要再把「打开白板」做成默认弹出独立窗口，独立窗口只作为弹出选项保留。
- 随身视图内部的 Esc 语义（笔记返回/白板取消选中/弹层关闭）不要被全局 Esc 抢走：`CompanionWindow` 只在对话/网页视图且无输入焦点、无弹层时响应 Esc 收起窗口。
- 不要给 `WebContentsView` 之外的区域放需要交互的长浮层（会被原生视图盖住）。
- 不要在头部 CSS 改动后忘了让 `companion:web-top` 重新上报。
- 不要绕过 `agendaNotifier` 在渲染层直接发通知：窗口关掉后提醒就没了，也没法去重。
- 不要重新引入第二套「计时器」状态：单次计时统一走倒计时的快速计时。
