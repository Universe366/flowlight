import { BrowserWindow, WebContentsView, screen, session, type WebContents } from 'electron';
import { loadSettings, saveSettings } from './settings';
import { applyPageDarkMode } from './pageTheme';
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
import path from 'node:path';

let companion: BrowserWindow | null = null;
let restoreMain: (() => void) | null = null;
let presenceHandler: ((open: boolean) => void) | null = null;
let pendingConversation: number | null = null;
let pendingPage: string | null = null;
/** 渲染进程是否已加载完：首次打开时排队的事件必须等它，否则 send 会丢。 */
let rendererReady = false;
/** 贴边期间强制置顶（细边才不会被最大化窗口盖住），取消贴边时恢复用户选择。 */
let pinBeforeDock: boolean | null = null;
let webView: WebContentsView | null = null;
const WEB_TOP = 122;

function webBounds(win: BrowserWindow) {
  const [width, height] = win.getContentSize();
  return { x: 0, y: WEB_TOP, width, height: Math.max(0, height - WEB_TOP) };
}

function ensureWebView(win: BrowserWindow): WebContentsView {
  if (!webView || webView.webContents.isDestroyed()) {
    webView = new WebContentsView({
      webPreferences: {
        session: session.fromPartition('persist:sidebar-web'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
  }
  win.contentView.addChildView(webView);
  webView.setBounds(webBounds(win));
  webView.setVisible(true);
  if (!webView.webContents.listenerCount('did-navigate')) {
    const sync = () => {
      const target = getCompanionWindow();
      if (!target || !webView || webView.webContents.isDestroyed()) return;
      target.webContents.send('companion:web-state', {
        url: webView.webContents.getURL(),
        title: webView.webContents.getTitle(),
        loading: webView.webContents.isLoading()
      });
    };
    webView.webContents.on('did-navigate', sync);
    webView.webContents.on('did-navigate-in-page', sync);
    webView.webContents.on('did-start-loading', sync);
    webView.webContents.on('did-stop-loading', sync);
    webView.webContents.on('page-title-updated', sync);
    webView.webContents.on('did-finish-load', () => {
      if (webView && !webView.webContents.isDestroyed()) void applyPageDarkMode(webView.webContents);
    });
  }
  return webView;
}

export function companionWebOpen(url: string): void {
  const win = getCompanionWindow();
  if (!win) return;
  const view = ensureWebView(win);
  view.setVisible(true);
  void view.webContents.loadURL(url).catch(() => undefined);
}

export function companionWebNavigate(action: 'back' | 'forward' | 'reload' | 'close'): void {
  if (action === 'close') {
    companionWebClose();
    return;
  }
  const wc = webView?.webContents;
  if (!wc || wc.isDestroyed()) return;
  if (action === 'reload') wc.reload();
  else if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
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
  const wc = webView?.webContents;
  if (!wc || wc.isDestroyed()) return 1;
  let zoom = wc.getZoomFactor();
  if (action === 'reset') zoom = 1;
  else zoom = Math.min(2, Math.max(0.5, Math.round((zoom + (action === 'in' ? 0.1 : -0.1)) * 10) / 10));
  wc.setZoomFactor(zoom);
  return zoom;
}

export function companionWebZoomFactor(): number {
  const wc = webView?.webContents;
  return wc && !wc.isDestroyed() ? wc.getZoomFactor() : 1;
}

export function companionWebClose(): void {
  const win = getCompanionWindow();
  if (webView) {
    try {
      win?.contentView.removeChildView(webView);
    } catch {
      // ignore
    }
    try {
      webView.webContents.close();
    } catch {
      // ignore
    }
    webView = null;
  }
}

export function companionWebResize(): void {
  const win = getCompanionWindow();
  if (win && webView) webView.setBounds(webBounds(win));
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

function deliverPending(win: BrowserWindow): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  if (win.webContents.isLoading() || !rendererReady) return;
  if (pendingConversation !== null) {
    const conversationId = pendingConversation;
    pendingConversation = null;
    win.webContents.send('companion:open-conversation', conversationId);
  }
  if (pendingPage) {
    const page = pendingPage;
    pendingPage = null;
    win.webContents.send('companion:show-web');
    companionWebOpen(page);
  }
}

/** 收起/呼出时隐藏网页视图，只留窗口自己的细边。 */
export function setCompanionWebVisible(visible: boolean): void {
  if (!webView || webView.webContents.isDestroyed()) return;
  try {
    webView.setVisible(visible);
  } catch {
    // 视图正在销毁时忽略
  }
}

/** 收起时暂停网页里的音视频，避免窗口收起来了还在响。 */
export function pauseCompanionMedia(): void {
  const wc = webView?.webContents;
  if (!wc || wc.isDestroyed()) return;
  void wc
    .executeJavaScript(
      'document.querySelectorAll("video,audio").forEach((el) => { try { el.pause(); } catch (e) {} })'
    )
    .catch(() => undefined);
}

export function getCompanionWindow(): BrowserWindow | null {
  return companion && !companion.isDestroyed() ? companion : null;
}

export function closeCompanionWindow(sender: WebContents): void {
  BrowserWindow.fromWebContents(sender)?.close();
}

export function restoreFromCompanion(sender: WebContents): void {
  restoreMain?.();
  BrowserWindow.fromWebContents(sender)?.close();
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
    backgroundColor: '#14151a',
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
    companionWebClose();
    companion = null;
    rendererReady = false;
    pinBeforeDock = null;
    presenceHandler?.(false);
    onClosed?.();
  });
  recordUsage('companion.open');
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
      setCompanionWebVisible(!hidden);
      if (hidden) pauseCompanionMedia();
    }
  });
  presenceHandler?.(true);
  companion.webContents.on('did-finish-load', () => {
    // 等渲染层挂载完再发：did-finish-load 早于 React effect，直接 send 会丢。
    if (companion) deliverPending(companion);
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void companion.loadURL(`${devUrl}?window=companion`);
  else void companion.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { window: 'companion' } });
  companion.once('ready-to-show', () => companion?.show());
}
