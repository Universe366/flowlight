import type { BrowserToolbarItemId, BrowserToolbarSettings } from './types';

/** 地址栏右侧工具栏：顺序与隐藏状态都直接保存在设置里（拖动/右键隐藏即可）。 */
export const BROWSER_TOOLBAR_ITEMS: Array<{ id: BrowserToolbarItemId; label: string }> = [
  { id: 'speed', label: '播放倍速' },
  { id: 'bookmark', label: '收藏' },
  { id: 'startFavorite', label: '添加到起始页' },
  { id: 'downloads', label: '下载' },
  { id: 'library', label: '工作台' },
  { id: 'home', label: '主页' },
  { id: 'zoom', label: '缩放百分比' },
  { id: 'dark', label: '深色模式' },
  { id: 'settings', label: '设置' }
];

export const BROWSER_TOOLBAR_ITEM_IDS: BrowserToolbarItemId[] = BROWSER_TOOLBAR_ITEMS.map((item) => item.id);

export const DEFAULT_BROWSER_TOOLBAR: BrowserToolbarSettings = {
  back: true,
  forward: true,
  reload: true,
  engine: true,
  speed: true,
  zoom: true,
  bookmark: true,
  startFavorite: true,
  library: true,
  home: true,
  downloads: true,
  dark: true,
  settings: true,
  menu: true,
  order: [...BROWSER_TOOLBAR_ITEM_IDS],
  hidden: []
};

function isItemId(value: unknown): value is BrowserToolbarItemId {
  return typeof value === 'string' && (BROWSER_TOOLBAR_ITEM_IDS as string[]).includes(value);
}

export function normalizeBrowserToolbar(input: unknown): BrowserToolbarSettings {
  const raw = (input || {}) as Partial<BrowserToolbarSettings>;
  const next: BrowserToolbarSettings = {
    ...DEFAULT_BROWSER_TOOLBAR,
    order: [...DEFAULT_BROWSER_TOOLBAR.order],
    hidden: [...DEFAULT_BROWSER_TOOLBAR.hidden]
  };
  // 旧版本用每个按钮的 boolean 控制显示；升级时自动转成 hidden 列表。
  const legacyHidden = BROWSER_TOOLBAR_ITEM_IDS.filter((id) => raw[id] === false);
  const hiddenSource: unknown[] = Array.isArray(raw.hidden) ? raw.hidden : legacyHidden;
  next.hidden = BROWSER_TOOLBAR_ITEM_IDS.filter((id) => hiddenSource.includes(id));
  const rawOrder = Array.isArray(raw.order) ? raw.order : [];
  const order: BrowserToolbarItemId[] = [];
  for (const id of rawOrder) {
    if (isItemId(id) && !order.includes(id)) order.push(id);
  }
  for (const id of BROWSER_TOOLBAR_ITEM_IDS) {
    if (!order.includes(id)) order.push(id);
  }
  next.order = order;
  // 兼容旧字段：同时写回 boolean，避免旧代码/旧设置读取时误解。
  const record = next as unknown as Record<string, unknown>;
  for (const id of BROWSER_TOOLBAR_ITEM_IDS) record[id] = !next.hidden.includes(id);
  for (const key of ['back', 'forward', 'reload', 'engine', 'menu'] as const) {
    next[key] = raw[key] !== false;
  }
  // 主菜单是兜底入口，始终保留。
  next.menu = true;
  return next;
}
