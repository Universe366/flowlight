export type CompanionActionId =
  | 'new-note'
  | 'new-task'
  | 'new-countdown'
  | 'new-chat'
  | 'toggle-pin'
  | 'open-settings'
  | 'main-window';

export interface CompanionActionDefinition {
  id: CompanionActionId;
  /** 动态标签：例如置顶按钮随状态切换 */
  label: (pinned: boolean) => string;
  hint: string;
  /** 参与快捷命令搜索的关键词 */
  keywords: string[];
}

/**
 * 随身窗口动作注册表：新增动作先在这里登记，快捷命令面板按此渲染。
 * 运行逻辑由宿主实现（main-window / open-settings / new-* 等）。
 */
export const COMPANION_ACTION_DEFS: CompanionActionDefinition[] = [
  { id: 'new-note', label: () => '新建笔记', hint: '打开一篇空白笔记', keywords: ['note', '笔记', '新建'] },
  { id: 'new-task', label: () => '新建任务', hint: '安排一个时间段', keywords: ['task', '任务', '新建'] },
  { id: 'new-countdown', label: () => '新建倒计时', hint: '到点提醒', keywords: ['timer', 'countdown', '倒计时'] },
  { id: 'new-chat', label: () => '新建对话', hint: '开始一段新的随身对话', keywords: ['chat', '对话', '新建'] },
  { id: 'toggle-pin', label: (pinned) => (pinned ? '取消窗口置顶' : '窗口置顶'), hint: '让随身窗口总在最前', keywords: ['pin', '置顶'] },
  { id: 'open-settings', label: () => '打开设置', hint: '完整设置中心', keywords: ['settings', '设置'] },
  { id: 'main-window', label: () => '打开主窗口', hint: '资料库 / 设置 / 插件', keywords: ['main', '主窗口', '资料库'] }
];

export function companionActionById(id: CompanionActionId): CompanionActionDefinition | undefined {
  return COMPANION_ACTION_DEFS.find((item) => item.id === id);
}
