# 随身窗口（Companion）

> 适用版本：桌面 0.224.1+。随身窗口是浏览器与对话的日常入口；主窗口只负责资料库、设置与插件。
> 改这一块之前先读本文和 [ARCHITECTURE.md](ARCHITECTURE.md) 第 13.21 / 13.22 节。

## 1. 角色

- 随身窗口 = 轻量浏览器（多标签、地址栏、查找、倍速、缩放）+ 对话；贴边收起后只留 6px 细边。
- 关闭按钮 = 收进细边，不销毁窗口；只有设置里关掉「贴边收起」才会真正关闭。
- 主窗口仍由托盘 / 随身窗口「更多」菜单进入，用于资料库、设置、插件与批量任务。

## 2. 模块

| 文件 | 职责 |
|---|---|
| `main/companion.ts` | 窗口生命周期、对话/网页投递、贴边/置顶/会话状态联动 |
| `main/companionTabs.ts` | 多标签、地址栏数据、查找、倍速/缩放、音频/静音、休眠、拖动排序 |
| `main/companionSession.ts` | `userData/companion-session.json`：标签 URL 与活动下标 |
| `main/companionDock.ts` + `companionDockMath.ts` | 四边贴边、细边命中、动画、自动收起 |
| `main/mainWindowShow.ts` | 主窗口按需加载与动作排队 |
| `renderer/src/CompanionWindow.tsx` + `companion.css` | 标题栏、标签栏、地址栏、对话、起始页、浮层 |
| `main/pageTheme.ts` | 网页深浅色（与主窗口共用） |

## 3. 头部高度契约（重要）

- 标题栏 `40px`；网页头部 = 标签栏 `32px` + 间距 `6px` + 地址栏 `34px`（错误条出现时再 +24px）。
- **原生网页视图的顶部由渲染层实测后上报**：`.companion-web-head` 的 `getBoundingClientRect().bottom` 经 `companion:web-top` 发给主进程，`companionTabs.setCompanionWebTop()` 更新并重排视图。
- 不要重新写死 `WEB_TOP`。任何改变头部高度的 CSS 都必须保证渲染层能测到（元素在 `.companion-web-head` 内）。
- 原生视图会盖住渲染层；头部以下的浮层要么用 Electron 原生 `Menu`，要么先 `companionTabVisible(false)` 隐藏网页视图（搜索设置浮层就是这么做的）。

## 4. 标签生命周期

- `+` 创建**空白标签**（无原生视图），地址栏聚焦；首次导航时才创建 `WebContentsView`。
- `target=_blank` / `window.open` 通过 `setWindowOpenHandler` 变成同一窗口的新标签。
- 标签关闭后 URL 进 `closedUrls`（最多 10 个），`Ctrl+Shift+T` 重开。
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

## 6. 设置项

| 字段 | 含义 |
|---|---|
| `startSurface: 'main' \| 'companion'` | 启动面；随身模式延迟加载主窗口 |
| `companionEdgeDock` | 关闭按钮收进细边 / 自动贴边 |
| `companionDockEdge` | 标题栏「贴边」与快捷键使用的边 |
| `companionRestoreTabs` | 打开时恢复上次标签 |
| `companionSiteZoom` | 站点缩放记忆 |
| `mediaRate` / `mediaSiteRates` / `mediaRememberSite` | 倍速与站点记忆（与主窗口共用） |

## 7. 验证

```bash
cd desktop
npm run check
npm run smoke
npm run build
```

真实探针建议：打开两个标签 → 关闭/重开应用验证会话恢复；页面内把 `playbackRate` 重置为 1 后仍应为设定值；`window.open` 应变成新标签；关闭按钮后 `docked=true / hidden=true` 且进程仍存活；改头部 CSS 后确认网页视图与地址栏不重叠。

## 8. 不要做

- 不要为随身窗口再写第二套对话/网页逻辑（共用 `chat` 与 `WebContentsView`）。
- 不要给 `WebContentsView` 之外的区域放需要交互的长浮层（会被原生视图盖住）。
- 不要在头部 CSS 改动后忘了让 `companion:web-top` 重新上报。
