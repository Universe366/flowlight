import { BrowserWindow, nativeTheme, screen, type WebContents } from 'electron';
import { loadSettings, saveSettings } from './settings';
import {
  activateCompanionTab,
  activeTab,
  attachCompanionTabs,
  closeCompanionTab,
  moveCompanionTab,
  newCompanionTab,
  reopenClosedCompanionTab,
  showCompanionTabMenu,
  showCompanionTabListMenu,
  companionTabsResize,
  deactivateCompanionTabs,
  detachCompanionTabs,
  findInCompanionTab,
  loadActiveCompanionUrl,
  navigateCompanionTab,
  openCompanionTab,
  pauseActiveCompanionTab,
  setCompanionTabZoom,
  setCompanionTabZoomValue,
  setCompanionTabsHidden,
  setCompanionWebTop,
  setCompanionChatPrefillHandler,
  setCompanionOpenInMainHandler as setOpenInMainHandler,
  setCompanionTabsVisible,
  setRate,
  stopCompanionTab,
  companionPageContext,
  openCompanionTabExternal,
  stopCompanionFind,
  toggleMuteCompanionTab,
  state as companionTabsState
} from './companionTabs';
import {
  attachCompanionDock,
  companionDockState,
  companionRestoreBounds,
  dockCompanion,
  hideCompanionDock,
  revealCompanionDock,
  toggleCompanionDock,
  undockCompanion
} from './companionDock';
import type { DockEdge } from './companionDockMath';
import { recordUsage } from './usageStats';
import { attachCompanionIsland, setCompanionIslandHidden } from './island';
import path from 'node:path';

let companion: BrowserWindow | null = null;
let restoreMain: (() => void) | null = null;
let presenceHandler: ((open: boolean) => void) | null = null;
let pendingConversation: number | null = null;
let pendingPage: string | null = null;
let pendingAgenda: 'task' | 'countdown' | null = null;
let pendingObjectLink: string | null = null;
let pendingFocus = false;
let pendingView: 'chat' | 'web' | 'tasks' | 'memo' | 'whiteboard' | 'transfer' | 'toolbox' | null = null;
/** 渲染进程是否已加载完：首次打开时排队的事件必须等它，否则 send 会丢。 */
let rendererReady = false;
/** 贴边期间强制置顶（细边才不会被最大化窗口盖住），取消贴边时恢复用户选择。 */
let pinBeforeDock: boolean | null = null;
export function companionWebOpen(url: string): void {
  // 地址栏/起始页入口优先在当前页签内跳转；没有页签时才新建。
  if (loadActiveCompanionUrl(url)) return;
  openCompanionTab(url);
}

export function companionWebNavigate(action: 'back' | 'forward' | 'reload' | 'close'): void {
  if (action === 'close') {
    closeCompanionTab();
    return;
  }
  navigateCompanionTab(action);
}

export function companionWebStop(): boolean {
  return stopCompanionTab();
}

export function companionPageInfo(withText = false): ReturnType<typeof companionPageContext> {
  return companionPageContext(withText);
}

export function companionWebOpenExternal(): boolean {
  return openCompanionTabExternal();
}

export function companionTabsSnapshot(): ReturnType<typeof companionTabsState> {
  return companionTabsState();
}

export function companionTabNew(url?: string): boolean {
  if (url) return openCompanionTab(url);
  return newCompanionTab();
}

export function companionTabClose(id?: string): boolean {
  return closeCompanionTab(id);
}

export function companionTabActivate(id: string): boolean {
  return activateCompanionTab(id);
}

export function companionTabMenu(id: string): void {
  showCompanionTabMenu(id);
}

export function companionTabListMenu(): void {
  showCompanionTabListMenu();
}

export function companionFind(text: string, forward = true): boolean {
  return findInCompanionTab(text, forward);
}

export function companionFindStop(): void {
  stopCompanionFind();
}

export function companionTabMute(id?: string): boolean {
  return toggleMuteCompanionTab(id);
}

export function companionTabZoomValue(value: number): number {
  const tab = activeTab();
  return tab ? setCompanionTabZoomValue(tab.id, value) : 1;
}

export function companionSetWebTop(value: number): void {
  setCompanionWebTop(value);
}

export function companionTabMove(id: string, beforeId: string | null): boolean {
  return moveCompanionTab(id, beforeId);
}

export function companionTabReopen(): boolean {
  return reopenClosedCompanionTab();
}

export function setCompanionOpenInMainHandler(fn: ((url: string) => void) | null): void {
  setOpenInMainHandler(fn);
}

export function setCompanionChatPrefill(fn: ((text: string) => void) | null): void {
  setCompanionChatPrefillHandler(fn);
}

export function companionTabDeactivate(): void {
  deactivateCompanionTabs();
}

export function companionTabRate(rate: number): number {
  const tab = activeTab();
  return tab ? setRate(tab.id, rate) : 1;
}

export function companionTabSetVisible(visible: boolean): void {
  setCompanionTabsVisible(visible);
}

export function setCompanionAlwaysOnTop(enabled: boolean): boolean {
  const win = getCompanionWindow();
  if (!win) return false;
  if (companionDockState().docked) {
    // 贴边时实际保持置顶，只记住用户偏好；取消贴边后应用。
    pinBeforeDock = enabled;
    win.setAlwaysOnTop(true, 'floating');
    return true;
  }
  win.setAlwaysOnTop(enabled, 'floating');
  return win.isAlwaysOnTop();
}

export function companionAlwaysOnTop(): boolean {
  const win = getCompanionWindow();
  if (!win) return false;
  if (pinBeforeDock !== null) return pinBeforeDock;
  return win.isAlwaysOnTop();
}

export function companionWebZoom(action: 'in' | 'out' | 'reset'): number {
  const tab = activeTab();
  return tab ? setCompanionTabZoom(tab.id, action) : 1;
}

export function companionWebZoomFactor(): number {
  return activeTab()?.zoom ?? 1;
}

export function companionWebResize(): void {
  companionTabsResize();
}
let onClosed: (() => void) | null = null;

export function setCompanionClosedHandler(fn: () => void): void {
  onClosed = fn;
}

export function setCompanionRestore(fn: () => void): void {
  restoreMain = fn;
}

/** 随身窗口打开/关闭通知：用来做贴边图标互斥。 */
export function setCompanionPresenceHandler(fn: ((open: boolean) => void) | null): void {
  presenceHandler = fn;
}

export function companionDockTo(edge?: DockEdge): boolean {
  return dockCompanion(edge);
}

export function companionUndock(): boolean {
  return undockCompanion();
}

export function companionToggleDock(edge?: DockEdge): boolean {
  return toggleCompanionDock(edge);
}

export function companionDockSnapshot(): { docked: boolean; hidden: boolean; edge: DockEdge } {
  return companionDockState();
}

/** 渲染层挂载完成：这时才把排队的事件发过去。 */
export function markCompanionRendererReady(): void {
  rendererReady = true;
  const win = getCompanionWindow();
  if (win) deliverPending(win);
}

/** 把主窗口的当前网页送进随身窗口：贴边收起，鼠标移上去就能看。 */
export function sendPageToCompanion(url: string): boolean {
  const target = String(url || '').trim();
  if (!/^https?:\/\//i.test(target)) return false;
  recordUsage('companion.send-page');
  const win = getCompanionWindow();
  const alreadyDocked = win ? companionDockState().docked : false;
  pendingPage = target;
  if (!win) openCompanionWindow();
  const current = getCompanionWindow();
  if (!current) return false;
  if (current.webContents.isLoading() || !rendererReady) {
    current.webContents.once('did-finish-load', () => deliverPending(current));
  } else {
    deliverPending(current);
  }
  if (loadSettings().general.companionEdgeDock !== false) {
    if (alreadyDocked) hideCompanionDock();
    else dockCompanion();
  }
  return true;
}

/** 把主窗口的当前对话送进随身窗口继续。 */
export function openCompanionConversation(id: number): boolean {
  const conversationId = Number(id);
  if (!Number.isFinite(conversationId) || conversationId <= 0) return false;
  recordUsage('companion.send-chat');
  pendingConversation = conversationId;
  openCompanionWindow();
  const win = getCompanionWindow();
  if (!win) return false;
  if (win.webContents.isLoading() || !rendererReady) {
    win.webContents.once('did-finish-load', () => deliverPending(win));
  } else {
    deliverPending(win);
  }
  return true;
}

/** 从任务提醒通知回到随身窗口的「任务」页。 */
export function showCompanionAgenda(mode: 'task' | 'countdown' = 'task'): void {
  pendingAgenda = mode;
  openCompanionWindow();
  const win = getCompanionWindow();
  if (!win) return;
  if (win.webContents.isLoading() || !rendererReady) {
    win.webContents.once('did-finish-load', () => deliverPending(win));
  } else {
    deliverPending(win);
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** 从专注结束通知回到随身窗口的「专注」视图。 */
export function showCompanionFocus(): void {
  pendingFocus = true;
  openCompanionWindow();
  const win = getCompanionWindow();
  if (!win) return;
  if (win.webContents.isLoading() || !rendererReady) {
    win.webContents.once('did-finish-load', () => deliverPending(win));
  } else {
    deliverPending(win);
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** 从菜单/托盘切换到随身窗口的某个内嵌视图，不打开独立小窗口。 */
export function showCompanionView(
  view: 'chat' | 'web' | 'tasks' | 'memo' | 'whiteboard' | 'transfer' | 'toolbox'
): void {
  pendingView = view;
  openCompanionWindow();
  const win = getCompanionWindow();
  if (!win) return;
  if (win.webContents.isLoading() || !rendererReady) {
    win.webContents.once('did-finish-load', () => deliverPending(win));
  } else {
    deliverPending(win);
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function deliverPending(win: BrowserWindow): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  if (win.webContents.isLoading() || !rendererReady) return;
  if (pendingObjectLink) {
    const uri = pendingObjectLink;
    pendingObjectLink = null;
    win.webContents.send('companion:open-object-link', uri);
  }
  if (pendingConversation !== null) {
    const conversationId = pendingConversation;
    pendingConversation = null;
    win.webContents.send('companion:open-conversation', conversationId);
  }
  if (pendingPage) {
    const page = pendingPage;
    pendingPage = null;
    win.webContents.send('companion:show-web');
    openCompanionTab(page);
  }
  if (pendingAgenda) {
    const mode = pendingAgenda;
    pendingAgenda = null;
    win.webContents.send('companion:show-agenda', mode);
  }
    if (pendingFocus) {
      pendingFocus = false;
      win.webContents.send('companion:show-focus');
    }
    if (pendingView) {
      const view = pendingView;
      pendingView = null;
      win.webContents.send('companion:show-view', view);
    }
}

export function getCompanionWindow(): BrowserWindow | null {
  return companion && !companion.isDestroyed() ? companion : null;
}

export function closeCompanionWindow(sender: WebContents): void {
  BrowserWindow.fromWebContents(sender)?.close();
}

export function restoreFromCompanion(_sender: WebContents): void {
  // 只打开主窗口，不销毁随身窗口：用户随时可以回来，不再“展开就回不去”。
  restoreMain?.();
}

/** 从主窗口或其他宿主打开一个内部对象链接，并把随身窗口带到前台。 */
export function openCompanionObjectLink(uri: string): void {
  pendingObjectLink = String(uri || '');
  openCompanionWindow();
  const win = getCompanionWindow();
  if (!win) return;
  if (win.webContents.isLoading() || !rendererReady) {
    win.webContents.once('did-finish-load', () => deliverPending(win));
  } else {
    deliverPending(win);
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

export function openCompanionWindow(): void {
  if (companion && !companion.isDestroyed()) {
    if (companionDockState().docked) {
      recordUsage('companion.reveal');
      revealCompanionDock(true);
      return;
    }
    companion.show();
    companion.focus();
    return;
  }
  const area = screen.getPrimaryDisplay().workArea;
  const saved = loadSettings().general.companionBounds;
  const width = Math.max(320, Math.min(900, saved?.width || 420));
  const height = Math.max(360, Math.min(1000, saved?.height || 620));
  const x = saved
    ? Math.min(Math.max(saved.x, area.x), area.x + area.width - width)
    : area.x + area.width - width - 24;
  const y = saved
    ? Math.min(Math.max(saved.y, area.y), area.y + area.height - height)
    : area.y + Math.round((area.height - height) / 2);
  companion = new BrowserWindow({
    width,
    height,
    minWidth: 320,
    minHeight: 360,
    x,
    y,
    frame: false,
    resizable: true,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141416' : '#f6f6f3',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  companion.on('close', () => {
    if (!companion || companion.isDestroyed()) return;
    const settings = loadSettings();
    // 贴边收起时记的是呼出位置，不是屏幕外的细边位置。
    settings.general.companionBounds = companionRestoreBounds() || companion.getBounds();
    saveSettings(settings);
  });
  companion.on('resize', () => companionWebResize());
  rendererReady = false;
  companion.on('closed', () => {
    detachCompanionTabs();
    companion = null;
    rendererReady = false;
    pinBeforeDock = null;
    presenceHandler?.(false);
    onClosed?.();
  });
  recordUsage('companion.open');
  attachCompanionTabs(companion);
  attachCompanionDock(companion, {
    enabled: () => loadSettings().general.companionEdgeDock !== false,
    defaultEdge: () => loadSettings().general.companionDockEdge,
    onDockChange: (docked, edge) => {
      const win = companion;
      if (!win || win.isDestroyed()) return;
      const settings = loadSettings();
      settings.general.companionDockEdge = edge;
      saveSettings(settings);
      if (docked) {
        recordUsage('companion.dock');
        if (pinBeforeDock === null) pinBeforeDock = win.isAlwaysOnTop();
        win.setAlwaysOnTop(true, 'floating');
        presenceHandler?.(true);
      } else if (pinBeforeDock !== null) {
        win.setAlwaysOnTop(pinBeforeDock, 'floating');
        pinBeforeDock = null;
      }
    },
    onHiddenChange: (hidden) => {
      if (companionDockState().docked) {
        recordUsage(hidden ? 'companion.hide' : 'companion.reveal');
      }
      setCompanionTabsHidden(hidden);
      setCompanionIslandHidden(hidden);
      if (hidden) pauseActiveCompanionTab();
    }
  });
  presenceHandler?.(true);
  attachCompanionIsland(companion);
  companion.webContents.on('did-finish-load', () => {
    // 等渲染层挂载完再发：did-finish-load 早于 React effect，直接 send 会丢。
    if (companion) deliverPending(companion);
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void companion.loadURL(`${devUrl}?window=companion`);
  else void companion.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { window: 'companion' } });
  companion.once('ready-to-show', () => companion?.show());
}
