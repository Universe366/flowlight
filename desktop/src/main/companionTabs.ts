import { BrowserWindow, Menu, WebContentsView, clipboard, session } from 'electron';
import { applyPageDarkMode } from './pageTheme';
import { loadSettings, saveSettings } from './settings';
import {
  clampMediaRate,
  mediaSiteKey,
  resolveMediaRate,
  stepMediaRate
} from '../shared/media';
import {
  flushCompanionSession,
  loadCompanionSession,
  scheduleCompanionSessionSave
} from './companionSession';

/** 随身窗口的浏览器部分：多标签 + 地址栏数据 + 倍速/缩放。 */
export interface CompanionTabInfo {
  id: string;
  url: string;
  title: string;
  favicon: string;
  loading: boolean;
  rate: number;
  zoom: number;
  audible: boolean;
  muted: boolean;
  suspended: boolean;
  error: string;
}

export interface CompanionTabsState {
  tabs: CompanionTabInfo[];
  activeId: string | null;
}

interface TabRecord {
  id: string;
  /** 空白新标签页还没有原生视图；第一次导航时才创建。 */
  view: WebContentsView | null;
  url: string;
  title: string;
  favicon: string;
  loading: boolean;
  rate: number;
  zoom: number;
  audible: boolean;
  muted: boolean;
  suspended: boolean;
  error: string;
  lastActiveAt: number;
}

/** 渲染层会按真实头部高度发回来；这个常量只做首帧兜底。 */
export const COMPANION_WEB_TOP = 130;
let webTop = COMPANION_WEB_TOP;

export function setCompanionWebTop(value: number): void {
  const next = Math.min(260, Math.max(80, Math.round(Number(value) || COMPANION_WEB_TOP)));
  if (next === webTop) return;
  webTop = next;
  layoutCompanionTabs();
}

let win: BrowserWindow | null = null;
let tabs = new Map<string, TabRecord>();
let order: string[] = [];
let activeId: string | null = null;
let seq = 0;
let hidden = false;
let userWantsWeb = false;
let suspendTimer: NodeJS.Timeout | null = null;
let audioTimer: NodeJS.Timeout | null = null;
let sessionSuppressed = false;
const closedUrls: string[] = [];
let openInMainHandler: ((url: string) => void) | null = null;
let prefillChatHandler: ((text: string) => void) | null = null;
let zoomSaveTimer: NodeJS.Timeout | null = null;
let pendingZoom: { key: string; zoom: number } | null = null;

function originKey(url: string): string {
  return mediaSiteKey(url);
}

function siteZoom(url: string): number {
  const key = originKey(url);
  if (!key) return 1;
  const value = Number(loadSettings().general.companionSiteZoom?.[key]);
  return Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : 1;
}

function queueSiteZoom(url: string, zoom: number): void {
  const key = originKey(url);
  if (!key) return;
  pendingZoom = { key, zoom };
  if (zoomSaveTimer) clearTimeout(zoomSaveTimer);
  zoomSaveTimer = setTimeout(() => {
    zoomSaveTimer = null;
    const next = pendingZoom;
    pendingZoom = null;
    if (!next) return;
    const settings = loadSettings();
    settings.general.companionSiteZoom = {
      ...settings.general.companionSiteZoom,
      [next.key]: next.zoom
    };
    saveSettings(settings);
  }, 400);
  zoomSaveTimer.unref?.();
}

function viewBounds(): { x: number; y: number; width: number; height: number } {
  const target = win;
  if (!target || target.isDestroyed()) return { x: 0, y: COMPANION_WEB_TOP, width: 0, height: 0 };
  const [width, height] = target.getContentSize();
  return {
    x: 0,
    y: webTop,
    width,
    height: Math.max(0, height - webTop)
  };
}

function sessionSnapshot(): { urls: string[]; activeIndex: number } {
  const entries = order
    .map((id) => tabs.get(id))
    .filter((tab): tab is TabRecord => Boolean(tab) && Boolean(tab?.url) && /^https?:/i.test(tab!.url));
  const activeIndex = entries.findIndex((tab) => tab.id === activeId);
  return { urls: entries.map((tab) => tab.url), activeIndex: Math.max(0, activeIndex) };
}

function emit(): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.send('companion:tabs', state());
  if (!sessionSuppressed) scheduleCompanionSessionSave(sessionSnapshot());
}

export function state(): CompanionTabsState {
  return {
    activeId,
    tabs: order
      .map((id) => tabs.get(id))
      .filter((tab): tab is TabRecord => Boolean(tab))
      .map((tab) => ({
        id: tab.id,
        url: tab.url,
        title: tab.title,
        favicon: tab.favicon,
        loading: tab.loading,
        rate: tab.rate,
        zoom: tab.zoom,
        audible: tab.audible,
        muted: tab.muted,
        suspended: tab.suspended,
        error: tab.error
      }))
  };
}

export function activeTab(): CompanionTabInfo | null {
  if (!activeId) return null;
  const tab = tabs.get(activeId);
  if (!tab) return null;
  return {
    id: tab.id,
    url: tab.url,
    title: tab.title,
    favicon: tab.favicon,
    loading: tab.loading,
    rate: tab.rate,
    zoom: tab.zoom,
    audible: tab.audible,
    muted: tab.muted,
    suspended: tab.suspended,
    error: tab.error
  };
}

export function layoutCompanionTabs(): void {
  const bounds = viewBounds();
  for (const [id, tab] of tabs) {
    if (!tab.view) continue;
    const visible = !hidden && userWantsWeb && id === activeId;
    try {
      tab.view.setVisible(visible);
      if (visible) tab.view.setBounds(bounds);
    } catch {
      // 视图销毁中
    }
  }
}

/** 渲染层当前在“网页”页签且窗口没贴边收起时才显示原生视图。 */
export function setCompanionTabsVisible(visible: boolean): void {
  userWantsWeb = visible;
  if (visible) materializeActiveTab();
  layoutCompanionTabs();
}

function materializeActiveTab(): void {
  const tab = activeId ? tabs.get(activeId) : null;
  if (!tab || tab.view || !/^https?:/i.test(tab.url)) return;
  ensureView(tab, tab.url);
}

export function setCompanionTabsHidden(value: boolean): void {
  hidden = value;
  layoutCompanionTabs();
}

const RATE_SCRIPT = (rate: number) => `(() => {
  const rate = ${rate};
  window.__shiziCompanionRate = rate;
  const apply = () => {
    document.querySelectorAll('video,audio').forEach((el) => {
      try { if (Math.abs(el.playbackRate - rate) > 0.001) el.playbackRate = rate; } catch (e) {}
    });
  };
  window.__shiziCompanionApplyRate = apply;
  if (!window.__shiziCompanionRateBound) {
    window.__shiziCompanionRateBound = true;
    document.addEventListener('ratechange', (event) => {
      const target = event.target;
      const want = window.__shiziCompanionRate || 1;
      if (target && Math.abs(target.playbackRate - want) > 0.001) {
        try { target.playbackRate = want; } catch (e) {}
      }
    }, true);
    new MutationObserver(apply).observe(document.documentElement, { childList: true, subtree: true });
    setInterval(apply, 1500);
  }
  apply();
})()`;

function applyRate(tab: TabRecord): void {
  const wc = tab.view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  void wc.executeJavaScript(RATE_SCRIPT(tab.rate)).catch(() => undefined);
}

function applyZoom(tab: TabRecord): void {
  try {
    tab.view?.webContents.setZoomFactor(tab.zoom);
  } catch {
    // ignore
  }
}

function setZoom(tab: TabRecord, next: number): void {
  tab.zoom = Math.min(2, Math.max(0.5, Math.round(next * 10) / 10));
  if (tab.url) queueSiteZoom(tab.url, tab.zoom);
  applyZoom(tab);
  emit();
}

function cycleTab(step: number): void {
  if (!order.length) return;
  const index = activeId ? order.indexOf(activeId) : -1;
  const nextIndex = (index + step + order.length) % order.length;
  activeId = order[nextIndex] || null;
  layoutCompanionTabs();
  emit();
}

function wireView(tab: TabRecord, view: WebContentsView): void {
  const wc = view.webContents;
  wc.on('did-start-loading', () => {
    tab.loading = true;
    tab.error = '';
    tab.suspended = false;
    emit();
  });
  wc.on('did-stop-loading', () => {
    tab.loading = false;
    emit();
  });
  wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    tab.loading = false;
    tab.error = description || '加载失败';
    emit();
  });
  wc.on('render-process-gone', () => {
    tab.error = '页面已崩溃，正在重载…';
    tab.audible = false;
    emit();
    if (tab.view) {
      try {
        win?.contentView.removeChildView(tab.view);
      } catch {
        // ignore
      }
      tab.view = null;
    }
    if (/^https?:/i.test(tab.url)) {
      setTimeout(() => {
        if (!tabs.has(tab.id) || tab.view) return;
        ensureView(tab, tab.url);
      }, 900);
    }
  });
  wc.on('did-navigate', (_event, next) => {
    tab.url = next;
    emit();
  });
  wc.on('did-navigate-in-page', (_event, next) => {
    tab.url = next;
    emit();
  });
  wc.on('page-title-updated', (_event, title) => {
    tab.title = title;
    emit();
  });
  wc.on('page-favicon-updated', (_event, favicons) => {
    if (favicons[0]) {
      tab.favicon = favicons[0];
      emit();
    }
  });
  wc.on('did-finish-load', () => {
    void applyPageDarkMode(wc);
    applyRate(tab);
    applyZoom(tab);
    emit();
  });
  wc.on('found-in-page', (_event, result) => {
    if (activeId !== tab.id) return;
    win?.webContents.send('companion:find-result', {
      matches: result.matches,
      active: result.activeMatchOrdinal
    });
  });
  wc.on('zoom-changed', (event, direction) => {
    event.preventDefault();
    setZoom(tab, tab.zoom + (direction === 'in' ? 0.1 : -0.1));
  });
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.control && (input.key === '=' || input.key === '+')) {
      event.preventDefault();
      setZoom(tab, tab.zoom + 0.1);
      return;
    }
    if (input.control && (input.key === '-' || input.key === '_')) {
      event.preventDefault();
      setZoom(tab, tab.zoom - 0.1);
      return;
    }
    if (input.control && input.key === '0') {
      event.preventDefault();
      setZoom(tab, 1);
      return;
    }
    if (input.control && input.shift && input.key.toLowerCase() === 't') {
      event.preventDefault();
      reopenClosedCompanionTab();
      return;
    }
    if (input.control && input.key.toLowerCase() === 't') {
      event.preventDefault();
      newCompanionTab();
      return;
    }
    if (input.control && input.key.toLowerCase() === 'w') {
      event.preventDefault();
      closeCompanionTab(tab.id);
      return;
    }
    if (input.control && input.key === 'Tab') {
      event.preventDefault();
      cycleTab(input.shift ? -1 : 1);
      return;
    }
    if (input.control && input.key.toLowerCase() === 'l') {
      event.preventDefault();
      win?.webContents.send('companion:focus-address');
      return;
    }
    if (input.control && input.key.toLowerCase() === 'r') {
      event.preventDefault();
      wc.reload();
      return;
    }
    if (input.control && input.key.toLowerCase() === 'f') {
      event.preventDefault();
      win?.webContents.send('companion:find-open');
      return;
    }
    if (input.key === 'F11') {
      event.preventDefault();
      win?.setFullScreen(!win.isFullScreen());
      return;
    }
    if (input.key === 'Escape' && win?.isFullScreen()) {
      event.preventDefault();
      win.setFullScreen(false);
      return;
    }
    if (input.shift && (input.key === 'ArrowLeft' || input.key === 'ArrowRight')) {
      event.preventDefault();
      setRate(tab.id, stepMediaRate(tab.rate, input.key === 'ArrowRight' ? 0.1 : -0.1));
    }
  });
  wc.on('context-menu', (_event, params) => {
    const template: Electron.MenuItemConstructorOptions[] = [];
    const selected = String(params.selectionText || '').trim();
    if (selected && prefillChatHandler) {
      template.push(
        {
          label: '问 AI：解释这段',
          click: () =>
            prefillChatHandler?.('解释这段内容：\n\n' + selected.slice(0, 1200))
        },
        {
          label: '问 AI：翻译这段',
          click: () =>
            prefillChatHandler?.(
              '把这段翻译成中文（如果已经是中文就翻译成英文）：\n\n' + selected.slice(0, 1200)
            )
        },
        { type: 'separator' }
      );
    }
    if (params.linkURL) {
      template.push(
        { label: '在新标签页打开链接', click: () => openCompanionTab(params.linkURL) },
        {
          label: '复制链接地址',
          click: () => {
            clipboard.writeText(params.linkURL);
          }
        },
        { type: 'separator' }
      );
    }
    template.push(
      {
        label: '后退',
        enabled: wc.navigationHistory.canGoBack(),
        click: () => {
          if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
        }
      },
      {
        label: '前进',
        enabled: wc.navigationHistory.canGoForward(),
        click: () => {
          if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
        }
      },
      { label: '刷新', click: () => wc.reload() },
      { type: 'separator' },
      { label: '复制', role: 'copy', enabled: params.editFlags.canCopy },
      { label: '粘贴', role: 'paste', enabled: params.editFlags.canPaste },
      { label: '全选', role: 'selectAll' }
    );
    Menu.buildFromTemplate(template).popup({ window: win || undefined });
  });
  wc.setWindowOpenHandler(({ url: next }) => {
    if (/^https?:\/\//i.test(next)) openCompanionTab(next);
    return { action: 'deny' };
  });
}

function ensureView(tab: TabRecord, url: string): void {
  if (tab.view) {
    void tab.view.webContents.loadURL(url).catch(() => undefined);
    return;
  }
  const view = new WebContentsView({
    webPreferences: {
      session: session.fromPartition('persist:sidebar-web'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  view.setBackgroundColor('#ffffff');
  view.webContents.setAudioMuted(tab.muted);
  if (!tab.url) {
    tab.rate = resolveMediaRate(loadSettings().general, url);
    tab.zoom = siteZoom(url);
  }
  tab.view = view;
  tab.url = url;
  tab.loading = true;
  tab.suspended = false;
  tab.lastActiveAt = Date.now();
  wireView(tab, view);
  win?.contentView.addChildView(view);
  view.setBounds(viewBounds());
  view.setVisible(false);
  layoutCompanionTabs();
  applyZoom(tab);
  void view.webContents.loadURL(url).catch(() => undefined);
}

export function setCompanionOpenInMainHandler(fn: ((url: string) => void) | null): void {
  openInMainHandler = fn;
}

export function setCompanionChatPrefillHandler(fn: ((text: string) => void) | null): void {
  prefillChatHandler = fn;
}

export function newCompanionTab(): boolean {
  if (!win || win.isDestroyed()) return false;
  const tab: TabRecord = {
    id: `ct${++seq}`,
    view: null,
    url: '',
    title: '',
    favicon: '',
    loading: false,
    rate: clampMediaRate(loadSettings().general.mediaRate, 1),
    zoom: 1,
    audible: false,
    muted: false,
    suspended: false,
    error: '',
    lastActiveAt: Date.now()
  };
  tab.lastActiveAt = Date.now();
  tabs.set(tab.id, tab);
  order.push(tab.id);
  activeId = tab.id;
  layoutCompanionTabs();
  emit();
  win?.webContents.send('companion:focus-address');
  return true;
}

export function openCompanionTab(rawUrl: string, activate = true): boolean {
  const url = String(rawUrl || '').trim();
  if (!win || win.isDestroyed()) return false;
  if (!/^https?:\/\//i.test(url)) return false;
  const active = activeId ? tabs.get(activeId) : null;
  if (active && !active.view && !active.url) {
    // 只有空白新标签页才复用；恢复出来的休眠标签不要被顶掉。
    if (activate) activeId = active.id;
    ensureView(active, url);
    emit();
    return true;
  }
  const tab: TabRecord = {
    id: `ct${++seq}`,
    view: null,
    url,
    title: '',
    favicon: '',
    loading: true,
    rate: resolveMediaRate(loadSettings().general, url),
    zoom: siteZoom(url),
    audible: false,
    muted: false,
    suspended: false,
    error: '',
    lastActiveAt: Date.now()
  };
  tabs.set(tab.id, tab);
  order.push(tab.id);
  if (activate || !activeId) activeId = tab.id;
  ensureView(tab, url);
  emit();
  return true;
}

export function loadActiveCompanionUrl(rawUrl: string): boolean {
  const url = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) return false;
  const tab = activeId ? tabs.get(activeId) : null;
  if (!tab) return false;
  ensureView(tab, url);
  emit();
  return true;
}

export function closeCompanionTab(id?: string): boolean {
  const targetId = id || activeId;
  if (!targetId) return false;
  const tab = tabs.get(targetId);
  if (!tab) return false;
  tab.lastActiveAt = Date.now();
  if (/^https?:/i.test(tab.url)) {
    closedUrls.push(tab.url);
    while (closedUrls.length > 10) closedUrls.shift();
  }
  const index = order.indexOf(targetId);
  order = order.filter((item) => item !== targetId);
  tabs.delete(targetId);
  if (activeId === targetId) {
    activeId = order[Math.max(0, Math.min(index - 1, order.length - 1))] || null;
  }
  if (tab.view) {
    try {
      win?.contentView.removeChildView(tab.view);
      tab.view.webContents.close();
    } catch {
      // ignore
    }
  }
  layoutCompanionTabs();
  emit();
  return true;
}

export function reopenClosedCompanionTab(): boolean {
  const url = closedUrls.pop();
  if (!url) return false;
  return openCompanionTab(url);
}

export function moveCompanionTab(id: string, beforeId: string | null): boolean {
  const from = order.indexOf(id);
  if (from < 0) return false;
  if (beforeId === id) return false;
  order.splice(from, 1);
  const to = beforeId ? order.indexOf(beforeId) : order.length;
  order.splice(to < 0 ? order.length : to, 0, id);
  emit();
  return true;
}

export function closeOtherCompanionTabs(id?: string): boolean {
  const keep = id || activeId;
  if (!keep) return false;
  for (const tab of [...tabs.values()]) {
    if (tab.id !== keep) closeCompanionTab(tab.id);
  }
  return true;
}

export function deactivateCompanionTabs(): void {
  newCompanionTab();
}

export function pauseActiveCompanionTab(): void {
  const tab = activeId ? tabs.get(activeId) : null;
  const wc = tab?.view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  void wc
    .executeJavaScript(
      'document.querySelectorAll("video,audio").forEach((el) => { try { el.pause(); } catch (e) {} })'
    )
    .catch(() => undefined);
}

export function activateCompanionTab(id: string): boolean {
  const tab = tabs.get(id);
  if (!tab) return false;
  activeId = id;
  tab.lastActiveAt = Date.now();
  materializeActiveTab();
  layoutCompanionTabs();
  emit();
  return true;
}

export function navigateCompanionTab(action: 'back' | 'forward' | 'reload'): void {
  const tab = activeId ? tabs.get(activeId) : null;
  const wc = tab?.view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  if (action === 'reload') wc.reload();
  else if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === 'forward' && wc.navigationHistory.canGoForward()) {
    wc.navigationHistory.goForward();
  }
}

export function toggleMuteCompanionTab(id?: string): boolean {
  const tab = id ? tabs.get(id) : activeId ? tabs.get(activeId) : null;
  if (!tab) return false;
  tab.muted = !tab.muted;
  if (tab.view) {
    try {
      tab.view.webContents.setAudioMuted(tab.muted);
    } catch {
      // ignore
    }
  }
  emit();
  return tab.muted;
}

export function findInCompanionTab(text: string, forward = true): boolean {
  const tab = activeId ? tabs.get(activeId) : null;
  const wc = tab?.view?.webContents;
  if (!wc || wc.isDestroyed() || !text) return false;
  wc.findInPage(text, { forward, findNext: true });
  return true;
}

export function stopCompanionFind(): void {
  const tab = activeId ? tabs.get(activeId) : null;
  const wc = tab?.view?.webContents;
  if (!wc || wc.isDestroyed()) return;
  wc.stopFindInPage('clearSelection');
}

export function setRate(id: string, raw: number): number {
  const tab = tabs.get(id);
  if (!tab) return 1;
  tab.rate = clampMediaRate(raw, tab.rate);
  applyRate(tab);
  const settings = loadSettings();
  settings.general.mediaRate = tab.rate;
  if (settings.general.mediaRememberSite !== false) {
    const host = mediaSiteKey(tab.url);
    if (host) settings.general.mediaSiteRates = { ...settings.general.mediaSiteRates, [host]: tab.rate };
  }
  saveSettings(settings);
  emit();
  return tab.rate;
}

export function setCompanionTabZoom(id: string, action: 'in' | 'out' | 'reset'): number {
  const tab = tabs.get(id);
  if (!tab) return 1;
  if (action === 'reset') setZoom(tab, 1);
  else setZoom(tab, tab.zoom + (action === 'in' ? 0.1 : -0.1));
  return tab.zoom;
}

export function setCompanionTabZoomValue(id: string, value: number): number {
  const tab = tabs.get(id);
  if (!tab) return 1;
  setZoom(tab, value);
  return tab.zoom;
}


export function showCompanionTabMenu(id: string): void {
  const tab = tabs.get(id);
  if (!tab) return;
  const winTarget = win;
  const menu = Menu.buildFromTemplate([
    { label: '新建标签页', click: () => newCompanionTab() },
    {
      label: '重新打开关闭的标签页',
      enabled: closedUrls.length > 0,
      click: () => reopenClosedCompanionTab()
    },
    { type: 'separator' },
    { label: '关闭标签页', click: () => closeCompanionTab(id) },
    { label: tab.muted ? '取消静音' : '静音标签页', click: () => toggleMuteCompanionTab(id) },
    { label: '关闭其他标签页', enabled: tabs.size > 1, click: () => closeOtherCompanionTabs(id) },
    { type: 'separator' },
    {
      label: '复制链接',
      enabled: /^https?:/i.test(tab.url),
      click: () => {
        if (tab.url) clipboard.writeText(tab.url);
      }
    },
    {
      label: '在主窗口中打开',
      enabled: /^https?:/i.test(tab.url) && Boolean(openInMainHandler),
      click: () => {
        if (tab.url) openInMainHandler?.(tab.url);
      }
    }
  ]);
  menu.popup({ window: winTarget || undefined });
}

function destroyTabView(tab: TabRecord): void {
  if (!tab.view) return;
  try {
    win?.contentView.removeChildView(tab.view);
    tab.view.webContents.close();
  } catch {
    // ignore
  }
  tab.view = null;
}

function suspendIdleTabs(): void {
  const minutes = Number(loadSettings().general.suspendMinutes) || 5;
  if (minutes <= 0) return;
  const cutoff = Date.now() - minutes * 60 * 1000;
  let changed = false;
  for (const [id, tab] of tabs) {
    if (id === activeId || !tab.view || tab.audible || tab.loading) continue;
    if (tab.lastActiveAt > cutoff) continue;
    destroyTabView(tab);
    tab.suspended = true;
    changed = true;
  }
  if (changed) emit();
}

export function closeAllCompanionTabs(): void {
  sessionSuppressed = true;
  for (const tab of [...tabs.values()]) destroyTabView(tab);
  tabs = new Map();
  order = [];
  activeId = null;
  closedUrls.length = 0;
  emit();
  sessionSuppressed = false;
}

export function attachCompanionTabs(target: BrowserWindow): void {
  win = target;
  tabs = new Map();
  order = [];
  activeId = null;
  seq = 0;
  hidden = false;
  userWantsWeb = false;
  closedUrls.length = 0;

  const restore = loadSettings().general.companionRestoreTabs !== false;
  if (restore) {
    const session = loadCompanionSession();
    for (const url of session.urls) {
      const tab: TabRecord = {
        id: `ct${++seq}`,
        view: null,
        url,
        title: '',
        favicon: '',
        loading: false,
        rate: resolveMediaRate(loadSettings().general, url),
        zoom: siteZoom(url),
        audible: false,
        muted: false,
        suspended: true,
        error: '',
        lastActiveAt: 0
      };
      tabs.set(tab.id, tab);
      order.push(tab.id);
    }
    activeId = order[session.activeIndex] || order[0] || null;
  }

  if (suspendTimer) clearInterval(suspendTimer);
  suspendTimer = setInterval(suspendIdleTabs, 60 * 1000);
  suspendTimer.unref?.();
  if (audioTimer) clearInterval(audioTimer);
  audioTimer = setInterval(() => {
    let changed = false;
    for (const tab of tabs.values()) {
      const wc = tab.view?.webContents;
      if (!wc || wc.isDestroyed()) continue;
      try {
        const audible = wc.isCurrentlyAudible();
        const muted = wc.isAudioMuted();
        if (tab.audible !== audible || tab.muted !== muted) {
          tab.audible = audible;
          tab.muted = muted;
          changed = true;
        }
      } catch {
        // ignore
      }
    }
    if (changed) emit();
  }, 2000);
  audioTimer.unref?.();
}

export function detachCompanionTabs(): void {
  if (suspendTimer) clearInterval(suspendTimer);
  if (audioTimer) clearInterval(audioTimer);
  suspendTimer = null;
  audioTimer = null;
  sessionSuppressed = false;
  scheduleCompanionSessionSave(sessionSnapshot());
  flushCompanionSession();
  closeAllCompanionTabs();
  win = null;
}

export function companionTabsResize(): void {
  layoutCompanionTabs();
}
