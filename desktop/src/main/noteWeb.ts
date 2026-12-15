import { Menu, WebContentsView, clipboard, shell, type MenuItemConstructorOptions, type Rectangle } from 'electron';
import type { NoteWebState } from '../shared/types';
import { getCompanionWindow } from './companion';

/**
 * 笔记侧栏里的内嵌网页：只保留一个原生 WebContentsView，挂在随身窗口上。
 * 位置由笔记面板里的占位元素实时量出来上报，面板关闭/切走时立即摘掉，
 * 不会盖住笔记正文或 AI 面板。
 */
let view: WebContentsView | null = null;
let attached = false;
let visible = false;
let bounds: Rectangle = { x: 0, y: 0, width: 0, height: 0 };
let lastUrl = '';
let error = '';

function isHttpUrl(raw: string): boolean {
  return /^https?:\/\//i.test(raw);
}

export function normalizeNoteWebUrl(raw: string): string {
  let value = String(raw || '').trim();
  if (!value) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = 'https://' + value;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

function sendState(): void {
  const host = getCompanionWindow();
  if (!host || host.isDestroyed()) return;
  host.webContents.send('note-web:state', noteWebState());
}

function detach(): void {
  const host = getCompanionWindow();
  if (!view) {
    attached = false;
    return;
  }
  if (attached && host) {
    try {
      host.contentView.removeChildView(view);
    } catch {
      // 窗口正在关闭时忽略
    }
  }
  attached = false;
}

function attach(): void {
  const host = getCompanionWindow();
  if (!host || !view) return;
  if (bounds.width <= 0 || bounds.height <= 0) return;
  if (!attached) {
    try {
      host.contentView.addChildView(view);
      attached = true;
    } catch {
      return;
    }
  }
  view.setBounds(bounds);
  try {
    view.setVisible(true);
  } catch {
    // ignore
  }
}

function ensureView(): WebContentsView {
  if (view && !view.webContents.isDestroyed()) return view;
  view = null;
  attached = false;
  const created = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  view = created;
  const wc = created.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) {
      lastUrl = url;
      void wc.loadURL(url).catch(() => undefined);
    }
    return { action: 'deny' };
  });
  wc.on('did-start-loading', () => {
    error = '';
    sendState();
  });
  wc.on('did-stop-loading', () => sendState());
  wc.on('did-navigate', (_event, url) => {
    lastUrl = url;
    sendState();
  });
  wc.on('did-navigate-in-page', (_event, url) => {
    lastUrl = url;
    sendState();
  });
  wc.on('page-title-updated', () => sendState());
  wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    error = description || `加载失败（${code}）`;
    sendState();
  });
  wc.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = [
      { label: '后退', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: '前进', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: '刷新', click: () => wc.reload() },
      { type: 'separator' }
    ];
    if (params.linkURL && isHttpUrl(params.linkURL)) {
      template.push(
        { label: '在笔记面板打开链接', click: () => void wc.loadURL(params.linkURL).catch(() => undefined) },
        { label: '复制链接', click: () => clipboard.writeText(params.linkURL) },
        { label: '在外部浏览器打开', click: () => void shell.openExternal(params.linkURL) },
        { type: 'separator' }
      );
    }
    if (params.selectionText) {
      template.push({ label: '复制', role: 'copy' });
    }
    template.push({ label: '在外部浏览器打开当前页', click: () => { const current = wc.getURL() || lastUrl; if (isHttpUrl(current)) void shell.openExternal(current); } });
    Menu.buildFromTemplate(template).popup({ window: getCompanionWindow() || undefined });
  });
  return created;
}

export function noteWebState(): NoteWebState {
  const wc = view && !view.webContents.isDestroyed() ? view.webContents : null;
  if (!wc) {
    return { url: lastUrl, title: '', loading: false, canBack: false, canForward: false, error: '' };
  }
  return {
    url: wc.getURL() || lastUrl,
    title: wc.getTitle() || '',
    loading: wc.isLoading(),
    canBack: wc.navigationHistory.canGoBack(),
    canForward: wc.navigationHistory.canGoForward(),
    error
  };
}

export function noteWebOpen(raw: string): NoteWebState {
  const url = normalizeNoteWebUrl(raw);
  if (!url) throw new Error('网址无效（只支持 http/https）');
  const host = getCompanionWindow();
  if (!host) throw new Error('随身窗口未打开');
  const created = ensureView();
  lastUrl = url;
  error = '';
  visible = true;
  attach();
  void created.webContents.loadURL(url).catch((err: Error) => {
    error = err.message || '网页加载失败';
    sendState();
  });
  sendState();
  return noteWebState();
}

export function noteWebSetBounds(rect: { x?: unknown; y?: unknown; width?: unknown; height?: unknown }): void {
  bounds = {
    x: Math.max(0, Math.round(Number(rect?.x) || 0)),
    y: Math.max(0, Math.round(Number(rect?.y) || 0)),
    width: Math.max(0, Math.round(Number(rect?.width) || 0)),
    height: Math.max(0, Math.round(Number(rect?.height) || 0))
  };
  if (visible) attach();
  else if (attached && view) view.setBounds(bounds);
}

export function noteWebSetVisible(next: boolean): void {
  visible = next === true;
  if (visible) attach();
  else detach();
  sendState();
}

export function noteWebHide(): void {
  visible = false;
  detach();
}

export function noteWebBack(): boolean {
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed() || !wc.navigationHistory.canGoBack()) return false;
  wc.navigationHistory.goBack();
  return true;
}

export function noteWebForward(): boolean {
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed() || !wc.navigationHistory.canGoForward()) return false;
  wc.navigationHistory.goForward();
  return true;
}

export function noteWebReload(): boolean {
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed()) return false;
  wc.reload();
  return true;
}

export function noteWebStop(): boolean {
  const wc = view?.webContents;
  if (!wc || wc.isDestroyed()) return false;
  wc.stop();
  return true;
}

export async function noteWebExternal(): Promise<boolean> {
  const wc = view?.webContents;
  const url = (wc && !wc.isDestroyed() ? wc.getURL() : lastUrl) || lastUrl;
  if (!isHttpUrl(url)) return false;
  await shell.openExternal(url);
  return true;
}

export function noteWebDispose(): void {
  detach();
  if (view && !view.webContents.isDestroyed()) {
    try {
      view.webContents.close();
    } catch {
      // ignore
    }
  }
  view = null;
  visible = false;
  lastUrl = '';
  error = '';
}
