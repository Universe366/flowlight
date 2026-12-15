# 随身窗口（Companion）

> 适用版本：桌面 0.229.0+。随身窗口是浏览器与对话的日常入口；主窗口只负责资料库、设置与插件。
> 改这一块之前先读本文和 [ARCHITECTURE.md](ARCHITECTURE.md) 第 13.21 / 13.22 节；
> 任务 / 倒计时 / 专注的数据与提醒细节见 [AGENDA.md](AGENDA.md)。

## 1. 角色

- 随身窗口 = 轻量浏览器（多标签、地址栏、查找、倍速、缩放）+ 对话 + 任务 + 笔记 + 中转站 + 小工具；贴边收起后只留 6px 细边。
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
| `renderer/src/components/CompanionAgenda.tsx` | 任务 / 倒计时列表、快速添加、筛选、表单、子任务 |
| `renderer/src/components/CompanionFocus.tsx` + `CompanionAgendaStats.tsx` | 专注视图与统计回顾 |
| `renderer/src/components/CompanionMemos.tsx` + `MemoAssistantPanel.tsx` + `memo.css` | 笔记列表 / 搜索 / 实时预览编辑器 / 侧栏（AI、资料、大纲）/ 颜色 / 置顶 / 自动保存 |
| `renderer/src/components/Markdown.tsx` + `MemoDiagram.tsx` + `lib/memo*.ts` | Markdown 扩展：高亮、任务清单、代码块、分栏、流程图、附件卡片、公式 |
| `main/library/memos.ts` + `main/ipc/memos.ts` + `main/memoAssets.ts` | 笔记 SQLite 读写（migration 15）、附件落盘与只读协议、附件打开 IPC |
| `main/noteWeb.ts` + `main/ipc/noteWeb.ts` | 笔记侧栏内嵌网页（原生 `WebContentsView`，挂在随身窗口） |
| `main/transferHub.ts` / `main/toolboxWindow.ts` | 文件中转站、小工具独立窗口（入口在托盘；随身窗口内用顶部视图） |
| `shared/agendaParse.ts` | 自然语言快速添加解析 |
| `main/pageTheme.ts` | 网页深浅色（与主窗口共用） |

## 3. 头部高度契约（重要）

- 标题栏 `40px`；网页头部 = 标签栏（单行 `28px`；≤560px 时工具收进一个「⋯」菜单，不再占第二行）+ 间距 `6px` + 地址栏 `34px`（错误条出现时再 +24px）。
- **原生网页视图的顶部由渲染层实测后上报**：`.companion-web-head` 的 `getBoundingClientRect().bottom` 经 `companion:web-top` 发给主进程，`companionTabs.setCompanionWebTop()` 更新并重排视图。
- 不要重新写死 `WEB_TOP`。任何改变头部高度的 CSS 都必须保证渲染层能测到（元素在 `.companion-web-head` 内）。
- 原生视图会盖住渲染层；需要跨出头部边界的浮层用 Electron 原生 `Menu`，不要用应用内长浮层。
- 标题栏最左侧的 `.companion-grip`（14px）**始终是拖动区**：窄窗口下六个视图按钮会占满顶栏，没有它就没法移动窗口。
- 视口 ≤560px 时视图标签只留图标、隐藏「贴边」文字与字体按钮，六个视图仍全部可见；不要再把标签塞进横向滚动而不给提示。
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
| `Ctrl+Alt+C` | 呼出 / 收起随身窗口（全局） |

### 5.1 顶部按钮与「更多」菜单

- 贴边方向由“把窗口拖到哪条边”决定；不提供方向菜单，也不显示「取消贴边」按钮。右侧 X 是「贴边隐藏」，贴边后把窗口从边缘拖开即可取消贴边。
- 自动贴边只在窗口边缘真正贴到工作区边缘（0–2px）时触发；停在边缘附近不会自动收起，拖动后还要等 320ms 才判定。
- 「更多」菜单只保留主窗口、快捷键说明与退出，不再重复顶部的六个视图，也不打开中转站/小工具的独立窗口。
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
| `companionViewOrder` | 顶部六个视图（对话/网页/任务/笔记/中转站/小工具）的显示顺序，可在标题栏拖动或设置里用箭头调整 |
| `companionHiddenViews` | 被关闭的顶部视图；至少保留一个 |
| `mediaRate` / `mediaSiteRates` / `mediaRememberSite` | 倍速与站点记忆（与主窗口共用） |

## 6.1 笔记（memo）

> 当前开发版起界面上的「便签」升级为「笔记」；表名、IPC、资源目录继续用 `memo`，旧数据无需迁移。

- 随身窗口的第四个顶层视图，数据仍在 `library.db` 的 `memos` 表（migration 15），随库备份。
- 列表按「置顶 → 更新时间」排序，支持标题/内容搜索；卡片颜色为黄/粉/蓝/绿/紫/灰。
- 新建后进入全屏编辑器：标题、正文、颜色、置顶、删除；输入 700ms 自动保存，切走视图会补一次落盘。
- 实时预览：默认「实时预览」模式（编辑 + 渲染同屏），宽窗口左右分栏、编辑区较窄时自动上下分栏；另有「纯编辑 / 纯预览」。编辑区滚动时预览同步滚动。
- 工具栏按组提供：粗体、斜体、`==高亮==`、标题、列表、任务清单、引用、行内代码、代码块、链接（带文字/地址对话框）、公式、图片、文件、表格、分栏、流程图；工具栏在窄窗口横向滚动，不占第二行。
- Markdown 扩展：`==高亮==`、`~~删除线~~`、任务清单、带语言标签/复制/轻量高亮的代码块、表格、KaTeX 公式、`::: columns` 分栏（内部用 `|||` 分隔各栏）、` ```mermaid ` 流程图（内置解析与 SVG 布局，支持 flowchart/graph 的 LR/RL/TB/BT、常用节点形状、实线/虚线/粗线与边标签）、`[[笔记标题]]` 跳转到其他笔记。
- 代码块：支持常见语言标签与注释/字符串/数字/关键字的轻量着色；复制按钮写入剪贴板。
- 图片：粘贴、拖入或工具栏选图；单张 ≤ 15MB，只接受 png/jpeg/gif/webp/bmp/avif/svg，主进程按文件头校验后写到 `userData/memo-assets/<uuid>.<ext>`，通过 `shizi-memo://asset/<file>` 只读协议加载（CSP `img-src` 已放行）。
- 文件：工具栏「文件」、拖入或粘贴任意文件，单文件 ≤ 25MB；`memo:add-file` 只收 base64 + 展示名，主进程生成 UUID 文件名并清理展示名。正文用 `[文件名](shizi-memo://asset/...)` 引用，预览渲染为附件卡片，点击经 `memo:open-asset` 调用系统默认程序打开。出于安全考虑，可执行/脚本类附件（exe/bat/cmd/ps1/vbs/js 等）不允许从笔记直接拉起。
- 链接对话框支持 http/https、mailto 与 `shizi-memo://asset/...`；网页链接在随身窗口的「网页」新标签打开。
- 公式：工具栏「公式」输入 LaTeX，插入 `$...$` 或 `$$...$$`，带即时预览，沿用 Markdown/KaTeX。
- 快捷键：Ctrl+S 保存、Esc 返回列表（输入框内不拦截 Esc；公式/链接面板打开时 Esc 先关闭面板）。
- 空标题显示「无标题笔记」；旧纯文本便签不做一次性迁移，按 Markdown 渲染。列表卡片会剥掉 Markdown 标记，图片/公式/流程图显示为「[图片]」「[公式]」「[流程图]」，字数按去标记后的可见字符统计。

### 6.1.1 笔记侧栏（AI 助手 / 资料 / 大纲）

- 编辑器标题栏的「助手」按钮打开/收起侧栏；窗口 ≥720px 时默认展开，更窄时以覆盖抽屉显示。宽窗口（>720px）侧栏与正文并排，窄窗口覆盖在正文上，可随时收起。
- **AI 助手**：每个笔记独立保存最近 24 条对话（`localStorage` 的 `memo-ai:<id>`）。请求沿用 `chat:send`，传入 `systemPrompt`（当前笔记标题、正文、选区）替代默认主窗口提示词；`webMode` 可切换「联网开/关」，默认开。快捷动作：总结要点、续写下一段、润色选区、列行动项。回答流式渲染，支持「插入笔记」「复制」，来源 chips 可点开资料 tab 内嵌网页；对话可在面板内清空。
- **资料**：搜索框调用现有 `testSearch`（复用「设置 → 联网搜索」的平台与缓存），结果支持「在此打开」「引用链接」「问 AI」；未搜索时展示主窗口侧栏已保存的网页（`general.sidebarPages`），一键在笔记内打开。
- **内嵌网页**：`main/noteWeb.ts` 维护一个原生 `WebContentsView`，由 `note-web:*` IPC 控制，渲染层把 `.memo-web-stage` 的实时矩形通过 `note-web:bounds` 上报。支持后退/前进/刷新/停止、地址栏（输入关键词会走 Bing 搜索）、外部浏览器打开与网页右键菜单。切换侧栏 tab、收起侧栏或离开笔记视图会立即 `note-web:hide` 摘掉原生视图，避免盖住正文。使用默认 session，与随身网页/主窗口共享登录态。
- **大纲**：从正文标题实时生成，跳过代码块内的假标题；点击条目把编辑区定位到对应行，纯预览模式下会切回实时预览。
- 相关 IPC：`memo:add-file`、`memo:open-asset`；`note-web:open / bounds / visible / hide / back / forward / reload / stop / external / state` 与事件 `note-web:state`；`chat:send` 请求体新增可选 `systemPrompt`。

## 7. 任务 / 倒计时 / 专注

- 随身窗口的第三个顶层视图，不是独立 BrowserWindow；内含「任务 / 倒计时 / 专注」三个分段。标题栏「任务」、随身窗口「更多」菜单、托盘「任务与倒计时」和桌宠「任务与倒计时」都能进入。
- 数据：`agenda_items`（migration 11–14）存任务与倒计时；`agenda_subtasks` 存可多层嵌套的勾选清单；`focus_state`（单行）存计时器/番茄钟状态与自定义时长；`focus_sessions` 存已完成的专注时段。全部随 `library.db` 备份。
- 任务字段：`start_at` + `end_at`（可跨天）、`lead_minutes`、`repeat_kind` / `repeat_interval` / `repeat_unit` / `repeat_mode`、`group_name`、`tags`、`completed_at`。倒计时只有 `end_at`。
- 重复：每天 / 工作日 / 每周 / 每月 / 每 N 天·周·月；`repeat_mode = complete` 完成时生成下一段，`= schedule` 到点自动生成下一段。下一段保留墙钟时间与跨天时长，并自动滚到未来；完成/取消/再完成有去重保护。每月按日历推进并夹到目标月最后一天。
- 自然语言快速添加：`shared/agendaParse.ts` 先解析「明天 9:00-10:00 写周报」「25分钟后 泡茶」「每天 9:00 喝水」「工作日 9:00-10:00 站会」「每 2 天 9:00 浇花」，支持 `#标签`、`@分组`；规则解析失败时用程序已配置的 AI 模型，把一句话解析成 JSON 再校验（`agendaAi.ts` + `agendaAiParse.ts`）。没有配置 AI 时会提示手动新建。
- 分组 / 标签 / 搜索：任务表单可填分组与逗号分隔标签；列表顶部按标题/标签/分组搜索，分组下拉筛选，点卡片标签可只看该标签。
- 子任务：任务卡片可展开多层子任务，每层都能继续加子任务、勾选/删除；删除父级会级联删除；父任务完成时所有层级一并勾选。最多 8 个标签，子任务不单独提醒。
- 提前提醒：任务作用于开始（开始前 N 分钟），倒计时作用于目标时间；选项 0 / 5 / 10 / 15 / 30 / 60 分钟。提前窗口已经过去时仍会在下一次扫描补发。
- 专注：只保留番茄钟（工作/短休/长休均可自定义，默认 25/5/15，每 4 轮长休）。原来的「计时器」已并入倒计时：倒计时视图顶部有一键「快速计时 5/10/25/45/60 分钟」，到点仍由系统通知提醒。旧版 `focus_mode = timer` 且未运行时会在首次打开自动切回番茄钟。
- 状态由主进程按 `started_at + remaining_ms` 计算；应用关太久时停在下一阶段。点击通知回到「专注」视图（`companion:show-focus`）。
- 统计与回顾：`agenda:stats` 汇总最近 7 天的任务/倒计时完成数、专注秒数、未完成与累计完成；专注面板另显示今日/近 7 天专注分钟。
- 编辑：卡片右侧铅笔可改标题、时间、提醒、重复、重复方式、分组与标签；改时间会重置提醒标记，只改标题不会。删除是行内二次确认；「清除已完成」只清当前类型。
- 对话历史：每条可删除；当前对话可用「清空当前对话」保留标题只删消息；历史面板可「清空全部」随身对话。
- 新建任务表单有「今天 / 明天 / 下周」和「30 分钟 / 1 小时 / 2 小时」快捷按钮。
- 桌宠旧待办在启动时由 `agendaMigration.ts` 一次性导入：有截止时间的保留，无截止/已过期的归到今天 23:59，导入时抑制补发通知；导入后清空 `settings.general.petTodos`，桌宠面板改为「任务与倒计时」入口。
- 起始页本地待办一次性导入任务，起始页待办小部件读写 agenda；起始页番茄钟小部件已移除（在起始页不方便操作），专注统一在随身窗口。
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
笔记探针：新建 → 输入标题/正文 → 等自动保存 → 返回列表，memoList 能读回；默认实时预览里看到 Markdown/高亮/任务清单/代码块/KaTeX/分栏/流程图/附件卡片；粘贴或拖入图片后正文出现 `![...](shizi-memo://asset/...)` 且预览能显示；拖入文件生成 `[name](shizi-memo://asset/...)` 卡片；侧栏 AI 助手在 mock 模型下流式返回并可插入笔记；资料 tab 能搜索、打开保存的侧栏网页（`noteWebState()` 返回标题/URL）并内嵌显示；切换 tab/收起侧栏后原生网页隐藏；420px 下六个视图全部可见、工具栏横向滚动且页面无横向溢出。本地验证脚本：`tools/memo-notes-probe.mjs`。
起始页探针：写入旧 `start-clean-todos` 并关闭所有标签 → 起始页待办显示该条、旧 localStorage 被清空；起始页不再出现番茄钟小组件。

## 9. 不要做

- 不要为随身窗口再写第二套对话/网页逻辑（共用 `chat` 与 `WebContentsView`）。
- 不要给 `WebContentsView` 之外的区域放需要交互的长浮层（会被原生视图盖住）。
- 不要在头部 CSS 改动后忘了让 `companion:web-top` 重新上报。
- 不要绕过 `agendaNotifier` 在渲染层直接发通知：窗口关掉后提醒就没了，也没法去重。
- 不要重新引入第二套「计时器」状态：单次计时统一走倒计时的快速计时。
