import {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  dialog,
  session,
  shell,
  type WebContentsView
} from 'electron';
import {
  attachBrowserView,
  closeBrowserView,
  createBrowserView,
  detachBrowserView
} from './browserView';
import type { MenuItemConstructorOptions, WebContents, WebFrameMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { FindResult, LayoutRect, TabGroup, TabInfo } from '../shared/types';
import type { SearchEngineId } from '../shared/searchEngines';
import { normalizeUrl } from './url';
import { neighborAfterClose } from './tabOrder';
import { SELECTION_TOOLBAR_SCRIPT } from './selectionToolbar';
import { setZoomTarget } from './zoomTarget';
import { applyPageDarkMode } from './pageTheme';
import { normalizeSelectionAction } from './selectionAction';
import {
  BILIBILI_PIP_SCRIPT,
  BILIBILI_SMOOTH_SCRIPT,
  MEDIA_CONTROL_SCRIPT
} from './mediaControl';

import { AUTOPLAY_GUARD_SCRIPT } from './autoplayGuard';
import {
  actionForStroke,
  effectiveShortcuts,
  shortcutDisplay,
  type ShortcutActionId
} from '../shared/shortcuts';
import { strokeFromEvent } from '../shared/shortcutKeys';
import { loadSettings, saveSettings } from './settings';
import { BILIBILI_HOME } from '../shared/bilibili';
import {
  isPlayableVideoFile,
  localPlayerUrl,
  localVideoInfo,
  localVideoTitle
} from './localVideo';
import { listSavedTracks, savedTrackLines } from './library/savedTracks';
import { probePageVideo } from './pageVideo';
import { clearMediaFor, noteMediaRequest } from './mediaSniffer';
import {
  clampMediaRate,
  mediaSiteKey,
  resolveMediaRate,
  sanitizeMediaSiteRates
} from '../shared/media';

// 后台标签闲置多久后释放渲染进程。环境变量用于测试覆盖。
const ENV_SUSPEND_MS = Number(process.env.BSUB_SUSPEND_MS) || 0;

const DEFAULT_SUSPEND_MS = 5 * 60 * 1000;



let mediaSnifferInstalled = false;

/** 只监听、不拦截：onCompleted 没有回调，不会让请求等主进程。 */
function installMediaSniffer(): void {
  if (mediaSnifferInstalled) return;
  mediaSnifferInstalled = true;
  try {
    session.defaultSession.webRequest.onCompleted(
      { urls: ['*://*/*'], types: ['media'] },
      (details) => {
        if (details.webContentsId) noteMediaRequest(details.webContentsId, details.url);
      }
    );
  } catch {
    // 默认会话未就绪时忽略
  }
}

const KEY_TO_CODE: Record<string, string> = {
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  ';': 'Semicolon',
  "'": 'Quote',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  '\\': 'Backslash',
  '-': 'Minus',
  '=': 'Equal',
  '`': 'Backquote',
  ' ': 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  Escape: 'Escape',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert'
};

/** before-input-event 的 code 有时为空（合成事件/旧版本），按 key 反推。 */
function inputCode(input: { code?: string; key: string }): string {
  if (input.code) return input.code;
  const key = input.key;
  if (/^[a-zA-Z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (/^\d$/.test(key)) return `Digit${key}`;
  if (/^F\d{1,2}$/.test(key)) return key;
  return KEY_TO_CODE[key] || '';
}

interface TabRecord {
  id: string;
  view: WebContentsView | null;
  title: string;
  url: string;
  loading: boolean;
  favicon?: string;
  suspended: boolean;
  lastActiveAt: number;
  zoom: number;
  /** 该标签的播放倍速（每个标签独立，便于按站点记忆） */
  rate: number;
  pinned?: boolean;
  audible?: boolean;
  muted?: boolean;
  groupId?: string;
  lastHttpUrl?: string;
  /** 页面是否处于 HTML 全屏（视频全屏）；Esc 优先退出它。 */
  htmlFullscreen?: boolean;
  /** 单页应用地址兜底轮询（B 站切换视频偶尔不触发 did-navigate-in-page）。 */
  urlWatch?: ReturnType<typeof setInterval>;
  loadPromise?: Promise<void>;
  /** 会话恢复的标签：用户操作前不让页面自动播放。 */
  suppressAutoplay?: boolean;
  /** 恢复会话的标签先静音，等用户第一次操作页面再自动解除，避免启动时响一下。 */
  muteUntilInteraction?: boolean;
  /** 本地视频文件；有值时页面加载的是本地播放页。 */
  localFile?: string;
  /** 把已入库字幕推给本地播放页的定时器。 */
  localTimer?: ReturnType<typeof setInterval>;
  /** 通用网页视频探测结果（侧栏据此把页面当视频页）。 */
  hasVideo?: boolean;
  videoStamp?: string;
  videoTitle?: string;
  videoDuration?: number;
  videoIdentity?: string;
  videoTimer?: ReturnType<typeof setInterval>;
  probingVideo?: boolean;
}

/** 后台标签的 WebContentsView 不可见时 capturePage 取不到画面，切走前先留一张缩略图。 */
interface TabPreviewShot {
  dataUrl: string;
  at: number;
}

let bridgeCache: string | null = null;

function tabKey(value: string): string {
  try {
    const parsed = new URL(value);
    if (!/^https?:$/.test(parsed.protocol)) return value;
    parsed.hash = '';
    // 时间戳参数只决定播放位置，同一视频仍算同一个标签。
    parsed.searchParams.delete('t');
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin}${pathname}${parsed.search}`;
  } catch {
    return value;
  }
}

function bridgeSource(): string {
  if (bridgeCache) return bridgeCache;
  const candidates = [
    path.join(process.resourcesPath, 'page-bridge.js'),
    path.join(app.getAppPath(), 'resources/page-bridge.js'),
    path.resolve(app.getAppPath(), '../shizi-extension/src/content/page-bridge.js')
  ];
  for (const file of candidates) {
    try {
      bridgeCache = fs.readFileSync(file, 'utf8');
      return bridgeCache;
    } catch {
      // 尝试下一个候选路径
    }
  }
  throw new Error('找不到 page-bridge.js，请先运行 npm run sync:bridge');
}

function searchPref(): { engine: SearchEngineId; customUrl: string } {
  const general = loadSettings().general;
  return { engine: general.searchEngine || 'bing', customUrl: general.searchEngineCustom || '' };
}

export class TabManager {
  private readonly tabs = new Map<string, TabRecord>();
  private readonly creating = new Map<string, Promise<void>>();
  private activeId: string | null = null;
  private bounds: LayoutRect = { x: 0, y: 0, width: 0, height: 0 };
  private suspendAfterMs = ENV_SUSPEND_MS > 0 ? Math.max(2000, ENV_SUSPEND_MS) : DEFAULT_SUSPEND_MS;
  private suspendTimer: NodeJS.Timeout | null = null;
  private audioTimer: NodeJS.Timeout | null = null;
  // Ctrl+Shift+T 用：最近关掉的标签（最多 20 个）。
  private readonly closedStack: Array<{ url: string; title: string }> = [];
  private readonly groups = new Map<string, TabGroup>();
  private readonly previewShots = new Map<string, TabPreviewShot>();
  /** 当前生效的快捷键（动作 id → 键位），保存设置后刷新。 */
  private shortcutMap: Record<ShortcutActionId, string> = effectiveShortcuts(
    loadSettings().general.shortcuts
  );
  /** 倍速落盘节流：拖动滑块/长按快捷键时只保留最后一次。 */
  private pendingRateSave: { site: string; rate: number } | null = null;
  private rateSaveTimer: NodeJS.Timeout | null = null;
  private pendingSiteZoomSave: { site: string; zoom: number } | null = null;
  private siteZoomSaveTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly win: BrowserWindow,
    private readonly onChanged: (tabs: TabInfo[]) => void,
    private readonly onFindResult?: (result: FindResult) => void,
    private readonly onVisited?: (visit: { url: string; title: string; favicon?: string }) => void
  ) {
    installMediaSniffer();
    this.startSuspendTimer();
    this.audioTimer = setInterval(() => this.refreshAudioState(), 1000);
    this.audioTimer.unref?.();
  }

  private refreshAudioState(): void {
    let changed = false;
    for (const record of this.tabs.values()) {
      if (!record.view || record.suspended) continue;
      try {
        const wc = record.view.webContents;
        if (wc.isDestroyed()) continue;
        const audible = wc.isCurrentlyAudible();
        const muted = wc.isAudioMuted();
        if (record.audible !== audible || record.muted !== muted) {
          record.audible = audible;
          record.muted = muted;
          changed = true;
        }
      } catch {
        // ignore
      }
    }
    if (changed) this.emit();
  }

  private startSuspendTimer(): void {
    if (this.suspendTimer) clearInterval(this.suspendTimer);
    const checkMs = Math.min(30000, Math.max(1000, Math.floor(this.suspendAfterMs / 2)));
    this.suspendTimer = setInterval(() => this.suspendIdle(), checkMs);
    this.suspendTimer.unref?.();
  }

  /** 主题变化后，把所有标签的网页深浅色重新对齐到 theme。 */
  setWebDarkMode(): void {
    for (const record of this.tabs.values()) {
      const wc = record.view?.webContents;
      if (!wc || wc.isDestroyed()) continue;
      void applyPageDarkMode(wc);
    }
  }

  setSuspendMinutes(minutes: number): void {
    if (ENV_SUSPEND_MS > 0) return;
    const safe = Math.min(120, Math.max(1, Math.round(minutes || 5)));
    this.suspendAfterMs = safe * 60 * 1000;
    this.startSuspendTimer();
  }

  async create(
    input = BILIBILI_HOME,
    options: {
      activate?: boolean;
      wait?: boolean;
      suppressAutoplay?: boolean;
      muteUntilInteraction?: boolean;
      localFile?: string;
    } = {}
  ): Promise<string> {
    const id = randomUUID();
    // 会话恢复会把本地标签的 file:// 地址原样传回来；识别成本地视频而不是搜索词。
    const restoredLocal =
      !options.localFile && /^file:\/\//i.test(String(input || '').trim())
        ? (() => {
            try {
              return fileURLToPath(String(input).trim());
            } catch {
              return '';
            }
          })()
        : '';
    const localFile =
      options.localFile ||
      (restoredLocal && isPlayableVideoFile(restoredLocal) ? restoredLocal : undefined);
    const url = localFile
      ? pathToFileURL(localFile).toString()
      : normalizeUrl(input, searchPref());
    const record: TabRecord = {
      id,
      view: null,
      title: localFile ? localVideoTitle(localFile) : '新标签页',
      url,
      localFile,
      hasVideo: Boolean(localFile),
      suppressAutoplay: options.suppressAutoplay === true,
      muteUntilInteraction: options.muteUntilInteraction === true,
      lastHttpUrl: /^https?:/i.test(url) ? url : undefined,
      loading: true,
      suspended: false,
      audible: false,
      muted: false,
      lastActiveAt: Date.now(),
      zoom: this.siteZoomFor(url),
      rate: resolveMediaRate(loadSettings().general, url)
    };
    this.tabs.set(id, record);

    await this.ensureView(record);
    if (options.activate === false) {
      try {
        record.view?.setVisible(false);
      } catch {
        // ignore
      }
    } else {
      this.setActive(id);
    }
    console.log('[tab] created', id, url, `suspendAfter=${this.suspendAfterMs}ms`);
    this.emit();
    if (options.wait && record.loadPromise) {
      await record.loadPromise.catch(() => undefined);
    }
    return id;
  }

  // 创建（或重建）一个标签的 WebContentsView。休眠标签恢复时也走这里。
  private ensureView(record: TabRecord): Promise<void> {
    if (record.view) return Promise.resolve();
    const existing = this.creating.get(record.id);
    if (existing) return existing;

    const task = (async () => {
      const view = createBrowserView({ background: 'theme', backgroundThrottling: false });
      // 不要给 WebContentsView 设圆角：圆角裁剪会让整页走遮罩合成，
      // 视频页每帧都要过 mask，1080P 播放时会出现数秒级的合成停顿。
      view.webContents.setZoomFactor(record.zoom || 1);
      view.webContents.on('focus', () => setZoomTarget('tab'));

      record.view = view;
      record.suspended = false;
      record.loading = true;
      // 恢复会话的页面在加载前就静音，避免媒体元素抢跑出半秒声音；
      // 用户第一次点/按/滚页面时，autoplay guard 会通知这里解除。
      if (record.muteUntilInteraction || record.muted) {
        try {
          view.webContents.setAudioMuted(true);
          record.muted = true;
        } catch {
          // ignore
        }
      }

      // 向导/拖拽期间 activeViewVisible 可能是 false：
      // 新建视图不能无脑显示，否则会把向导遮罩盖住。
      attachBrowserView(this.win, view, this.bounds, this.activeViewVisible);
      this.wire(record);

      // prepare 会先导航到 about:blank 来挂 CDP；这里先把目标地址记下来，
      // 避免 about:blank 的导航事件把 record.url 覆盖掉。
      // 本地视频实际加载播放页，record.url 仍保存视频文件地址。
      const target = record.localFile
        ? localPlayerUrl(record.localFile)
        : record.url || 'about:blank';

      // 必须先加载一次，CDP 才能正常挂上；随后注入 page-bridge。
      await this.prepare(view, record.suppressAutoplay === true);
      // 拦截脚本只对「恢复出来的这一页」生效；之后用户自己导航/休眠重建不再拦。
      record.suppressAutoplay = false;
      if (!record.localFile) record.url = target;

      void view.webContents
        .loadURL(target)
        .then(async () => {
          const version = await view.webContents
            .executeJavaScript('window.__BSUB_PAGE_BRIDGE__?.version ?? null')
            .catch(() => null);
          console.log('[tab] page ready', target, 'bridge=', version);
        })
        .catch((err: Error) => {
          console.warn('[tab] loadURL 失败', target, err.message);
        });

      this.emit();
    })();

    this.creating.set(record.id, task);
    return task.finally(() => {
      this.creating.delete(record.id);
    });
  }

  private async prepare(view: WebContentsView, suppressAutoplay = false): Promise<void> {
    const wc = view.webContents;
    try {
      await wc.loadURL('about:blank');
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
      await wc.debugger.sendCommand('Page.enable');
      // Chromium 会把“被遮挡”的视图标记为后台并节流渲染，表现为周期性主线程停顿。
      // 逐视图强制回到 active（必须在页面加载完成后调用）。
      wc.on('did-finish-load', () => {
        if (wc.isDestroyed()) return;
        wc.debugger
          .sendCommand('Page.setWebLifecycleState', { state: 'active' })
          .catch(() => undefined);
      });
      await applyPageDarkMode(wc);
      if (suppressAutoplay) {
        await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
          source: AUTOPLAY_GUARD_SCRIPT
        });
      }
      await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: bridgeSource()
      });
      await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: MEDIA_CONTROL_SCRIPT
      });
      await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
        source: BILIBILI_PIP_SCRIPT
      });
      if (loadSettings().general.bilibiliCompat === true) {
        await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
          source: BILIBILI_SMOOTH_SCRIPT
        });
      }
      // 页内倍速面板 / 快捷键通过 binding 把动作送回主进程。
      await wc.debugger.sendCommand('Runtime.enable');
      await wc.debugger.sendCommand('Runtime.addBinding', {
        name: '__bsubMediaAction'
      });
      if (loadSettings().general.selectionToolbar !== false) {
        await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', {
          source: SELECTION_TOOLBAR_SCRIPT
        });
        await wc.debugger.sendCommand('Runtime.addBinding', {
          name: '__bsubSelectionAction'
        });
        wc.debugger.on('message', (_event, method, params) => {
          if (method !== 'Runtime.bindingCalled' || params?.name !== '__bsubSelectionAction') {
            return;
          }
          try {
            const data = JSON.parse(String(params.payload || '{}')) as {
              action?: string;
              text?: string;
            };
            const text = String(data.text || '').slice(0, 4000);
            if (!text) return;
            const action = normalizeSelectionAction(data.action);
            this.win.webContents.send('app:selection-action', { action, text });
          } catch (error) {
            console.warn('[selection] 解析划词动作失败:', (error as Error).message);
          }
        });
      }
    } catch (err) {
      console.warn('[tab] 注入 page-bridge 失败:', (err as Error).message);
    }
  }

  private wire(record: TabRecord): void {
    const view = record.view;
    if (!view) return;
    const wc = view.webContents;
    const touch = () => this.emit();
    const ownerWindow = () => BrowserWindow.fromWebContents(wc);

    // 单页应用地址兜底：B 站切换视频时偶尔不触发 did-navigate-in-page，
    // 侧栏会停在上一个视频。每秒对一次 wc.getURL()，地址变了就通知渲染层。
    if (!record.urlWatch) {
      record.urlWatch = setInterval(() => {
        if (wc.isDestroyed()) return;
        // 本地视频的 wc 地址是播放页，不能覆盖 record.url（它保存视频文件地址）。
        if (record.localFile) return;
        let current = '';
        try {
          current = wc.getURL();
        } catch {
          return;
        }
        if (!current || current === 'about:blank' || current === record.url) return;
        clearMediaFor(wc.id);
        record.url = current;
        if (/^https?:/i.test(current)) record.lastHttpUrl = current;
        this.previewShots.delete(record.id);
        this.emit();
      }, 1000);
      record.urlWatch.unref?.();
    }

    wc.debugger.on('message', (_event, method, params) => {
      if (method !== 'Runtime.bindingCalled' || params?.name !== '__bsubMediaAction') return;
      this.handleMediaAction(record, String(params?.payload || ''));
    });

    wc.on('dom-ready', () => {
      void this.pushMediaState(record);
      if (!record.localFile) void this.probeVideo(record);
    });

    // 本地视频：定时把已入库的字幕推给播放页做悬浮层（转写完成后下一轮就出现）。
    if (record.localFile && !record.localTimer) {
      const push = () => this.pushLocalLines(record);
      push();
      record.localTimer = setInterval(push, 2000);
      record.localTimer.unref?.();
    }

    // 通用网页视频：只探测当前标签，避免每个后台页都跑脚本。
    if (!record.localFile && !record.videoTimer) {
      const probe = () => {
        if (this.activeId === record.id) void this.probeVideo(record);
      };
      probe();
      record.videoTimer = setInterval(probe, 1000);
      record.videoTimer.unref?.();
    }

    wc.on('context-menu', (_event, params) => {
      const selected = String(params.selectionText || '').trim();
      const pageUrl = params.pageURL || record.url;
      const sendAction = (action: string) => {
        this.win.webContents.send('web:context-action', {
          action,
          text: selected.slice(0, 8000),
          url: pageUrl,
          title: wc.getTitle()
        });
      };
      const template: MenuItemConstructorOptions[] = [];
      if (selected) {
        template.push(
          { label: '用 AI 解释选中', click: () => sendAction('explain') },
          { label: '用 AI 翻译选中', click: () => sendAction('translate') },
          { label: '用 AI 总结选中', click: () => sendAction('summarize') },
          { label: '用 AI 提问选中', click: () => sendAction('ask') },
          { label: '朗读选中', click: () => sendAction('speak') },
          { label: '搜索选中', click: () => sendAction('search') },
          { label: '复制选中', click: () => clipboard.writeText(selected) },
          { type: 'separator' }
        );
      }
      template.push(
        { label: '用 AI 总结本页', click: () => sendAction('summarize-page') },
        { label: '就当前页面提问', click: () => sendAction('ask-page') },
        { label: '翻译此页', click: () => sendAction('translate-page') },
        { label: '阅读模式', click: () => sendAction('reader') },
        { type: 'separator' },
        { label: '添加书签…', click: () => sendAction('bookmark') },
        { label: '加入阅读列表', click: () => sendAction('reading-list') },
        {
          label: '复制标题与链接',
          click: () => clipboard.writeText(`${wc.getTitle()}\n${pageUrl}`)
        },
        { label: '复制页面链接', click: () => clipboard.writeText(pageUrl) },
        { label: '打印…', click: () => wc.print() },
        { type: 'separator' },
        {
          label: '后退',
          enabled: this.httpHistoryIndex(wc, -1) !== null,
          click: () => this.back()
        },
        {
          label: '前进',
          enabled: this.httpHistoryIndex(wc, 1) !== null,
          click: () => this.forward()
        },
        { label: '刷新', click: () => wc.reload() }
      );
      if (params.isEditable) {
        const flags = params.editFlags;
        template.push(
          { type: 'separator' },
          { label: '剪切', role: 'cut', enabled: flags.canCut },
          { label: '复制', role: 'copy', enabled: flags.canCopy },
          { label: '粘贴', role: 'paste', enabled: flags.canPaste },
          { label: '全选', role: 'selectAll', enabled: flags.canSelectAll }
        );
      }
      if (params.misspelledWord && params.dictionarySuggestions.length) {
        template.push(
          ...params.dictionarySuggestions.slice(0, 5).map((word) => ({
            label: word,
            click: () => wc.replaceMisspelling(word)
          }))
        );
      }
      if (params.linkURL) {
        template.push(
          { type: 'separator' },
          {
            label: '在新标签页打开链接',
            click: () => void this.create(params.linkURL)
          },
          { label: '在默认浏览器打开', click: () => void shell.openExternal(params.linkURL) },
          { label: '复制链接地址', click: () => clipboard.writeText(params.linkURL) },
          {
            label: '下载链接',
            enabled: /^https?:/i.test(params.linkURL),
            click: () => wc.downloadURL(params.linkURL)
          },
          ...(params.linkText
            ? [{ label: '复制链接文字', click: () => clipboard.writeText(params.linkText) }]
            : [])
        );
      }
      if (params.srcURL) {
        template.push(
          { type: 'separator' },
          { label: '复制图片', click: () => wc.copyImageAt(params.x, params.y) },
          {
            label: '图片另存为…',
            enabled: /^https?:/i.test(params.srcURL),
            click: () => wc.downloadURL(params.srcURL)
          },
          { label: '复制图片地址', click: () => clipboard.writeText(params.srcURL) }
        );
      }
      if (!app.isPackaged) {
        template.push(
          { type: 'separator' },
          { label: '检查元素', click: () => wc.inspectElement(params.x, params.y) }
        );
      }
      Menu.buildFromTemplate(template).popup({ window: this.win });
    });
    wc.on('did-frame-finish-load', () => {
      void this.pushMediaState(record);
    });

    wc.on('enter-html-full-screen', () => {
      // Electron 默认会把窗口切成全屏（enter-html-full-screen 触发时窗口已经全屏），
      // Windows 全屏会连标题栏一起隐藏，最小化/关闭都按不到。
      // 这里立刻退出「窗口全屏」，但页面自身的 HTML 全屏会保留，视频继续铺满网页区域。
      record.htmlFullscreen = true;
      const win = ownerWindow();
      if (win?.isFullScreen()) win.setFullScreen(false);
      // 个别机器上事件早于窗口全屏完成，稍后再确认一次。
      setTimeout(() => {
        if (record.htmlFullscreen && win && !win.isDestroyed() && win.isFullScreen()) {
          win.setFullScreen(false);
        }
      }, 120).unref?.();
    });
    wc.on('leave-html-full-screen', () => {
      record.htmlFullscreen = false;
      // 退出全屏是尺寸/合成器状态变化最大的一步：等布局恢复后再重报一次，
      // 否则原生视图可能停在旧尺寸上，表现成整块白屏。
      setTimeout(() => {
        if (record.view && !record.view.webContents.isDestroyed()) {
          this.refreshActiveView();
        }
      }, 180).unref?.();
    });
    wc.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const win = ownerWindow();
      if (input.key === 'Escape') {
        if (record.htmlFullscreen) {
          event.preventDefault();
          void wc
            .executeJavaScript(
              'document.fullscreenElement ? document.exitFullscreen().catch(() => null) : null'
            )
            .catch(() => undefined);
          record.htmlFullscreen = false;
          return;
        }
        if (!win?.isFullScreen()) return;
        event.preventDefault();
        void wc
          .executeJavaScript(
            'document.fullscreenElement ? document.exitFullscreen().catch(() => null) : null'
          )
          .catch(() => undefined);
        win.setFullScreen(false);
        return;
      }
      if (input.key === 'F11') {
        event.preventDefault();
        win?.setFullScreen(!win.isFullScreen());
        return;
      }
      if (input.control && (input.key === '=' || input.key === '+')) {
        event.preventDefault();
        this.zoomIn();
        return;
      }
      if (input.control && (input.key === '-' || input.key === '_')) {
        event.preventDefault();
        this.zoomOut();
        return;
      }
      if (input.control && input.key === '0') {
        event.preventDefault();
        this.zoomReset();
        return;
      }
      // 可自定义动作：与渲染层共用 actionForStroke（用 code 匹配，避免 Ctrl+Shift+3 变 '#'）。
      const action = actionForStroke(
        strokeFromEvent({
          code: inputCode(input),
          ctrlKey: input.control,
          altKey: input.alt,
          shiftKey: input.shift,
          metaKey: input.meta
        }),
        this.shortcutMap,
        'page'
      );
      if (action) {
        event.preventDefault();
        this.win.webContents.send('app:shortcut', action);
        return;
      }
      if (input.control && input.shift && input.key.toLowerCase() === 'q') {
        event.preventDefault();
        app.quit();
      }
    });

    wc.on('page-title-updated', (_event, title) => {
      if (!title || title === 'about:blank') return;
      record.title = title;
      if (record.url && /^https?:/i.test(record.url)) {
        this.onVisited?.({ url: record.url, title, favicon: record.favicon });
      }
      touch();
    });
    wc.on('page-favicon-updated', (_event, icons) => {
      record.favicon = icons[0];
      if (record.url && /^https?:/i.test(record.url)) {
        this.onVisited?.({ url: record.url, title: record.title, favicon: record.favicon });
      }
      touch();
    });
    wc.on('did-navigate', (_event, url) => {
      if (record.localFile) {
        touch();
        return;
      }
      if (!url || url === 'about:blank') return;
      clearMediaFor(wc.id);
      record.url = url;
      if (/^https?:/i.test(url)) record.lastHttpUrl = url;
      if (/^https?:/i.test(url)) {
        this.onVisited?.({ url, title: record.title, favicon: record.favicon });
      }
      // 新页面沿用站点记忆 / 默认倍速；真正的下发在 dom-ready 之后。
      record.rate = this.resolveRateFor(url);
      this.previewShots.delete(record.id);
      void applyPageDarkMode(wc);
      touch();
    });
    wc.on('did-navigate-in-page', (_event, url) => {
      if (record.localFile) {
        touch();
        return;
      }
      if (!url || url === 'about:blank') return;
      clearMediaFor(wc.id);
      record.url = url;
      if (/^https?:/i.test(url)) record.lastHttpUrl = url;
      if (/^https?:/i.test(url)) {
        this.onVisited?.({ url, title: record.title, favicon: record.favicon });
      }
      touch();
    });
    wc.on('did-start-loading', () => {
      record.loading = true;
      // 重新加载同一地址时，旧页面的媒体地址已经不可靠。
      if (!record.localFile) clearMediaFor(wc.id);
      touch();
    });
    wc.on('did-stop-loading', () => {
      record.loading = false;
      void this.pushMediaState(record);
      if (this.activeId === record.id) void this.probeVideo(record);
      if (this.activeId === record.id) {
        const timer = setTimeout(() => {
          void this.capturePreview(record);
        }, 350);
        timer.unref?.();
      }
      touch();
    });
    wc.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      record.loading = false;
      console.warn('[tab] 加载失败', code, description, url);
      touch();
    });

    wc.on('zoom-changed', (_event, direction) => {
      // Ctrl + 滚轮：Chromium 只发方向，这里自己套用同样的 ±10% 步进。
      if (direction === 'in') this.zoomIn();
      else this.zoomOut();
    });

    wc.setWindowOpenHandler(({ url }) => {
      // 空白弹窗不是导航：画中画（Document PiP）等 API 会先开一个 about:blank 窗口
      // 再由页面填充内容。把它当标签页会得到一个空白页。
      if (!url || url === 'about:blank') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 480,
            height: 300,
            frame: false,
            alwaysOnTop: true,
            skipTaskbar: false,
            webPreferences: {
              session: session.defaultSession,
              contextIsolation: true,
              sandbox: true,
              nodeIntegration: false
            }
          }
        };
      }
      void this.create(url);
      return { action: 'deny' };
    });

    wc.on('found-in-page', (_event, result) => {
      this.onFindResult?.({
        tabId: record.id,
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
        finalUpdate: result.finalUpdate
      });
    });

  }

  private setActive(id: string): void {
    setZoomTarget('tab');
    const previousId = this.activeId;
    if (previousId && previousId !== id) {
      // 必须赶在 setVisible(false) 之前抓，否则后台视图取不到画面。
      const previous = this.tabs.get(previousId);
      if (previous?.view) void this.capturePreview(previous);
    }
    this.activeId = id;
    const active = this.tabs.get(id);
    if (active) {
      active.lastActiveAt = Date.now();
      void this.probeVideo(active);
    }

    for (const [tabId, record] of this.tabs) {
      if (!record.view) continue;
      try {
        record.view.setVisible(tabId === id && this.activeViewVisible);
      } catch {
        // setVisible 不可用时忽略
      }
    }
    if (active && active.view) active.view.setBounds(this.bounds);
    if (active?.view && !active.suspended) {
      const timer = setTimeout(() => {
        void this.capturePreview(active);
      }, 500);
      timer.unref?.();
    }
    this.emit();
  }

  async activate(id: string): Promise<void> {
    if (!this.tabs.has(id) || this.activeId === id) return;
    const record = this.tabs.get(id);
    if (!record) return;
    // 已休眠的标签在切回时才重建，页面重新加载（后台状态本来也不该保留）。
    if (!record.view || record.suspended) await this.ensureView(record);
    this.setActive(id);
  }

  /**
   * 从库/历史里打开视频：同一视频已经开着就切过去，不再堆重复标签。
   * `?t=` 只影响播放位置，不参与匹配；`ready` 为 false 时页面还在加载，
   * 调用方不要立刻 seek。
   */
  async openOrActivate(
    input: string
  ): Promise<{ id: string; reused: boolean; ready: boolean }> {
    const url = normalizeUrl(input, searchPref());
    const key = tabKey(url);
    for (const [id, record] of this.tabs) {
      if (!record.url || tabKey(record.url) !== key) continue;
      const ready = Boolean(record.view) && !record.suspended && !record.loading;
      await this.activate(id);
      return { id, reused: true, ready };
    }
    const id = await this.create(url);
    return { id, reused: false, ready: true };
  }

  close(id: string, nextId?: string): void {
    const record = this.tabs.get(id);
    if (!record) return;
    const order = [...this.tabs.keys()];

    const closeUrl = /^https?:/i.test(record.url) ? record.url : record.lastHttpUrl || '';
    if (closeUrl) {
      this.closedStack.push({ url: closeUrl, title: record.title || '' });
      if (this.closedStack.length > 20) this.closedStack.shift();
    }

    this.tabs.delete(id);
    this.previewShots.delete(id);
    if (record.groupId) {
      const group = this.groups.get(record.groupId);
      if (group && ![...this.tabs.values()].some((item) => item.groupId === group.id)) {
        this.groups.delete(group.id);
      }
    }
    this.releaseView(record);

    if (this.activeId === id) {
      // 渲染层知道固定/分组后的真实显示顺序，优先采用它给的邻居。
      const preferred =
        nextId && nextId !== id && this.tabs.has(nextId) ? nextId : null;
      const next = preferred ?? neighborAfterClose(order, id);
      this.activeId = next;
      if (next) {
        const nextRecord = this.tabs.get(next);
        if (nextRecord) {
          if (!nextRecord.view || nextRecord.suspended) {
            void this.ensureView(nextRecord).then(() => {
              if (this.activeId === next) this.setActive(next);
            });
          } else {
            try {
              nextRecord.view.setVisible(this.activeViewVisible);
            } catch {
              // ignore
            }
            nextRecord.view.setBounds(this.bounds);
          }
        }
      }
    }
    this.emit();
  }

  /** 拖拽排序：把标签移动到最后一次落点，Map 的插入顺序就是展示顺序。 */
  setMuted(id: string, muted: boolean): void {
    const record = this.tabs.get(id);
    if (!record) return;
    // 用户手动点了静音/取消静音，就不要再让“首次操作自动解除”覆盖它。
    record.muteUntilInteraction = false;
    record.muted = muted === true;
    try {
      record.view?.webContents.setAudioMuted(record.muted);
    } catch {
      // ignore
    }
    this.emit();
  }

  async sleepTab(id: string): Promise<boolean> {
    const record = this.tabs.get(id);
    if (!record || record.suspended || id === this.activeId) return false;
    this.suspend(record);
    return true;
  }

  /** 主窗口隐藏到后台/托盘一段时间后调用：释放所有可回收的网页渲染进程（正在出声的保留）。 */
  suspendHiddenTabs(): number {
    let count = 0;
    const now = Date.now();
    for (const record of this.tabs.values()) {
      if (record.suspended || !record.view) continue;
      const wc = record.view.webContents;
      try {
        if (!wc.isDestroyed() && wc.isCurrentlyAudible()) {
          record.lastActiveAt = now;
          continue;
        }
      } catch {
        // ignore
      }
      this.suspend(record);
      count += 1;
    }
    this.previewShots.clear();
    if (count > 0) console.log('[tabs] 窗口隐藏后释放后台页面', count);
    return count;
  }

  /** 主窗口重新显示时唤醒当前标签页（隐藏期间可能已被释放）。 */
  wakeActiveTab(): void {
    const record = this.activeRecord();
    if (!record) return;
    if (record.view && !record.suspended) return;
    void this.ensureView(record).then(() => {
      if (this.activeId !== record.id || !record.view || record.view.webContents.isDestroyed()) return;
      try {
        record.view.setBounds(this.bounds);
        record.view.setVisible(this.activeViewVisible);
      } catch {
        // ignore
      }
      this.emit();
    });
  }

  async wakeTab(id: string): Promise<boolean> {
    const record = this.tabs.get(id);
    if (!record) return false;
    if (record.suspended) {
      await this.ensureView(record);
      record.suspended = false;
      this.emit();
    }
    await this.activate(id);
    return true;
  }

  closedTabs(): Array<{ url: string; title: string }> {
    return [...this.closedStack].reverse().slice(0, 8);
  }

  reopenClosedAt(index: number): Promise<string> | null {
    const position = this.closedStack.length - 1 - index;
    if (position < 0 || position >= this.closedStack.length) return null;
    const [entry] = this.closedStack.splice(position, 1);
    return this.create(entry.url);
  }

  groupsList(): TabGroup[] {
    return [...this.groups.values()];
  }

  createGroup(name: string, color: TabGroup['color'] = 'blue'): TabGroup {
    const group: TabGroup = {
      id: `g-${randomUUID().slice(0, 8)}`,
      name: String(name || '新分组').trim().slice(0, 24) || '新分组',
      color,
      collapsed: false
    };
    this.groups.set(group.id, group);
    this.emit();
    return group;
  }

  assignGroup(tabId: string, groupId: string | null): void {
    const record = this.tabs.get(tabId);
    if (!record) return;
    if (groupId && !this.groups.has(groupId)) return;
    record.groupId = groupId || undefined;
    this.emit();
  }

  renameGroup(id: string, name: string): void {
    const group = this.groups.get(id);
    if (!group) return;
    group.name = String(name || '').trim().slice(0, 24) || group.name;
    this.emit();
  }

  setGroupColor(id: string, color: TabGroup['color']): void {
    const group = this.groups.get(id);
    if (!group) return;
    group.color = color;
    this.emit();
  }

  toggleGroupCollapsed(id: string): void {
    const group = this.groups.get(id);
    if (!group) return;
    group.collapsed = !group.collapsed;
    this.emit();
  }

  closeGroup(id: string): void {
    const ids = [...this.tabs.values()].filter((record) => record.groupId === id).map((r) => r.id);
    for (const tabId of ids) void this.close(tabId);
    this.groups.delete(id);
    this.emit();
  }

  restoreGroups(
    groups: TabGroup[],
    assignments: Array<{ tabId: string; groupId?: string; pinned?: boolean }>
  ): void {
    for (const group of groups) {
      if (!group || !group.id) continue;
      this.groups.set(group.id, {
        id: group.id,
        name: String(group.name || '分组').slice(0, 24),
        color: group.color || 'blue',
        collapsed: group.collapsed === true
      });
    }
    for (const item of assignments) {
      const record = this.tabs.get(item.tabId);
      if (!record) continue;
      if (item.groupId && this.groups.has(item.groupId)) record.groupId = item.groupId;
      if (item.pinned) record.pinned = true;
    }
    this.emit();
  }

  pin(id: string, pinned: boolean): void {
    const record = this.tabs.get(id);
    if (!record) return;
    record.pinned = pinned === true;
    // 固定区在前：重建 Map 顺序，保证 list() 与 Ctrl+Tab 顺序一致。
    const entries = [...this.tabs.entries()];
    entries.sort((a, b) => Number(b[1].pinned === true) - Number(a[1].pinned === true));
    this.tabs.clear();
    for (const [key, value] of entries) this.tabs.set(key, value);
    this.emit();
  }

  /** 复制当前标签页：同 URL、同分组/固定状态，激活新标签。 */
  async duplicate(id: string): Promise<string | null> {
    const record = this.tabs.get(id);
    if (!record) return null;
    const newId = await this.create(record.url);
    if (record.pinned) this.pin(newId, true);
    if (record.groupId) this.assignGroup(newId, record.groupId);
    return newId;
  }

  reloadTab(id: string): void {
    const record = this.tabs.get(id);
    if (!record) return;
    if (record.view) {
      record.view.webContents.reload();
      return;
    }
    void this.activate(id).then(() => {
      const next = this.tabs.get(id);
      next?.view?.webContents.reload();
    });
  }

  move(id: string, toIndex: number): void {
    if (!this.tabs.has(id)) return;
    const entries = [...this.tabs.entries()];
    const from = entries.findIndex(([key]) => key === id);
    if (from < 0) return;
    const [moved] = entries.splice(from, 1);
    const target = Math.max(0, Math.min(entries.length, Math.round(toIndex)));
    entries.splice(target, 0, moved);
    this.tabs.clear();
    for (const [key, record] of entries) this.tabs.set(key, record);
    this.emit();
  }

  /** 一次移动多个标签，保持它们在原数组中的相对顺序。 */
  moveMany(ids: string[], toIndex: number): void {
    const moving = new Set(ids.filter((id) => this.tabs.has(id)));
    if (!moving.size) return;
    const entries = [...this.tabs.entries()];
    const block = entries.filter(([key]) => moving.has(key));
    const rest = entries.filter(([key]) => !moving.has(key));
    const target = Math.max(0, Math.min(rest.length, Math.round(toIndex)));
    rest.splice(target, 0, ...block);
    this.tabs.clear();
    for (const [key, record] of rest) this.tabs.set(key, record);
    this.emit();
  }

  async reopenClosed(): Promise<string | null> {
    const last = this.closedStack.pop();
    if (!last) return null;
    return this.create(last.url);
  }

  /** 当前会话快照，用于退出时保存。 */
  sessionSnapshot(): {
    tabs: Array<{ url: string; title: string; groupId?: string; pinned?: boolean }>;
    activeUrl: string;
    groups: TabGroup[];
  } {
    const tabs = [...this.tabs.values()]
      .filter((record) => /^https?:/i.test(record.url))
      .map((record) => ({
        url: record.url,
        title: record.title || '',
        groupId: record.groupId,
        pinned: record.pinned === true
      }));
    const active = this.activeRecord();
    return {
      tabs,
      activeUrl: active?.url || tabs[tabs.length - 1]?.url || '',
      groups: [...this.groups.values()]
    };
  }

  /** 探测当前页面的主视频；结果变化时通知渲染层（侧栏据此显示视频面板）。 */
  private async probeVideo(record: TabRecord): Promise<void> {
    if (record.probingVideo) return;
    const wc = record.view?.webContents;
    if (!wc || wc.isDestroyed()) return;
    record.probingVideo = true;
    try {
      const video = await probePageVideo(wc);
      const has = Boolean(video);
      const stamp = video
        ? `${video.title.slice(0, 120)}|${video.duration}|${video.videoUrl || ''}`
        : '';
      const stampChanged = record.videoStamp !== stamp;
      const changed =
        record.hasVideo !== has ||
        (has && record.videoDuration !== (video?.duration || 0)) ||
        stampChanged;

      const identity = video ? video.videoUrl || record.url : '';
      const previousDuration = record.videoDuration || 0;
      const nextDuration = video?.duration || 0;
      // 0→真实时长、占位视频 2.6s→真实时长都不算换片；两个真实视频时长差 >2s 才清媒体。
      const durationJump =
        previousDuration > 5 &&
        nextDuration > 5 &&
        Math.abs(previousDuration - nextDuration) > 2;
      const identityChanged = Boolean(
        record.videoIdentity && identity && record.videoIdentity !== identity
      );

      record.hasVideo = has;
      record.videoStamp = stamp;
      record.videoIdentity = identity;
      if (video) {
        record.videoDuration = video.duration;
        record.videoTitle = video.title;
      }
      // 同一个标签换了视频：清掉旧视频的媒体直链，避免转写/下载到上一条。
      if (identityChanged || durationJump) clearMediaFor(wc.id);
      if (changed) this.emit();
    } finally {
      record.probingVideo = false;
    }
  }

  /** 把本地视频已入库的字幕推给播放页；没有转写时推空数组。 */
  private pushLocalLines(record: TabRecord): void {
    if (this.activeId !== record.id) return;
    const wc = record.view?.webContents;
    const file = record.localFile;
    if (!wc || wc.isDestroyed() || !file) return;
    try {
      const info = localVideoInfo(file);
      const tracks = listSavedTracks(info);
      const track =
        tracks.find((item) => item.source === 'asr') ||
        tracks.find((item) => item.source === 'import') ||
        tracks[0];
      const match = track ? /track\/(\d+)/.exec(track.url) : null;
      const lines = match ? savedTrackLines(Number(match[1])) : [];
      void wc
        .executeJavaScript(
          `window.__bsubLocalLines && window.__bsubLocalLines(${JSON.stringify(lines)})`
        )
        .catch(() => undefined);
    } catch {
      // 播放页还没就绪时忽略，下一轮再推
    }
  }

  private releaseView(record: TabRecord): void {
    if (record.urlWatch) {
      clearInterval(record.urlWatch);
      record.urlWatch = undefined;
    }
    if (record.localTimer) {
      clearInterval(record.localTimer);
      record.localTimer = undefined;
    }
    if (record.videoTimer) {
      clearInterval(record.videoTimer);
      record.videoTimer = undefined;
    }
    const view = record.view;
    record.view = null;
    if (!view) return;
    detachBrowserView(this.win, view);
    try {
      clearMediaFor(view.webContents.id);
    } catch {
      // ignore
    }
    closeBrowserView(view);
  }

  // 后台标签闲置后释放渲染进程；正在出声的标签不回收（后台听视频）。
  private suspendIdle(): void {
    const now = Date.now();
    for (const [id, record] of this.tabs) {
      if (id === this.activeId || record.suspended || !record.view) continue;
      if (now - record.lastActiveAt < this.suspendAfterMs) continue;

      const wc = record.view.webContents;
      try {
        if (!wc.isDestroyed() && wc.isCurrentlyAudible()) {
          record.lastActiveAt = now;
          continue;
        }
      } catch {
        // ignore
      }
      this.suspend(record);
    }
  }

  private suspend(record: TabRecord): void {
    const view = record.view;
    if (!view) return;
    try {
      if (!view.webContents.isDestroyed()) record.url = view.webContents.getURL() || record.url;
    } catch {
      // ignore
    }
    this.releaseView(record);
    record.suspended = true;
    record.loading = false;
    console.log('[tabs] suspended', record.id, record.url);
    this.emit();
  }

  navigate(input: string): void {
    const record = this.activeRecord();
    if (!record || !record.view) return;
    const url = normalizeUrl(input, searchPref());
    void record.view.webContents.loadURL(url).catch((err: Error) => {
      console.warn('[tab] navigate 失败', url, err.message);
    });
  }

  /** 只跳转到 http(s) 历史条目，跳过起始页/空白页，避免后退到白屏。 */
  private httpHistoryIndex(wc: WebContents, delta: -1 | 1): number | null {
    try {
      const history = wc.navigationHistory;
      const entries = history.getAllEntries();
      let index = history.getActiveIndex() + delta;
      while (index >= 0 && index < entries.length) {
        if (/^https?:/i.test(entries[index]?.url || '')) return index;
        index += delta;
      }
    } catch {
      // ignore
    }
    return null;
  }

  canGoBackHistory(): boolean {
    const wc = this.activeRecord()?.view?.webContents;
    return Boolean(wc && this.httpHistoryIndex(wc, -1) !== null);
  }

  canGoForwardHistory(): boolean {
    const wc = this.activeRecord()?.view?.webContents;
    return Boolean(wc && this.httpHistoryIndex(wc, 1) !== null);
  }

  back(): void {
    const wc = this.activeRecord()?.view?.webContents;
    const index = wc ? this.httpHistoryIndex(wc, -1) : null;
    if (wc && index !== null) wc.navigationHistory.goToIndex(index);
  }

  forward(): void {
    const wc = this.activeRecord()?.view?.webContents;
    const index = wc ? this.httpHistoryIndex(wc, 1) : null;
    if (wc && index !== null) wc.navigationHistory.goToIndex(index);
  }

  /** 书签式「后退/前进」历史菜单：只保留 http(s) 条目。 */
  navigationEntries(): {
    entries: Array<{ index: number; url: string; title: string }>;
    activeIndex: number;
  } {
    const wc = this.activeRecord()?.view?.webContents;
    if (!wc) return { entries: [], activeIndex: -1 };
    try {
      const history = wc.navigationHistory;
      const entries = history
        .getAllEntries()
        .map((entry, index) => ({
          index,
          url: entry.url || '',
          title: entry.title || entry.url || ''
        }))
        .filter((entry) => /^https?:/i.test(entry.url));
      return { entries, activeIndex: history.getActiveIndex() };
    } catch {
      return { entries: [], activeIndex: -1 };
    }
  }

  goToNavigationIndex(index: number): void {
    const wc = this.activeRecord()?.view?.webContents;
    if (!wc) return;
    try {
      wc.navigationHistory.goToIndex(Number(index));
    } catch {
      // 历史条目可能已被站点替换，忽略即可。
    }
  }

  reload(): void {
    this.activeRecord()?.view?.webContents.reload();
  }

  stop(): void {
    this.activeRecord()?.view?.webContents.stop();
  }

  private siteZoomFor(url: string): number {
    const key = mediaSiteKey(url);
    if (!key) return 1;
    const zoom = Number(loadSettings().general.siteZoom?.[key]);
    return Number.isFinite(zoom) && zoom >= 0.5 && zoom <= 3 ? zoom : 1;
  }

  private queueSiteZoomSave(url: string, zoom: number): void {
    const key = mediaSiteKey(url);
    if (!key) return;
    this.pendingSiteZoomSave = { site: key, zoom };
    if (this.siteZoomSaveTimer) clearTimeout(this.siteZoomSaveTimer);
    this.siteZoomSaveTimer = setTimeout(() => {
      const pending = this.pendingSiteZoomSave;
      this.pendingSiteZoomSave = null;
      if (!pending) return;
      const settings = loadSettings();
      settings.general.siteZoom = {
        ...(settings.general.siteZoom || {}),
        [pending.site]: pending.zoom
      };
      saveSettings(settings);
    }, 450);
  }

  zoomIn(): void {
    this.applyZoom(0.1, false);
  }

  zoomOut(): void {
    this.applyZoom(-0.1, false);
  }

  zoomReset(): void {
    this.applyZoom(0, true);
  }

  /** 缩放到指定比例（0.5–3），给缩放浮窗的预设用。 */
  setZoom(value: number): void {
    const record = this.activeRecord();
    const wc = record?.view?.webContents;
    if (!record || !wc) return;
    const zoom = Math.min(3, Math.max(0.5, Math.round(Number(value) * 100) / 100));
    wc.setZoomFactor(zoom);
    record.zoom = zoom;
    this.queueSiteZoomSave(record.url, zoom);
    this.emit();
    if (!this.win.isDestroyed()) {
      this.win.webContents.send('page:zoom-changed', { target: 'tab', zoom });
    }
  }

  private applyZoom(delta: number, reset: boolean): void {
    const record = this.activeRecord();
    const wc = record?.view?.webContents;
    if (!record || !wc) return;
    const next = reset ? 1 : wc.getZoomFactor() + delta;
    const zoom = Math.min(3, Math.max(0.5, Math.round(next * 100) / 100));
    wc.setZoomFactor(zoom);
    record.zoom = zoom;
    this.queueSiteZoomSave(record.url, zoom);
    this.emit();
    if (!this.win.isDestroyed()) {
      this.win.webContents.send('page:zoom-changed', { target: 'tab', zoom });
    }
  }

  getZoom(): number {
    return this.activeRecord()?.view?.webContents.getZoomFactor() ?? 1;
  }

  findInPage(query: string, options: { forward?: boolean; findNext?: boolean } = {}): void {
    const wc = this.activeRecord()?.view?.webContents;
    if (!wc) return;
    if (!query) {
      wc.stopFindInPage('clearSelection');
      return;
    }
    wc.findInPage(query, {
      forward: options.forward !== false,
      findNext: Boolean(options.findNext)
    });
  }

  /** 打印当前页：走系统打印对话框（Chrome 的 Ctrl+P）。 */
  printActive(): boolean {
    const wc = this.activeWebContents();
    if (!wc || wc.isDestroyed()) return false;
    wc.print({ printBackground: true });
    return true;
  }

  /** 另存为 PDF：默认文件名取页面标题，避免一串 URL。 */
  async savePdfActive(): Promise<{ canceled: boolean; path?: string }> {
    const wc = this.activeWebContents();
    if (!wc || wc.isDestroyed()) return { canceled: true };
    const safe =
      (wc.getTitle() || 'page')
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim()
        .slice(0, 80) || 'page';
    const result = await dialog.showSaveDialog(this.win, {
      title: '另存为 PDF',
      defaultPath: path.join(app.getPath('documents'), `${safe}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const data = await wc.printToPDF({ printBackground: true, pageSize: 'A4' });
    await fs.promises.writeFile(result.filePath, data);
    return { canceled: false, path: result.filePath };
  }

  stopFind(): void {
    this.activeRecord()?.view?.webContents.stopFindInPage('clearSelection');
  }

  /** 打开/折叠侧栏时退出视频全屏；否则原生页会盖住侧栏，或在窗口全屏里缩放成白屏。 */
  exitFullscreen(): void {
    const record = this.activeRecord();
    if (!record?.view) return;
    const win = BrowserWindow.fromWebContents(record.view.webContents);
    record.htmlFullscreen = false;
    void record.view.webContents
      .executeJavaScript(
        'document.fullscreenElement ? document.exitFullscreen().catch(() => null) : null'
      )
      .catch(() => undefined);
    if (win?.isFullScreen()) win.setFullScreen(false);
  }

  /** 强制重绘当前页面；全屏/侧栏切换后原生视图偶尔会留下白底。 */
  refreshActiveView(): void {
    const record = this.activeRecord();
    if (!record?.view) return;
    const apply = () => {
      try {
        if (!record.view || record.view.webContents.isDestroyed()) return;
        // 退出全屏后 view 可能还停在旧尺寸上：重新按最新 bounds 落一次，
        // 再 invalidate 让页面立刻重绘。
        record.view.setBounds(this.bounds);
        record.view.webContents.invalidate();
      } catch {
        // ignore
      }
    };
    apply();
    // 窗口从全屏退出的动画/尺寸同步比一帧慢；再补一次，避免留下白底。
    setTimeout(apply, 160).unref?.();
  }

  setLayout(rect: LayoutRect): void {
    const hadSize = this.bounds.width > 0 && this.bounds.height > 0;
    this.bounds = {
      x: Math.max(0, Math.round(rect.x)),
      y: Math.max(0, Math.round(rect.y)),
      width: Math.max(0, Math.round(rect.width)),
      height: Math.max(0, Math.round(rect.height))
    };
    if (!hadSize && this.bounds.width > 0) {
      console.log('[m0] layout set', JSON.stringify(this.bounds));
    }
    const view = this.activeRecord()?.view;
    if (view) {
      const changed =
        view.getBounds().width !== this.bounds.width ||
        view.getBounds().height !== this.bounds.height ||
        view.getBounds().x !== this.bounds.x ||
        view.getBounds().y !== this.bounds.y;
      view.setBounds(this.bounds);
      // 侧栏展开/收起会改变 WebContentsView 尺寸；Electron 偶尔会先显示一帧白底。
      // 主动 invalidate 让页面立刻重绘，避免用户看到“网页变白”。
      if (changed) view.webContents.invalidate();
    }
  }

  /** 退出前暂停所有标签里的音视频，避免下次恢复会话时接着响。 */
  pauseAllMedia(): void {
    for (const record of this.tabs.values()) {
      const wc = record.view?.webContents;
      if (!wc || wc.isDestroyed()) continue;
      void wc
        .executeJavaScript(
          `(() => {
            document.querySelectorAll('video, audio').forEach((element) => {
              try { element.pause(); } catch {}
            });
            return true;
          })()`
        )
        .catch(() => undefined);
    }
  }

  activeWebContents(): WebContents | null {
    return this.activeRecord()?.view?.webContents ?? null;
  }

  webContentsOf(id: string): WebContents | null {
    return this.tabs.get(id)?.view?.webContents ?? null;
  }

  // 拖拽侧栏时暂时隐藏页面，避免鼠标进入 WebContentsView 后
  // 渲染层收不到 mousemove / mouseup。
  private activeViewVisible = true;

  /** 设置保存后调用：让网页焦点下的快捷键立即用上新键位。 */
  refreshShortcuts(): void {
    this.shortcutMap = effectiveShortcuts(loadSettings().general.shortcuts);
  }

  /** 对当前标签应用播放倍速（页面里由注入脚本执行）。 */
  async setPlaybackRate(rate: number): Promise<number> {
    const record = this.activeRecord();
    const clamped = clampMediaRate(rate);
    if (!record) return clamped;
    record.rate = clamped;
    await this.pushMediaState(record);
    this.queueRateSave(record, clamped);
    this.emit();
    return clamped;
  }

  getPlaybackRate(): number {
    return this.activeRecord()?.rate ?? 1;
  }

  /** 工具栏倍速按钮：打开/收起网页里的速度面板。 */
  async toggleMediaPanel(): Promise<void> {
    const record = this.activeRecord();
    const wc = record?.view?.webContents;
    if (!record || !wc) return;
    // 先把当前状态同步进去，避免面板显示旧值。
    await this.pushMediaState(record);
    try {
      await wc.executeJavaScript(
        'window.__shiziMedia && window.__shiziMedia.togglePanel()'
      );
    } catch {
      // 页面还没加载好时忽略。
    }
  }

  /** 设置页保存后调用：重新解析每个标签的倍速并下发。 */
  refreshMediaState(): void {
    this.flushRateSave();
    const general = loadSettings().general;
    for (const record of this.tabs.values()) {
      record.rate = resolveMediaRate(general, record.url);
      void this.pushMediaState(record);
    }
    this.emit();
  }

  /** 页内面板 / 快捷键通过 CDP binding 回传的动作。 */
  private handleMediaAction(record: TabRecord, raw: string): void {
    let data: { action?: string; rate?: number; value?: boolean; commit?: boolean };
    try {
      data = JSON.parse(raw || '{}');
    } catch {
      return;
    }
    if (data.action === 'allow-autoplay') {
      if (!record.muteUntilInteraction) return;
      record.muteUntilInteraction = false;
      record.muted = false;
      try {
        record.view?.webContents.setAudioMuted(false);
      } catch {
        // ignore
      }
      this.emit();
      return;
    }
    if (data.action === 'rate') {
      const next = clampMediaRate(data.rate);
      record.rate = next;
      void this.pushMediaState(record);
      if (data.commit !== false) this.queueRateSave(record, next);
      this.emit();
      return;
    }
    if (data.action === 'pitch' || data.action === 'remember') {
      const settings = loadSettings();
      if (data.action === 'pitch') {
        settings.general.mediaPreservePitch = data.value !== false;
      } else {
        settings.general.mediaRememberSite = data.value !== false;
      }
      saveSettings(settings);
      this.pushMediaStateToAll();
    }
  }

  private mediaState(record: TabRecord): {
    rate: number;
    pitch: boolean;
    remember: boolean;
    singleKey: boolean;
    widget: boolean;
    site: string;
    shortcuts: Record<string, string>;
    hints: Record<string, string>;
  } {
    const general = loadSettings().general;
    const shortcuts = effectiveShortcuts(general.shortcuts);
    return {
      rate: record.rate,
      pitch: general.mediaPreservePitch !== false,
      remember: general.mediaRememberSite !== false,
      singleKey: general.mediaSingleKey === true,
      widget: general.mediaWidget !== false,
      site: mediaSiteKey(record.url),
      shortcuts: {
        'media-faster': shortcuts['media-faster'],
        'media-slower': shortcuts['media-slower'],
        'media-reset': shortcuts['media-reset'],
        'media-panel': shortcuts['media-panel']
      },
      hints: {
        faster: shortcutDisplay(shortcuts['media-faster']),
        slower: shortcutDisplay(shortcuts['media-slower']),
        reset: shortcutDisplay(shortcuts['media-reset']),
        panel: shortcutDisplay(shortcuts['media-panel'])
      }
    };
  }

  /** 把状态下发到该标签的所有 frame（含 iframe），Set/State 保持一致。 */
  private async pushMediaState(record: TabRecord): Promise<void> {
    const wc = record.view?.webContents;
    if (!wc || wc.isDestroyed()) return;
    const code =
      'window.__shiziMedia && window.__shiziMedia.setState(' +
      JSON.stringify(this.mediaState(record)) +
      ')';
    const frames: WebFrameMain[] = [];
    const seen = new Set<WebFrameMain>();
    const add = (frame: WebFrameMain | null | undefined) => {
      if (!frame || seen.has(frame)) return;
      seen.add(frame);
      frames.push(frame);
    };
    try {
      add(wc.mainFrame);
      for (const frame of wc.mainFrame.framesInSubtree) add(frame);
    } catch {
      // ignore
    }
    if (!frames.length) {
      try {
        await wc.executeJavaScript(code);
      } catch {
        // ignore
      }
      return;
    }
    await Promise.allSettled(
      frames.map((frame) => {
        try {
          return frame.executeJavaScript(code);
        } catch (error) {
          return Promise.reject(error);
        }
      })
    );
  }

  private pushMediaStateToAll(): void {
    for (const record of this.tabs.values()) void this.pushMediaState(record);
  }

  /** 导航时优先采用尚未落盘的倍速（用户改完立刻刷新也不回退）。 */
  private resolveRateFor(url: string): number {
    const pending = this.pendingRateSave;
    const general = loadSettings().general;
    const site = mediaSiteKey(url);
    if (pending) {
      if (pending.site && pending.site === site) return pending.rate;
      if (!pending.site && !site) return pending.rate;
      if (general.mediaRememberSite === false) return pending.rate;
    }
    return resolveMediaRate(general, url);
  }

  /** 倍速写入设置：按站点记忆或更新全局默认值。 */
  private queueRateSave(record: TabRecord, rate: number): void {
    this.pendingRateSave = { site: mediaSiteKey(record.url), rate };
    if (this.rateSaveTimer) return;
    this.rateSaveTimer = setTimeout(() => this.flushRateSave(), 350);
    this.rateSaveTimer.unref?.();
  }

  private flushRateSave(): void {
    if (this.rateSaveTimer) {
      clearTimeout(this.rateSaveTimer);
      this.rateSaveTimer = null;
    }
    const pending = this.pendingRateSave;
    this.pendingRateSave = null;
    if (!pending) return;
    const settings = loadSettings();
    if (pending.site && settings.general.mediaRememberSite !== false) {
      settings.general.mediaSiteRates = sanitizeMediaSiteRates({
        ...settings.general.mediaSiteRates,
        [pending.site]: pending.rate
      });
    } else {
      // 非 http(s) 页面（起始页/about:blank）没有站点可记，直接当默认倍速。
      settings.general.mediaRate = pending.rate;
    }
    saveSettings(settings);
  }

  // 网页视图是否可见由多个来源共同决定（页面/浮层、拖动、关闭确认框）。
  // 以前每个来源都直接 setVisible(true/false)，后到的调用会覆盖前一个：
  // 关掉关闭框时页面还没恢复、或者关闭框刚弹出就被其它来源重新显示出来。
  // 现在按来源登记，只有所有来源都允许时才显示。
  private hiddenReasons = new Set<string>();

  /** 按来源隐藏/恢复网页视图；reason 相同的重复调用是幂等的。 */
  setViewHidden(reason: string, hidden: boolean): void {
    if (hidden) this.hiddenReasons.add(reason);
    else this.hiddenReasons.delete(reason);
    this.applyViewVisibility();
  }

  setActiveViewVisible(visible: boolean): void {
    this.setViewHidden('ui', !visible);
  }

  private applyViewVisibility(): void {
    const visible = this.hiddenReasons.size === 0;
    this.activeViewVisible = visible;
    const record = this.activeRecord();
    try {
      record?.view?.setVisible(visible);
      if (visible && record?.view) {
        record.view.setBounds(this.bounds);
        record.view.webContents.invalidate();
      }
    } catch {
      // ignore
    }
  }

  getActiveViewState(): { visible: boolean; bounds: unknown } {
    return { visible: this.activeViewVisible, bounds: this.activeRecord()?.view?.getBounds() };
  }

  async captureActiveView(): Promise<string | null> {
    const record = this.activeRecord();
    if (!record?.view) return null;
    try {
      const image = await record.view.webContents.capturePage();
      return image.isEmpty() ? null : image.toDataURL();
    } catch {
      return null;
    }
  }

  /** 标签悬停预览：优先实时抓当前标签，后台标签用切走前缓存的缩略图。 */
  async previewOf(id: string): Promise<{ dataUrl: string; title: string; url: string } | null> {
    const record = this.tabs.get(id);
    if (!record) return null;
    if (id === this.activeId && record.view && !record.suspended) {
      await this.capturePreview(record);
    }
    const shot = this.previewShots.get(id);
    if (!shot) return null;
    return { dataUrl: shot.dataUrl, title: record.title || '新标签页', url: record.url };
  }

  private async capturePreview(record: TabRecord): Promise<void> {
    const wc = record.view?.webContents;
    if (!wc || wc.isDestroyed()) return;
    try {
      const image = await wc.capturePage();
      if (image.isEmpty()) return;
      const resized = image.resize({ width: 360 });
      const encoded = resized.toJPEG(78).toString('base64');
      this.previewShots.delete(record.id);
      this.previewShots.set(record.id, {
        dataUrl: `data:image/jpeg;base64,${encoded}`,
        at: Date.now()
      });
      // 只保留最近活跃的一批，避免长期占用内存。
      while (this.previewShots.size > 40) {
        const oldest = this.previewShots.keys().next().value;
        if (!oldest) break;
        this.previewShots.delete(oldest);
      }
    } catch {
      // 页面还没画出第一帧时忽略。
    }
  }

  list(): TabInfo[] {
    return [...this.tabs.values()]
      .sort((a, b) => Number(b.pinned === true) - Number(a.pinned === true))
      .map((record) => {
      const wc = record.view?.webContents;
      const canGoBack = wc ? this.httpHistoryIndex(wc, -1) !== null : false;
      const canGoForward = wc ? this.httpHistoryIndex(wc, 1) !== null : false;
      return {
        id: record.id,
        title: record.title || '新标签页',
        url: record.url,
        loading: record.loading,
        active: record.id === this.activeId,
        canGoBack,
        canGoForward,
        favicon: record.favicon,
        suspended: record.suspended,
        zoom: record.zoom || 1,
        playbackRate: record.rate,
        pinned: record.pinned === true,
        groupId: record.groupId,
        hasVideo: record.hasVideo === true,
        videoStamp: record.videoStamp,
        audible: (() => {
          try {
            return record.view && !record.suspended
              ? record.view.webContents.isCurrentlyAudible()
              : record.audible === true;
          } catch {
            return record.audible === true;
          }
        })(),
        muted: record.muted === true
      };
    });
  }

  dispose(): void {
    this.flushRateSave();
    if (this.suspendTimer) clearInterval(this.suspendTimer);
    this.suspendTimer = null;
    if (this.audioTimer) clearInterval(this.audioTimer);
    this.audioTimer = null;
    for (const record of this.tabs.values()) {
      this.releaseView(record);
    }
    this.tabs.clear();
    this.previewShots.clear();
    this.activeId = null;
  }

  private activeRecord(): TabRecord | null {
    if (!this.activeId) return null;
    return this.tabs.get(this.activeId) ?? null;
  }

  private emit(): void {
    this.onChanged(this.list());
  }
}
