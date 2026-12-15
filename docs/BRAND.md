# 流光品牌规范（2026-12 品牌升级）

## 品牌名称

- 中文名：**流光**
- 英文名：**Flowlight**（官方英文品牌名，用于安装目录、扩展英文名称与安装器英文标识；Liuguang 只是拼音转写，不再作为对外英文名）
- 定位：网页、字幕与笔记的随身工作台。
- 安装目录：Windows 默认使用 `%LOCALAPPDATA%\Programs\Flowlight`，不使用中文路径，避免命令行/脚本兼容问题。
- 原产品名「拾字」更名为「流光」；仓库已由 `Universe366/shizi` 更名为 `Universe366/flowlight`，但内部 appId `com.shizi.desktop`、数据目录兼容键与安装包内部标识 `shizi` 保持不变，避免打断更新与旧数据。

## 标识

- 图形：蓝紫渐变圆角方块 + 白色四角星芒 + 两颗小星点。
- 含义：光点与星芒代表“灵感、内容、AI”，流动的蓝紫渐变对应“流光”。
- 风格：年轻、干净、现代软件感；不使用纸页、中文大字、暖纸底等旧视觉符号。
- 图形资产：[docs/assets/brand/icon-512.png](assets/brand/icon-512.png)

## 色板

| 用途 | 色值 |
|---|---|
| 主色 / 强调色（流光靛蓝） | `#4F5BFF` |
| 品牌紫 | `#7C5CFF` |
| 图标渐变 | `#3568FF` → `#AE3EFF` |
| 浅色背景 | `#F5F6FB` |
| 浅色卡片 | `#FFFFFF` |
| 深色背景 | `#090C14` |
| 深色卡片 | `#121622` |
| 墨色文字 | `#14161D` |
| 深色文字 | `#F2F4FA` |

## 字体

- 界面正文：沿用系统 UI 字体栈（Segoe UI Variable / Microsoft YaHei / system-ui）。
- 品牌标题：微软雅黑 Bold；图标内不再使用汉字。

## 资产位置

| 资产 | 路径 |
|---|---|
| 应用图标（Windows ico） | `desktop/build/icon.ico`、`desktop/src/renderer/src/assets/app-icon.ico` |
| 扩展/托盘图标 | `shizi-extension/icons/icon16/32/48/128.png`（托盘由 `sync:bridge` 复制） |
| 安装器侧栏 164×314 | `desktop/build/installerSidebar.bmp` |
| 卸载器侧栏 164×314 | `desktop/build/uninstallerSidebar.bmp` |
| 安装器顶部 150×57 | `desktop/build/installerHeader.bmp` |
| 安装欢迎页横幅 460×100 | `desktop/build/installerWelcome.bmp` |

## 安装 / 卸载界面

- 安装欢迎页使用深色渐变品牌横幅、新图标、产品名与一句话定位。
- 卸载页使用同一套深色侧栏、流光影调，并保留“彻底清理 / 保留个人数据”的明确选择。
- 所有文案统一使用「流光」，旧「流光」只用于向下兼容与历史迁移。
