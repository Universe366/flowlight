# 小工具（Toolbox）

> 适用版本：桌面 0.233.0+。独立窗口，入口：托盘「小工具」、
> 随身窗口「更多」、设置「文件中转站与小工具」。

## 1. 角色

摸鱼 / 日常小工具窗口，内置计算器、取色卡、流程图/思维导图、小游戏、转盘、随机数、骰子、硬币、密码生成器、文本工具、二维码、时间工具；
用户可以基于内置类型保存自己的工具（例如「今天吃什么」转盘），保存在 localStorage。
它也可以作为随身窗口的顶层视图嵌入使用（无顶栏，和对话 / 网页 / 任务并列）。

## 2. 模块

| 文件 | 职责 |
|---|---|
| `main/toolboxWindow.ts` | 单例无边框窗口，加载 `?window=toolbox` |
| `main/ipc/toolbox.ts` | `toolbox:open / minimize / close` |
| `renderer/src/ToolboxWindow.tsx` + `toolbox.css` | 左侧工具列表 + 右侧工作区、自定义工具 |
| `renderer/src/components/tools/ColorCardTool.tsx` + `color-card.css` | 取色卡主界面 |
| `renderer/src/components/tools/color-card/*` | 精确调整、工作色板、颜色史、色板编辑与本地存储模型 |
| `renderer/src/components/DiagramTool.tsx` + `components/MemoDiagramStudio.tsx` | 独立图表工作台（流程图/思维导图），支持 AI 生成与修改 |
| `main/diagramAi.ts` + `main/ipc/diagram.ts` | 图表 AI 生成/修改（`diagram:ai`，只输出 Mermaid 源码） |
| `renderer/src/components/tools/GamesTool.tsx` | 小游戏：俄罗斯方块、贪吃蛇、2048、吃豆人 |
| `shared/color.ts` | 颜色转换 / OKLCH / 色盲模拟 / 对比度 / 配色 / 渐变纯函数（有单测） |

## 3. 工具

- **计算器**：递归下降解析，支持 `+ - * / ( )`、小数、百分号、正负号、退格/清空、键盘输入；不用 `eval` / `new Function`。
- **转盘**：每行一个选项；canvas 绘制；`crypto.getRandomValues` 选角度，动画结束高亮结果。
- **随机数**：范围 / 个数 / 是否去重；crypto 拒绝采样，不用 `Math.random`。
- **骰子**：1–6 颗，点数与合计。
- **硬币**：正反面累计统计与百分比。
- **密码**：8–64 位，大小写/数字/符号开关，排除易混淆字符。
- **文本工具**：字数统计（字符/不含空白/中文/英文单词/行/段落）、大小写转换、JSON 格式化/压缩、Base64 编解码（UTF-8）、URL 编解码；全部本地离线处理，支持结果复制与「结果 ↔ 输入」互换。
- **二维码**：文字/网址生成二维码，可调尺寸（200–480px）与容错等级（L/M/Q/H），支持复制图片到剪贴板与保存 PNG（`file:save-text` base64）；使用 `qrcode` 本地生成，不上传内容。
- **时间工具**：实时显示当前本地/UTC 时间与秒级/毫秒级时间戳；Unix 时间戳（秒或毫秒自动识别）↔ 本地/UTC/ISO 日期互转，支持一键填入当前时间与复制结果。
- **图表工作台（流程图 + 思维导图融合）**：同一份节点/连线数据、同一画布，可在「思维导图 / 流程图」自动布局间随时切换，不再分开录入；新增思维导图/流程图/会议纪要/项目计划模板；双击画布空白处新建节点，双击节点原地改名，拖动节点右侧圆点连线；选中节点后 Tab 加子节点、Enter 加同级、Delete 删除、F2 改名、↑↓ 切换节点；右侧属性面板只编辑当前选中节点/连线（文字、形状、起终点、线型、箭头、标签）；支持撤销/重做（Ctrl+Z / Ctrl+Shift+Z）、可视化与 Mermaid 源码两种编辑视图（源码可粘贴后一键应用）、导出 PNG/SVG/Mermaid/Markdown/OPML/JSON；支持 AI 按描述生成或修改当前图表；内容保存在 `localStorage['toolbox-diagram-source']`。同一图表工作台也复用于笔记与白板。
- **小游戏**：俄罗斯方块、贪吃蛇、2048、吃豆人；支持键盘与触屏方向键，最高分保存在 `localStorage['toolbox-game-best-*']`，当前游戏保存在 `toolbox-game`；全部本地运行，不联网。
- **取色卡**（参考 Gitee Color_Card 的功能清单独立实现，未复制其 GPL 代码）：
  - 颜色值：HEX / RGB / HSL / HSB / CMYK / LAB / OKLCH，逐行复制；原生取色器、屏幕吸管与 HEX 输入；
  - 精确调整：RGB / HSL 滑杆 + 数字输入双向同步；
  - 工作色板：锁定、随机（空格）、拖拽排序、增删/清空/恢复，并支持正常 / 红 / 绿 / 蓝色盲预览；
  - 颜色史：最近 24 个颜色持久化到 localStorage，可回设或复制；
  - 配色方案：同色系 / 邻近色 / 互补色 / 分离补色 / 三角 / 四角，2–10 色；
  - 渐变：起止色 + 2–16 阶，RGB / HSL 插值，复制 CSS；
  - 对比度：WCAG AAA / AA / AA Large / Fail，实时预览；
  - 图片取色：拖入/选择图片，点击任意像素取色，量化提取最多 6 个主色；
  - 色板收藏：localStorage（最多 60 组），可改名、加色、删色、拖拽排序、导入/导出、作为渐变；
  - 色板迁移：ASE（Adobe）、GPL（GIMP/Inkscape）、CSS 变量、Tailwind config、JSON、纯 HEX 的导入导出；
    支持拖放文件和「粘贴色值」（HEX 列表 / Coolors 链接 / CSS / JSON）；
  - 明度色阶 50–900、8 组场景色板 + Tailwind 常用色快速取色。
- **代码工具**：自己写 HTML / CSS / JavaScript，保存为 `localStorage['toolbox-code-tools']`（最多 20 个，单个 200KB），在 `sandbox="allow-scripts allow-forms allow-modals"` 的 iframe 里运行，不接触 Node 或应用数据；支持编辑、删除、刷新。
- **快捷工具**：选内置类型 + 名称 + 参数，保存为 `localStorage['toolbox-custom-tools']`（最多 50 个），适合固定选项的转盘、固定范围的随机数；它不是可执行代码。
- **显示与排序**：侧栏「工具 → 管理」可隐藏任意内置工具/代码工具/快捷工具、拖拽调整顺序，顺序与隐藏状态存 `toolbox-order` / `toolbox-hidden`；当前使用的工具会存 `toolbox-active`，切换随身视图后回来仍停在刚才的工具；窄窗口改为多行换行，不再出现横向滚动条。
- **编辑**：鼠标悬停代码工具或快捷工具可编辑、删除，不必删掉重建。

## 4. 验证

```bash
cd desktop
npm run check
npm run build
npm run smoke
```

真实探针：`node tools/new-windows-probe.mjs` 覆盖窗口渲染、7+8=15、内置工具列表、
取色卡的颜色格式/配色/对比度渲染、便签新建/编辑/自动保存（43/43）。

## 5. 已知限制

- 代码工具与快捷工具存 localStorage，不进 `library.db` 备份；
- 代码工具运行在 iframe，不能用 Node、不能访问父页面；需要系统能力请写插件；
- 无最小化按钮（IPC 已备好，需要时可补）。
