import type { CompanionViewId } from './types';

export interface CompanionViewDefinition {
  id: CompanionViewId;
  label: string;
  description: string;
}

/**
 * 随身窗口顶层视图注册表：新增视图先在这里登记。
 * 主进程默认设置、设置页排序/隐藏、随身边栏与快捷命令面板都从这份定义取名称与顺序。
 */
export const COMPANION_VIEW_DEFS: CompanionViewDefinition[] = [
  { id: 'chat', label: '对话', description: '随身 AI 对话、历史与提示词模板' },
  { id: 'web', label: '网页', description: '紧凑浏览器、标签页、历史书签与下载' },
  { id: 'tasks', label: '任务', description: '任务、倒计时、专注与统计' },
  { id: 'memo', label: '笔记', description: '文档笔记、AI 助手、大纲与图表' },
  { id: 'whiteboard', label: '白板', description: '无限画布、手写、便签与图片批注' },
  { id: 'transfer', label: '中转站', description: '文件暂存、局域网分享与回收站' },
  { id: 'toolbox', label: '小工具', description: '计算器、取色卡、文本、二维码与时间工具' }
];

export const DEFAULT_COMPANION_VIEW_ORDER: CompanionViewId[] = COMPANION_VIEW_DEFS.map((item) => item.id);

export function companionViewLabel(id: CompanionViewId): string {
  return COMPANION_VIEW_DEFS.find((item) => item.id === id)?.label || id;
}
