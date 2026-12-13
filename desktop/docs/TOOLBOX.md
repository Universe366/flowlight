# 小工具（Toolbox）

> 适用版本：桌面 0.227.0+。独立窗口，入口：托盘「小工具」、
> 随身窗口「更多」、设置「文件中转站与小工具」。

## 1. 角色

摸鱼 / 日常小工具窗口，内置计算器、取色卡、转盘、随机数、骰子、硬币、密码生成器；
用户可以基于内置类型保存自己的工具（例如「今天吃什么」转盘），保存在 localStorage。
它也可以作为随身窗口的顶层视图嵌入使用（无顶栏，和对话 / 网页 / 任务并列）。

## 2. 模块

| 文件 | 职责 |
|---|---|
| `main/toolboxWindow.ts` | 单例无边框窗口，加载 `?window=toolbox` |
| `main/ipc/toolbox.ts` | `toolbox:open / minimize / close` |
| `renderer/src/ToolboxWindow.tsx` + `toolbox.css` | 左侧工具列表 + 右侧工作区、自定义工具 |
| `renderer/src/components/tools/ColorCardTool.tsx` + `color-card.css` | 取色卡：颜色格式、配色、渐变、对比度、图片取色、色板收藏 |
| `shared/color.ts` | 颜色转换 / 对比度 / 配色 / 渐变纯函数（有单测） |

## 3. 工具

- **计算器**：递归下降解析，支持 `+ - * / ( )`、小数、百分号、正负号、退格/清空、键盘输入；不用 `eval` / `new Function`。
- **转盘**：每行一个选项；canvas 绘制；`crypto.getRandomValues` 选角度，动画结束高亮结果。
- **随机数**：范围 / 个数 / 是否去重；crypto 拒绝采样，不用 `Math.random`。
- **骰子**：1–6 颗，点数与合计。
- **硬币**：正反面累计统计与百分比。
- **密码**：8–64 位，大小写/数字/符号开关，排除易混淆字符。
- **取色卡**（参考 Gitee Color_Card 的功能清单独立实现，未复制其 GPL 代码）：
  - 颜色值：HEX / RGB / HSL / HSB / CMYK / LAB，逐行复制；原生取色器与 HEX 输入；
  - 配色方案：同色系 / 邻近色 / 互补色 / 分离补色 / 三角 / 四角，2–10 色；
  - 渐变：起止色 + 2–16 阶，RGB / HSL 插值，复制 CSS；
  - 对比度：WCAG AAA / AA / AA Large / Fail，实时预览；
  - 图片取色：拖入/选择图片，点击任意像素取色，量化提取最多 6 个主色；
  - 色板收藏：localStorage（最多 60 组），可命名、导入/导出 JSON、作为渐变；
  - 色板迁移：ASE（Adobe）、GPL（GIMP/Inkscape）、CSS 变量、JSON、纯 HEX 的导入导出；
    支持拖放文件和「粘贴色值」（HEX 列表 / Coolors 链接 / CSS / JSON）；
  - 明度色阶 50–900、8 组场景色板 + Tailwind 常用色快速取色。
- **自定义工具**：选内置类型 + 名称 + 参数，保存为 `localStorage['toolbox-custom-tools']`（最多 50 个），可删除。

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

- 自定义工具只支持新建/删除，不支持编辑；
- 自定义工具存 localStorage，不进 `library.db` 备份；
- 无最小化按钮（IPC 已备好，需要时可补）。
