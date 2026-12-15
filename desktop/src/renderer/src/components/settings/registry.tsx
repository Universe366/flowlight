import type { ComponentType } from 'react';
import {
  Blocks,
  Bot,
  DatabaseBackup,
  Globe,
  Keyboard,
  MessageSquareText,
  Mic,
  Palette,
  PanelRight,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  Type
} from 'lucide-react';

export interface SettingsGroup {
  id: string;
  label: string;
  description: string;
  /** 导航分组标题（借 Cherry Studio：分组标题 + 一页一件事） */
  navGroup: string;
  /** 首次进入该分组时的 2–3 条上手提示。 */
  tips: string[];
  icon: ComponentType<{ size?: number | string; className?: string }>;
}

export const SETTINGS_GROUPS: SettingsGroup[] = [
  {
    id: 'general',
    label: '启动与窗口',
    description: '启动、主页、窗口、默认浏览器与网络代理',
    navGroup: '基础',
    tips: ['启动行为下次启动生效；主页按钮可单独指定网址。', '代理影响内置浏览器、AI 请求与联网检索。'],
    icon: Settings
  },
  {
    id: 'appearance',
    label: '外观与布局',
    description: '主题、配色、密度、材质、侧栏与标签布局',
    navGroup: '基础',
    tips: ['想要更紧凑：密度改成紧凑。', '标签栏默认在左侧，可改回顶部或隐藏。'],
    icon: Palette
  },
  {
    id: 'shortcuts',
    label: '快捷键',
    description: '应用内与全局热键',
    navGroup: '基础',
    tips: ['点右侧按键即可重新录制；冲突会标红。'],
    icon: Keyboard
  },
  {
    id: 'browser',
    label: '浏览器',
    description: '地址栏、搜索引擎、工具栏、阅读与站点权限',
    navGroup: '基础',
    tips: ['地址栏默认必应，可换 B 站 / Google / 自定义模板。', '站点权限可以逐条撤销，不用清空全部浏览数据。'],
    icon: Globe
  },
  {
    id: 'ai',
    label: 'AI 平台与模型',
    description: '服务商、Key、模型与连接测试',
    navGroup: 'AI',
    tips: ['先选一个 OpenAI 兼容或 Anthropic 平台，填 Base URL、模型和 Key，点「测试连接」。', '模型能力覆盖放在高级里，普通使用不用动。'],
    icon: Bot
  },
  {
    id: 'chat',
    label: '对话与提示词',
    description: '对话上下文、默认模型与总结提示词模板',
    navGroup: 'AI',
    tips: ['对话读多少页上下文在这里；提示词模板只影响总结，不影响闲聊。'],
    icon: MessageSquareText
  },
  {
    id: 'aiTools',
    label: '联网与图片',
    description: '联网检索平台、网页读取与图片生成',
    navGroup: 'AI',
    tips: ['联网检索需要单独配置搜索和读取服务。', '图片生成和对话模型分开配置。'],
    icon: Search
  },
  {
    id: 'speech',
    label: '语音识别与朗读',
    description: 'ASR、语音输入与文字朗读',
    navGroup: '语音与文字',
    tips: ['没有官方字幕时，先用「语音识别」把音轨转成字幕。', '朗读和语音输入是两套独立设置。'],
    icon: Mic
  },
  {
    id: 'text',
    label: '文字识别与校对',
    description: 'OCR、校对规则与术语表',
    navGroup: '语音与文字',
    tips: ['OCR 只负责把图片变成文字；术语表用于修正专有名词。'],
    icon: Type
  },
  {
    id: 'edgeDock',
    label: '随身与贴边',
    description: '使用方式、随身窗口、贴边收起与常驻图标',
    navGroup: '桌面与扩展',
    tips: ['先用「使用方式」选重心：主窗口优先或随身优先。', '随身窗口贴边后只留一条细边，鼠标移上去才出来。'],
    icon: PanelRight
  },
  {
    id: 'extensions',
    label: 'MCP 与技能',
    description: 'MCP 服务、资源、工具与技能包',
    navGroup: '桌面与扩展',
    tips: ['MCP 危险工具默认逐次确认，不会静默执行。', '技能是本地提示词/工具包，不授予应用权限。'],
    icon: Puzzle
  },
  {
    id: 'integrations',
    label: '插件与集成',
    description: '应用插件、浏览器扩展、桥与 Agent',
    navGroup: '桌面与扩展',
    tips: ['插件 UI 运行在隔离 iframe 里，拿不到应用权限。', '浏览器扩展走本机桥连接，适合自动化和外部程序。'],
    icon: Blocks
  },
  {
    id: 'data',
    label: '数据与备份',
    description: '数据目录、备份恢复、清理与用量',
    navGroup: '数据',
    tips: ['换电脑前用「备份数据」导出设置、字幕库、对话与用量。', '用量按模型价格估算，实际以服务商账单为准。'],
    icon: DatabaseBackup
  },
  {
    id: 'about',
    label: '更新与诊断',
    description: '版本更新、运行环境、日志与诊断包',
    navGroup: '数据',
    tips: ['更新只走 GitHub Releases。', '诊断包会带日志和库统计，不含 API Key。'],
    icon: RefreshCw
  }
];

export function settingsGroup(id: string): SettingsGroup | undefined {
  return SETTINGS_GROUPS.find((group) => group.id === id);
}

export interface SettingsSearchItem {
  id: string;
  label: string;
  group: string;
  keywords: string[];
}

/**
 * 设置项注册表：每个可被搜索到的设置项在这里登记所属分组与关键词。
 * 设置页顶部的搜索框只读这份注册表，不直接硬编码功能名。
 */
export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  { id: 'default-browser', label: '默认浏览器', group: 'general', keywords: ['default browser', '浏览器注册', 'ShiziHTML'] },
  { id: 'home-page', label: '主页与启动页', group: 'general', keywords: ['主页', 'home', 'start', '启动'] },
  { id: 'startup', label: '启动行为', group: 'general', keywords: ['开机启动', '启动', 'random'] },
  { id: 'proxy', label: '网络代理', group: 'general', keywords: ['proxy', '代理', '网络'] },
  { id: 'theme', label: '主题与配色', group: 'appearance', keywords: ['theme', 'dark', '配色', '深浅色'] },
  { id: 'density', label: '界面密度与字号', group: 'appearance', keywords: ['density', 'font', '字号', '紧凑'] },
  { id: 'tab-layout', label: '标签栏与侧栏布局', group: 'appearance', keywords: ['tab', 'sidebar', '垂直标签', '侧栏'] },
  { id: 'shortcuts', label: '快捷键与全局热键', group: 'shortcuts', keywords: ['shortcut', 'hotkey', '快捷键', '热键'] },
  { id: 'search-engine', label: '搜索引擎与地址栏', group: 'browser', keywords: ['search', '地址栏', '搜索引擎'] },
  { id: 'download-dir', label: '浏览器下载目录', group: 'browser', keywords: ['download', '下载', '保存位置'] },
  { id: 'site-permissions', label: '站点权限与阅读', group: 'browser', keywords: ['permission', '站点权限', '阅读'] },
  { id: 'ai-platform', label: 'AI 平台与 API Key', group: 'ai', keywords: ['api key', '模型', 'platform', '服务商'] },
  { id: 'chat-context', label: '对话上下文', group: 'chat', keywords: ['chat', '上下文', '上下文长度'] },
  { id: 'prompt-templates', label: '提示词模板', group: 'chat', keywords: ['prompt', '模板', '总结'] },
  { id: 'web-search', label: '联网检索与网页读取', group: 'aiTools', keywords: ['search', '联网', '读取'] },
  { id: 'image-generation', label: '图片生成', group: 'aiTools', keywords: ['image', '绘图', '图片'] },
  { id: 'asr', label: '语音识别（ASR）', group: 'speech', keywords: ['asr', 'whisper', '转录', '语音识别'] },
  { id: 'tts', label: '文字朗读与语音输入', group: 'speech', keywords: ['tts', '朗读', '语音输入'] },
  { id: 'ocr', label: 'OCR 与校对', group: 'text', keywords: ['ocr', '识别', '校对', '术语表'] },
  { id: 'usage-profile', label: '使用方式（随身优先 / 主窗口优先）', group: 'edgeDock', keywords: ['usage', '随身', '贴边', '使用方式'] },
  { id: 'companion-window', label: '随身窗口与贴边', group: 'edgeDock', keywords: ['companion', '贴边', '停靠', '置顶'] },
  { id: 'mcp', label: 'MCP 服务与技能', group: 'extensions', keywords: ['mcp', 'skill', '技能', '工具'] },
  { id: 'plugins', label: '插件、扩展与桥', group: 'integrations', keywords: ['plugin', '扩展', 'bridge', 'agent'] },
  { id: 'data-dir', label: '数据目录与本地数据库', group: 'data', keywords: ['data', '目录', '数据库', 'library.db'] },
  { id: 'storage-categories', label: '分类存储位置与清理', group: 'data', keywords: ['存储', '分类', '迁移', '缓存', '清理'] },
  { id: 'backup-restore', label: '备份与恢复', group: 'data', keywords: ['backup', '备份', '恢复'] },
  { id: 'updates', label: '版本更新', group: 'about', keywords: ['update', '更新', 'release'] },
  { id: 'diagnostics', label: '日志与诊断包', group: 'about', keywords: ['log', '诊断', '日志'] }
];

export function searchSettingsItems(query: string): SettingsSearchItem[] {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return [];
  return SETTINGS_SEARCH_ITEMS.filter((item) => {
    const group = settingsGroup(item.group);
    return (
      item.label.toLowerCase().includes(needle) ||
      item.keywords.some((keyword) => keyword.toLowerCase().includes(needle)) ||
      (group ? (group.label + ' ' + group.description).toLowerCase().includes(needle) : false)
    );
  }).slice(0, 12);
}
