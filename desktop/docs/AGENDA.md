# 任务 / 倒计时 / 专注（Agenda）

> 适用版本：桌面 0.225.0+。这是随身窗口第三个视图的维护说明；
> 随身窗口本身见 [COMPANION.md](COMPANION.md)，UI 规范见 [../../docs/UI-SYSTEM.md](../../docs/UI-SYSTEM.md) 第 19 节。

## 1. 角色

随身窗口的「任务」是与「对话」「网页」同级的顶层视图，内含三个分段：

- **任务**：时间段（开始 + 结束，可跨天），支持提前提醒、重复、分组、标签、子任务；
- **倒计时**：一个目标时间点，到点提醒；
- **专注**：番茄钟（单次计时已并入倒计时）。

它不是独立 BrowserWindow。入口：携带窗口标题栏「任务」、随身窗口「更多」、托盘「任务与倒计时」、桌宠「任务与倒计时」。

## 2. 数据

数据库仍是 `library.db`，迁移在 `src/main/migrations.ts`：

| 表 / 字段 | 说明 |
|---|---|
| `agenda_items` | 任务与倒计时。migration 11 建表；12 加 `lead_minutes` / `repeat_kind`；13 加 `group_name` / `tags` / `completed_at` / `repeat_mode`；14 加 `repeat_interval` / `repeat_unit` |
| `agenda_subtasks` | 任务下的勾选清单；migration 14 加 `parent_id`，支持多层嵌套 |
| `focus_state` | 单行（id=1）：番茄钟状态、自定义工作/短休/长休分钟数；旧 `mode='timer'` 仅作兼容 |
| `focus_sessions` | 已完成的专注时段，用于统计 |

- `kind`：`task` / `countdown`；
- `repeat_kind`：`daily` / `weekdays` / `weekly` / `monthly` / `interval`；
- `repeat_interval` + `repeat_unit`（`day`/`week`/`month`）用于 `interval`；
- `repeat_mode`：`complete`（完成时生成下一段）/ `schedule`（到点自动生成下一段）；
- `start_notified` / `end_notified` 保证重启不重复提醒；
- `completed_at` 供统计；自动推进的旧段不写完成时间，避免把习惯型任务算成“今天完成”。

## 3. 模块

| 文件 | 职责 |
|---|---|
| `main/library/agenda.ts` | 任务/倒计时 CRUD、子任务树、重复推进、统计 |
| `main/library/focus.ts` | 计时器/番茄钟单例、暂停/继续、阶段切换、专注记录 |
| `main/ipc/agenda.ts` / `main/ipc/focus.ts` | IPC 注册 |
| `main/agendaNotifier.ts` | 每 15 秒扫描：任务提醒、倒计时、专注阶段结束；调用自动推进 |
| `main/quitReminders.ts` | 应用完全退出后的无窗口提醒助手 |
| `main/agendaMigration.ts` | 桌宠旧待办一次性合并 |
| `main/agendaAi.ts` + `shared/agendaAiParse.ts` | 规则解析失败时调用已配置 AI，并校验 JSON |
| `shared/agenda.ts` | 阶段、排序、重复推进、专注阶段常量等纯函数 |
| `shared/agendaParse.ts` | 规则型自然语言解析 |
| `renderer/src/components/CompanionAgenda.tsx` | 列表、快速添加、筛选、表单、子任务树 |
| `renderer/src/components/CompanionFocus.tsx` | 计时器/番茄钟视图 |
| `renderer/src/components/CompanionAgendaStats.tsx` | 统计与回顾弹层 |

## 4. 提醒规则

- 任务开始：`start_at - lead_minutes`；任务结束：`end_at`；
- 倒计时：`end_at - lead_minutes`；
- 提前窗口已经过去时，下一次扫描补发一次，不会被吞掉；
- 通知标记写库，重启不重复；改时间会重置标记，只改标题不会；
- 点击通知打开随身窗口并切到任务页 / 专注页；
- 到点除了系统通知，还会让随身窗口播放三音一组、重复两轮的提示音；窗口不可用时退回系统 `shell.beep()` 三连（Windows 通知被“请勿打扰”/通知设置静音时仍能听见）；可在设置「通用」里关闭「到点提示音」；
- 完全退出后的提醒助手同样会三连 beep，并延迟 1.2s 退出以保证响完；
- `repeat_mode = schedule` 的任务在结束提醒之后自动生成下一段，旧段标记完成但 `completed_at` 为空。

## 5. 完全退出后的提醒

`before-quit` 调 `prepareQuitReminders()`：

1. 收集未来 30 天未发送的任务/倒计时提醒，以及当前正在运行的专注阶段；
2. 写 `userData/quit-reminders.json`；
3. 派生一个隐藏的 Electron 助手（同 exe，参数 `--reminder-helper <file>`）；
4. 助手按时间发系统通知，最后一个提醒结束后删除文件并退出；
5. 应用下次启动先 `stopQuitReminderHelper()`，避免重复。

注意：这是“界面完全退出 + 隐藏助手进程”，不是绝对零进程；只覆盖 30 天内；助手通知点击暂不打开应用；番茄钟退出后只提醒当前阶段，不会后台继续切阶段。

助手进程的 cwd 必须是真实目录（`app.getPath('userData')`）。打包后 `app.getAppPath()` 指向 `app.asar` 文件，拿来当 cwd 会抛 ENOENT 并弹报错窗口。

## 6. AI 快速添加

- 先走 `parseAgendaQuickAdd`（规则）；
- 规则返回 null 才调 `parseAgendaWithAi`，用 `platformForTask('quick')`，没有 Key 会立即报错；
- AI 输出经 `parseAgendaAiJson` 校验：标题、时间必须在未来、重复/标签/分组范围；
- 只有用户按“添加”才发请求，不会后台跑。

## 7. 桌宠 / 起始页合并

- 桌宠旧 `settings.general.petTodos` 在启动时由 `agendaMigration.ts` 导入，随后清空；
- 起始页旧 `start-clean-todos` 在 `StartPageClean` 挂载时一次性导入 agenda，并清空 localStorage；
- 起始页待办小部件读写 agenda；
- 起始页番茄钟小部件已移除（在起始页不方便操作），专注统一在随身窗口。
- 单次计时不再单独维护：倒计时视图的「快速计时」一键创建 N 分钟后的提醒，和倒计时共用同一张表、同一套通知。
- 随身「灵动岛」（0.231.0 起）：独立置顶小窗悬在随身窗口上方，不占任务页/其他视图的布局；显示时间、日期、最近的倒计时（可展开看全部倒计时、专注、当前/下一项任务），点击条目跳到对应分段。详见 [COMPANION.md](COMPANION.md) 第 7 节。
- 倒计时支持自定义时长：快速计时右侧输入 1–1440 分钟后开始，不再只能选固定档位或设终止时间。
- 倒计时表单（0.230.0 起）默认「按时长」：天 / 小时 / 分钟三个数字框（天 0–365、小时 0–23、分钟 0–59）+ 15 分钟 / 30 分钟 / 1 小时 / 2 小时 / 24 小时快捷按钮，并实时显示「将在 今天 15:25 提醒你」；切换「指定时间」可用 1 小时后 / 3 小时后 / 明天 9:00 / 后天 9:00 或自定义日期时间面板。
- 任务的开始/结束与倒计时的指定时间不再使用原生 `datetime-local`：改为自定义 `AgendaDateTimePicker`（`lib/agendaPicker.ts` 提供月历网格与友好时间标签）。面板含今天/明天/后天/下周一/7 天后快捷日期、周一开头的 6×7 月历、上/下月切换、小时/分钟下拉（分钟每 5 分钟一档并保留当前值），顶部实时显示「今天 14:00 / 明天 09:30」；选择任务开始时间晚于原结束时间时，结束时间按原时长自动顺延。
- 顶部快速添加、快速计时与筛选补齐了样式：420px 以下自定义计时自动换到下一行，不再挤成一团。
- 统计与回顾新增倒计时计划时长：今日/近 7 天/累计分钟数，按倒计时的（目标时间 − 创建时间）汇总，未完成的倒计时也计入。

## 8. 验证

```bash
cd desktop
npm run check
npm run build
npm run smoke
```

真实探针建议：

- 快速添加「明天 9:00-10:00 写周报 #工作 @项目」；
- 编辑成「每 2 周」，看标签「每 2 周」；
- 子任务三层缩进 0/12/24，删除父级级联；
- 番茄钟自定义 1/1/1，读数变 01:00；计时器自定义 2 分钟，读数 02:00；
- 创建 25 秒后的任务 → 退出应用 → 检查 `quit-reminders.json/.pid` 与助手自动退出；
- 起始页写入旧 `start-clean-todos` → 显示任务、旧 key 清空、番茄钟小组件不存在；
- 320×620 无横向溢出。
- 倒计时「按时长」填 1 小时 30 分钟 → 提交后 `endAt` 约等于当前时间 + 90 分钟；任务开始时间打开日期面板选「明天 09:30」→ 按钮显示「明天 09:30」，结束时间按原时长顺延。本地脚本：`tools/agenda-picker-probe.mjs`。

## 9. 截图

![任务列表](../../docs/screenshots/companion-agenda.png)
![多层子任务](../../docs/screenshots/companion-agenda-subtasks.png)
![每 N 周重复](../../docs/screenshots/companion-agenda-repeat.png)
![专注视图](../../docs/screenshots/companion-focus.png)
![统计与回顾](../../docs/screenshots/companion-agenda-stats.png)
![窄窗口专注](../../docs/screenshots/companion-focus-narrow.png)

## 10. 不要做

- 不要绕过 `agendaNotifier` 在渲染层直接发提醒；
- 不要在 `agenda_items` 上直接手改 `done` 而不维护 `completed_at` / 提醒标记；
- 不要把子任务做成第二张表或复用 `agenda_items` 的 kind；
- 不要改 `repeat_mode` 语义而不更新 `nextOccurrence` / 自动推进 / 测试；
- 不要在 AI 解析里跳过 `parseAgendaAiJson` 直接写库；
- 不要在退出助手里长期保存用户数据到 `artifacts` 或日志。
