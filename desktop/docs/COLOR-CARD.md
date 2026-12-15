# 取色卡（Color Card）

> 适用版本：桌面 0.231.0+。入口：小工具窗口左侧「取色卡」，随身窗口的「工具」视图里同样可用。

## 1. 角色

面向摄影 / 设计场景的本地取色与配色工具：从图片取色、查看多种色彩空间、生成配色与渐变、
检查对比度、收藏色板，并和常见专业软件交换色板文件。全部在本机完成，不联网、不注册。

功能清单参考 Gitee [HxiaoStudio/Color_Card](https://gitee.com/HxiaoStudio/Color_Card)
的公开 README，但代码为独立实现，未复制其 GPL-3.0 源码。

## 2. 功能

| 模块 | 能力 |
|---|---|
| 颜色值 | HEX / RGB / HSL / HSB / CMYK / LAB / OKLCH，逐行复制；系统取色器 + HEX 输入 |
| 屏幕吸管 | 自带全屏取色覆盖层：冻结屏幕、跟随鼠标显示 15×15 放大镜与 HEX/色块，单击确认；Esc 取消 |
| 精确调整 | 当前颜色的 RGB（0–255）与 HSL（H 0–360、S/L 0–100）滑杆 + 数字输入，双向同步 |
| 工作色板 | 按配色方案生成初始候选；锁定、随机（空格）、拖拽排序、添加/删除/清空/恢复；2–12 色 |
| 颜色史 | 最近使用/取色最多 24 个，localStorage 持久化，可回设为当前色或复制 |
| 色盲模拟 | 正常 / 红色盲 / 绿色盲 / 蓝色盲 预览当前工作色板 |
| 配色方案 | 同色系、邻近色、互补色、分离补色、三角、四角；2–10 色 |
| 明度色阶 | 固定色相，生成 10 级 50–900 色阶，可整组复制/收藏 |
| 渐变 | 起止色、2–16 阶，RGB / HSL 插值，复制 CSS |
| 对比度 | WCAG AAA / AA / AA Large / Fail，实时前景/背景预览 |
| 图片取色 | 拖入/选择图片，点击像素取色；量化提取最多 6 个主色 |
| 色板收藏 | localStorage（最多 60 组），改名、加当前色、删单色、拖拽排序、复制/导入/导出、作为渐变 |
| 快速取色 | 8 组场景色板 + Tailwind 常用色 |

## 3. 导入 / 导出（迁移）

「我的色板」支持文件导入、拖放导入和「粘贴色值」导入；导出支持六种格式。

| 格式 | 导入 | 导出 | 用途 |
|---|---|---|---|
| Adobe ASE（.ase） | 支持 RGB / CMYK / LAB / Gray；保留分组名 | 每组一个 group，RGB 色块 | Photoshop / Illustrator / InDesign |
| GIMP GPL（.gpl） | 保留 Name 与 RGB | 支持 | GIMP / Inkscape / Krita |
| CSS 变量 | 支持 --name: #hex 或任意 HEX | 输出 :root 变量 | 前端项目 |
| Tailwind config | — | 输出 theme.extend.colors 片段 | Tailwind 项目 |
| JSON | 支持本工具结构、字符串数组、name+colors | 支持 | 备份 / 跨设备迁移 |
| 纯 HEX / 文本 | 任意 HEX、Coolors 链接、逗号/换行分隔 | 每行一个 | 通用 |

- ASE 导出用 group start/end 包住每组色板，导入时组名作为色板名；未分组颜色归入「ASE 未分组」。
- ASE 是二进制大端格式，写入 RGB 分量（0–1）和 color type=2（normal/process）；
  导入兼容 RGB / CMYK / LAB / Gray 四种模型。
- 导入会按内容自动识别，不只看扩展名：ASEF 头、GIMP Palette、JSON、CSS 变量、HEX 文本。
- 导出 ASE / JSON 会包含全部收藏色板；GPL / CSS / TXT 会依次写出多组（部分软件只读第一组，迁移单组时建议只保留一组）。
- 色板收藏存在 localStorage 的 color-card-palettes，不随 library.db 备份；需要跨设备时请导出 JSON / ASE。

### 从其他软件迁移

1. Photoshop / Illustrator / InDesign：导出 .ase，在「我的色板 → 导入文件」选择即可；反向导出的 .ase 可直接在 Adobe 软件里打开。
2. GIMP / Inkscape / Krita：导出 .gpl 后导入；本工具也能读取它们的 GPL。
3. Coolors / Adobe Color 等网站：复制页面里的 HEX 列表或 Coolors 链接，点「粘贴色值」自动提取颜色。
4. 前端项目：导出 CSS 变量，或粘贴已有 --color-*: #hex。
5. 旧版备份：导出 JSON；换机后导入 JSON 即可恢复收藏。

## 4. 模块

| 文件 | 职责 |
|---|---|
| shared/color.ts | 颜色转换（RGB/HSL/HSV/CMYK/LAB/OKLCH）、色盲模拟、对比度、配色、渐变纯函数 |
| shared/colorFormats.ts | ASE / GPL / CSS / JSON / 文本的解析与序列化 |
| renderer/src/components/tools/ColorCardTool.tsx + color-card.css | 取色卡主界面 |
| renderer/src/components/tools/color-card/* | 精确调整、工作色板、颜色史、收藏色板编辑与本地存储模型 |
| renderer/src/ToolboxWindow.tsx | 内置工具注册表（kind = color） |

## 5. 验证

- shared/color.test.ts：转换往返、WCAG 分级、配色/渐变、Lab/OKLCH 参考值、色盲模拟；
- shared/colorFormats.test.ts：ASE 导出→导入、GPL 往返、JSON/CSS/HEX/Coolors 识别、扩展名识别；
- 真实探针 tools/new-windows-probe.mjs：取色卡渲染（颜色格式、配色、对比度）。

## 6. 已知限制

- 导入 .aco（Photoshop 旧色板）、Procreate .swatches 尚未支持；优先使用 ASE。
- ASE 只导出 RGB，CMYK/LAB 源色板导入后会转成 RGB 值。
- 图片主色提取是轻量量化，不做色彩聚类/K-means；对渐变或低对比图片可能少于 6 个。
- 色板收藏没有云同步，换设备请导出 JSON/ASE。
- 工作色板是当前会话状态，选中后需要点「收藏色板」才会写入 localStorage。
- 屏幕吸管使用主进程 desktopCapturer + 覆盖窗，不依赖 EyeDropper；多显示器时取光标所在屏幕，DPI 缩放由覆盖窗按 CSS 尺寸换算。
