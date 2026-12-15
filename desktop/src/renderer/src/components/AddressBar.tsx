import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Globe,
  Home,
  Lock,
  Library,
  Moon,
  MoreHorizontal,
  Sun,
  RotateCw,
  Settings,
  Star,
  StarPlus,
  X
} from 'lucide-react';
import type { Bookmark as BookmarkItem, BrowserToolbarSettings, HistoryEntry, TabInfo } from '../../../shared/types';
import { DEFAULT_BROWSER_TOOLBAR } from '../../../shared/browserToolbar';
import { SEARCH_ENGINES, searchEngineLabel, type SearchEngineId } from '../../../shared/searchEngines';
import { bilibiliUrlFromInput, isBilibiliVideoInput } from '../../../shared/bilibili';
import { canonicalUrl, compactUrl } from '../../../shared/url';
import { formatMediaRate } from '../../../shared/media';
import type { HubSection } from './BrowserHub';

/** 地址栏下拉的一行：搜索、直接打开、书签或历史。 */
type AddressRow = {
  key: string;
  kind: 'search' | 'open' | 'bookmark' | 'history';
  title: string;
  hint: string;
  target: string;
};

export function AddressBar({
  tab,
  toolbar = DEFAULT_BROWSER_TOOLBAR,
  focusSignal = 0,
  bookmarked,
  onToggleBookmark,
  onSelectionAction,
  onNavigate,
  onOpenHub,
  onOpenClearData,
  onOpenReader,
  onOpenFind,
  onOpenStart,
  onOpenHome,
  downloadsActive = 0,
  onOpenDownloads,
  siteDarkDisabled = [],
  onOpenLibrary,
  onOpenSettings,
  hasUpdate = false,
  appDark = false,
  onToggleDark,
  zoom = 1,
  zoomPulse = 0,
  onOpenZoom
}: {
  tab: TabInfo | null;
  toolbar?: BrowserToolbarSettings;
  focusSignal?: number;
  bookmarked: boolean;
  onToggleBookmark: () => void;
  onSelectionAction: (payload: { action: string; text: string }) => void;
  /** 地址栏导航；起始页/无标签时由上层决定新建标签 */
  onNavigate?: (input: string) => void;
  onOpenHub: (section: HubSection) => void;
  onOpenClearData?: () => void;
  onOpenReader: () => void;
  onOpenFind?: () => void;
  onOpenStart: () => void;
  /** 主页按钮；未提供时等同于起始页 */
  onOpenHome?: () => void;
  /** 进行中的下载数量（工具栏角标） */
  downloadsActive?: number;
  onOpenDownloads?: () => void;
  siteDarkDisabled?: string[];
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  hasUpdate?: boolean;
  /** 当前是否深色模式（程序 + 网页） */
  appDark?: boolean;
  onToggleDark?: () => void;
  /** 当前标签缩放比例 */
  zoom?: number;
  zoomPulse?: number;
  onOpenZoom?: (rect: { x: number; y: number; width: number; height: number }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [suggestions, setSuggestions] = useState<HistoryEntry[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [suggestIndex, setSuggestIndex] = useState(-1);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const siteHost = useMemo(() => {
    try {
      return new URL(tab?.url || '').hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return '';
    }
  }, [tab?.url]);
  const siteDarkOff = Boolean(siteHost) && siteDarkDisabled.includes(siteHost);
  const [startSaved, setStartSaved] = useState(false);
  const startTimer = useRef<number | null>(null);
  const [engine, setEngine] = useState<SearchEngineId>('bing');
  const [engineOpen, setEngineOpen] = useState(false);
  const engineRef = useRef<HTMLDivElement>(null);
  const [selectionMenu, setSelectionMenu] = useState<{
    text: string;
    left: number;
    top: number;
  } | null>(null);

  const showSelectionMenu = () => {
    const input = inputRef.current;
    if (!input) return;
    const start = input.selectionStart ?? 0;
    const end = input.selectionEnd ?? 0;
    const text = String(input.value || '').slice(start, end).trim();
    // 聚焦时浏览器会全选整个地址；这不是“划词”，不要把 7 个 AI 按钮弹出来。
    const wholeValue = start === 0 && end === input.value.length;
    if (text.length < 2 || wholeValue) {
      setSelectionMenu(null);
      return;
    }
    const rect = input.getBoundingClientRect();
    const width = 360;
    // 开始划词时收起地址建议，两个浮层不要叠在一起。
    setSuggestOpen(false);
    setSelectionMenu({
      text: text.slice(0, 4000),
      left: Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8)),
      top: Math.min(rect.bottom + 6, window.innerHeight - 52)
    });
  };

  useEffect(() => {
    if (!editing) setValue(tab?.url ?? '');
  }, [tab?.url, editing]);

  useEffect(() => {
    void window.bsub.getSettings().then((response) => {
      if (response.ok) setEngine(response.data.settings.general.searchEngine || 'bing');
    });
    // 在设置页/起始页切换引擎后，地址栏标签也要跟着变。
    return window.bsub.onSettingsChanged((snapshot) => {
      const next = snapshot.settings.general.searchEngine;
      if (next) setEngine(next);
    });
  }, []);

  useEffect(() => {
    if (!engineOpen) return;
    const close = (event: MouseEvent) => {
      if (engineRef.current && !engineRef.current.contains(event.target as Node)) setEngineOpen(false);
    };
    const timer = window.setTimeout(() => {
      const menu = engineRef.current;
      menu
        ?.querySelector<HTMLButtonElement>('.address-engine-menu button.is-active')
        ?.focus();
      if (!menu?.querySelector('.address-engine-menu button.is-active')) {
        menu?.querySelector<HTMLButtonElement>('.address-engine-menu button')?.focus();
      }
    }, 0);
    const onKey = (event: KeyboardEvent) => {
      const buttons = engineRef.current
        ? [...engineRef.current.querySelectorAll<HTMLButtonElement>('.address-engine-menu button')]
        : [];
      if (!buttons.length) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setEngineOpen(false);
        engineRef.current?.querySelector<HTMLButtonElement>('.address-engine-btn')?.focus();
        return;
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        event.key === 'ArrowDown'
          ? (index + 1) % buttons.length
          : index <= 0
            ? buttons.length - 1
            : index - 1;
      buttons[next].focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [engineOpen]);

  const pickEngine = async (next: SearchEngineId) => {
    setEngine(next);
    setEngineOpen(false);
    const snapshot = await window.bsub.getSettings();
    if (!snapshot.ok) return;
    const settings = snapshot.data.settings;
    settings.general.searchEngine = next;
    await window.bsub.saveSettings(settings);
  };

  const engineLabel = searchEngineLabel(engine);

  const loadBookmarks = () => {
    // 每次聚焦都刷新，书签刚增删后回来能看到最新列表。
    void window.bsub.listBookmarks().then((response) => {
      if (response.ok) setBookmarks(response.data);
    });
  };

  const suggestRows = useMemo<AddressRow[]>(() => {
    const text = value.trim();
    if (!text) return [];
    const rows: AddressRow[] = [];
    const seen = new Set<string>();
    const isVideo = isBilibiliVideoInput(text);
    const isScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text);
    const isHost =
      /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(text) ||
      /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|:|$)/i.test(text);
    const bili = bilibiliUrlFromInput(text);
    const direct = bili || text;
    if (isVideo || isScheme || isHost) {
      rows.push({
        key: 'open',
        kind: 'open',
        title: `打开 ${text}`,
        hint: isVideo ? 'B 站视频' : '网址',
        target: direct
      });
      seen.add(direct);
    } else {
      rows.push({
        key: 'search',
        kind: 'search',
        title: `用${engineLabel}搜索「${text}」`,
        hint: 'Enter',
        target: text
      });
    }

    const lower = text.toLowerCase();
    const matchedBookmarks = bookmarks
      .filter(
        (item) =>
          item.title.toLowerCase().includes(lower) || item.url.toLowerCase().includes(lower)
      )
      .slice(0, 4);
    for (const item of matchedBookmarks) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      rows.push({
        key: `b-${item.id}`,
        kind: 'bookmark',
        title: `★ ${item.title || item.url}`,
        hint: item.url,
        target: item.url
      });
      if (rows.length >= 8) break;
    }

    for (const item of suggestions) {
      if (rows.length >= 8) break;
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      rows.push({
        key: `h-${item.id}`,
        kind: 'history',
        title: item.title || item.url,
        hint: item.url,
        target: item.url
      });
    }
    return rows.slice(0, 8);
  }, [bookmarks, engineLabel, suggestions, value]);

  useEffect(() => {
    // 异步建议变短时，别让高亮停在不存在的行上。
    setSuggestIndex((index) => (index >= suggestRows.length ? -1 : index));
  }, [suggestRows.length]);

  useEffect(() => {
    if (suggestIndex < 0) return;
    const row = document.getElementById(`address-suggest-${suggestIndex}`);
    if (row && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    }
  }, [suggestIndex]);

  const go = (input: string) => {
    if (onNavigate) onNavigate(input);
    else void window.bsub.navigate(input);
  };

  useEffect(() => {
    if (!suggestOpen) return;
    const text = value.trim();
    if (!text) {
      setSuggestions([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      void window.bsub.listBrowseHistory(text, 6).then((response) => {
        if (!alive) return;
        setSuggestions(response.ok ? response.data.slice(0, 6) : []);
      });
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [value, suggestOpen]);

  useEffect(() => {
    if (!focusSignal) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  const pickRow = (row: AddressRow) => {
    setSuggestOpen(false);
    setSuggestions([]);
    setSuggestIndex(-1);
    setEditing(false);
    inputRef.current?.blur();
    go(row.target);
  };

  const submit = () => {
    const text = value.trim();
    if (!text) return;
    setEditing(false);
    inputRef.current?.blur();
    go(text);
  };

  const saveToStart = async () => {
    if (!tab?.url || !/^https?:/i.test(tab.url)) return;
    const response = await window.bsub.startAddShortcut({
      url: canonicalUrl(tab.url),
      title: tab.title
    });
    if (!response.ok) return;
    setStartSaved(true);
    if (startTimer.current) window.clearTimeout(startTimer.current);
    startTimer.current = window.setTimeout(() => setStartSaved(false), 1600);
  };

  const addToSidebar = async () => {
    if (!tab?.url || !/^https?:/i.test(tab.url)) return;
    await window.bsub.addSidebarPage({ url: canonicalUrl(tab.url), title: tab.title });
  };

  useEffect(
    () => () => {
      if (startTimer.current) window.clearTimeout(startTimer.current);
    },
    []
  );

  const runMenuChoice = (choice: string | null) => {
    if (!choice) return;
    if (choice === 'history') onOpenHub('history');
    else if (choice === 'bookmarks') onOpenHub('bookmarks');
    else if (choice === 'downloads') onOpenHub('downloads');
    else if (choice === 'tabs') onOpenHub('tabs');
    else if (choice === 'clear-data') onOpenClearData?.();
    else if (choice === 'reader') onOpenReader();
    else if (choice === 'copy') void window.bsub.writeClipboard(canonicalUrl(tab?.url ?? ''));
    else if (choice === 'sidebar-add') void addToSidebar();
    else if (choice === 'start-add') void saveToStart();
    else if (choice === 'reading-add' && tab?.url) {
      void window.bsub.addToReadingList?.({
        url: tab.url,
        title: tab.title || tab.url,
        favicon: tab.favicon
      });
    } else if (choice === 'reading-remove' && tab?.url) {
      void window.bsub.listReadingList?.().then((response) => {
        const hit = response?.ok ? response.data.find((item) => item.url === tab.url) : null;
        if (hit) void window.bsub.removeReadingItem?.(hit.id);
      });
    }
    else if (choice === 'external' && tab?.url) void window.bsub.openExternal(tab.url);
    else if (choice === 'window' && tab?.url) void window.bsub.openInWindow?.(tab.url);
    else if (choice === 'find') onOpenFind?.();
    else if (choice === 'site-dark' && tab?.url) void window.bsub.setSiteDark(tab.url, !siteDarkOff);
  };

  /** 后退/前进右键菜单：显示该方向可回到的历史条目。 */
  const openHistoryMenu = async (direction: 'back' | 'forward') => {
    const response = await window.bsub.navigationHistory?.();
    if (!response?.ok) return;
    const { entries, activeIndex } = response.data;
    const candidates =
      direction === 'back'
        ? entries.filter((entry) => entry.index < activeIndex).reverse()
        : entries.filter((entry) => entry.index > activeIndex);
    if (!candidates.length) return;
    const choice = await window.bsub.popupMenu?.(
      candidates.slice(0, 20).map((entry) => ({
        id: String(entry.index),
        label: entry.title || entry.url
      }))
    );
    if (choice != null) void window.bsub.goToNavigationHistory?.(Number(choice));
  };

  /** 站点信息：Chrome / Edge 的锁图标——连接状态 + 只清这个站点。 */
  const openSiteMenu = async () => {
    const raw = String(tab?.url || '');
    if (!/^https?:\/\//i.test(raw)) return;
    let host = raw;
    let secure = false;
    try {
      const parsed = new URL(raw);
      host = parsed.hostname;
      secure = parsed.protocol === 'https:';
    } catch {
      return;
    }
    if (typeof window.bsub.popupMenu !== 'function') return;
    const choice = await window.bsub.popupMenu([
      { id: 'site-host', label: host, enabled: false },
      {
        id: 'site-security',
        label: secure ? 'HTTPS · 连接已加密' : 'HTTP · 连接未加密',
        enabled: false
      },
      { type: 'separator' },
      { id: 'site-clear', label: '清除此站点数据（Cookie / 存储）' },
      { id: 'site-permissions', label: '站点权限设置' }
    ]);
    if (choice === 'site-clear') {
      const confirmed = window.confirm(`清除 ${host} 的 Cookie 与站点数据？会退出该站点登录。`);
      if (!confirmed) return;
      const response = await window.bsub.clearSiteData?.(raw);
      if (response && !response.ok) window.alert(response.error);
      else void window.bsub.reload();
    } else if (choice === 'site-permissions') {
      onOpenSettings();
    }
  };

  const openMenu = async () => {
    // 网页视图是原生层，HTML 菜单会被盖住，所以只用系统菜单。
    const readingResponse = await window.bsub.listReadingList?.();
    const savedReading =
      readingResponse?.ok && tab?.url
        ? readingResponse.data.find((item) => item.url === tab.url)
        : undefined;
    const choice = await window.bsub.popupMenu([
      { id: 'history', label: '历史记录' },
      { id: 'bookmarks', label: '书签' },
      { id: 'downloads', label: '下载' },
      { id: 'tabs', label: '标签页' },
      { id: 'clear-data', label: '清除浏览数据…' },
      { type: 'separator' },
      { id: 'copy', label: '复制当前网址', enabled: Boolean(tab?.url) },
      { id: 'external', label: '在外部浏览器打开', enabled: Boolean(tab?.url) },
      {
        id: 'window',
        label: '在独立窗口打开',
        enabled: Boolean(tab?.url && /^https?:/i.test(tab.url))
      },
      { type: 'separator' },
      {
        id: savedReading ? 'reading-remove' : 'reading-add',
        label: savedReading ? '已在阅读清单（点击移除）' : '添加到阅读清单',
        enabled: Boolean(tab?.url)
      },
      { id: 'start-add', label: '添加到起始页', enabled: Boolean(tab?.url) },
      { id: 'sidebar-add', label: '添加到侧栏网页', enabled: Boolean(tab?.url) },
      { type: 'separator' },
      { id: 'find', label: '在页面中查找（Ctrl+F）', enabled: Boolean(tab?.url) },
      { id: 'reader', label: '阅读模式（Alt+R）', enabled: Boolean(tab?.url) },
      {
        id: 'site-dark',
        label: siteDarkOff ? '恢复此站深色' : '此站不启用深色',
        enabled: Boolean(tab?.url)
      }
    ]);
    runMenuChoice(choice);
  };

  const displayValue = editing
    ? value
    : String(tab?.url || '').startsWith('file:')
      ? `本地视频 · ${tab?.title || '文件'}`
      : compactUrl(tab?.url ?? '');

  return (
    <div className="address-bar">
      {(toolbar.back || toolbar.forward || toolbar.reload) && (
        <div className="nav-group">
          {toolbar.back && (
            <button
              className="nav-btn"
              disabled={!tab?.canGoBack}
              title="后退（右键查看历史）"
              onClick={() => void window.bsub.back()}
              onContextMenu={(event) => {
                event.preventDefault();
                void openHistoryMenu('back');
              }}
            >
              <ArrowLeft size={16} />
            </button>
          )}
          {toolbar.forward && (
            <button
              className="nav-btn"
              disabled={!tab?.canGoForward}
              title="前进（右键查看历史）"
              onClick={() => void window.bsub.forward()}
              onContextMenu={(event) => {
                event.preventDefault();
                void openHistoryMenu('forward');
              }}
            >
              <ArrowRight size={16} />
            </button>
          )}
          {toolbar.reload && (
            <button
              className="nav-btn"
              title={tab?.loading ? '停止' : '刷新'}
              onClick={() => (tab?.loading ? void window.bsub.stop() : void window.bsub.reload())}
            >
              {tab?.loading ? <X size={15} /> : <RotateCw size={15} />}
            </button>
          )}
        </div>
      )}

      <div className="address-main">
      {toolbar.engine && (
      <div className="address-engine" ref={engineRef}>
        <button
          className={`address-engine-btn${engineOpen ? ' is-active' : ''}`}
          title="切换搜索引擎"
          aria-haspopup="menu"
          aria-expanded={engineOpen}
          onClick={() => {
            setSuggestOpen(false);
            setEngineOpen((value) => !value);
          }}
        >
          {engineLabel}
        </button>
        {engineOpen && (
          <div className="address-engine-menu" role="menu">
            {SEARCH_ENGINES.map((item) => (
              <button
                key={item.id}
                className={item.id === engine ? 'is-active' : ''}
                onClick={() => void pickEngine(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>
      )}

      <div className="address-field">
        <button
          type="button"
          className="address-site-btn"
          title={
            tab?.url && /^https:/i.test(tab.url)
              ? '站点信息 · 连接已加密'
              : '站点信息 · 连接未加密'
          }
          disabled={!tab || !/^https?:/i.test(tab.url)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void openSiteMenu()}
        >
          {tab?.url && /^https:/i.test(tab.url) ? <Lock size={12} /> : <Globe size={13} />}
        </button>
        <input
          ref={inputRef}
          value={displayValue}
          title={tab?.url ?? ''}
          placeholder={`在${engineLabel}搜索，或输入网址`}
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={suggestOpen && suggestRows.length > 0}
          aria-controls={suggestOpen && suggestRows.length > 0 ? 'address-suggest-list' : undefined}
          aria-activedescendant={
            suggestIndex >= 0 ? `address-suggest-${suggestIndex}` : undefined
          }
          onChange={(event) => {
            setEditing(true);
            setValue(event.target.value);
            setSuggestOpen(true);
            setSuggestIndex(-1);
          }}
          onFocus={(event) => {
            setEditing(true);
            setValue(canonicalUrl(tab?.url ?? ''));
            // 聚焦时不立刻弹建议：避免一点地址栏网页就整块让位；输入或按 ↓ 再弹。
            setSuggestOpen(false);
            setSuggestIndex(-1);
            loadBookmarks();
            event.currentTarget.select();
          }}
          onBlur={() => {
            setEditing(false);
            setValue(tab?.url ?? '');
            setSuggestIndex(-1);
            window.setTimeout(() => setSuggestOpen(false), 120);
            window.setTimeout(() => setSelectionMenu(null), 160);
          }}
          onMouseUp={showSelectionMenu}
          onKeyUp={showSelectionMenu}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown' && suggestRows.length) {
              event.preventDefault();
              setSuggestOpen(true);
              setSuggestIndex((index) => (index + 1 >= suggestRows.length ? 0 : index + 1));
              return;
            }
            if (event.key === 'ArrowUp' && suggestRows.length) {
              event.preventDefault();
              setSuggestOpen(true);
              setSuggestIndex((index) => (index <= 0 ? suggestRows.length - 1 : index - 1));
              return;
            }
            if (event.key === 'Enter') {
              const row = suggestIndex >= 0 ? suggestRows[suggestIndex] : null;
              if (row) pickRow(row);
              else submit();
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              if (suggestOpen) {
                setSuggestOpen(false);
                setSuggestIndex(-1);
                return;
              }
              setEditing(false);
              setSelectionMenu(null);
              inputRef.current?.blur();
            }
          }}
        />
        {editing && value && (
          <button
            className="address-clear"
            title="清空地址栏"
            aria-label="清空地址栏"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              // 先聚焦再清空：focus 会把地址重新填回输入框，顺序反了会把清空覆盖掉。
              inputRef.current?.focus();
              setEditing(true);
              setValue('');
              setSuggestOpen(false);
              setSuggestIndex(-1);
            }}
          >
            <X size={12} />
          </button>
        )}
      </div>

      {selectionMenu &&
        createPortal(
          <div
            className="address-selection-toolbar"
            style={{ left: selectionMenu.left, top: selectionMenu.top }}
            onMouseDown={(event) => event.preventDefault()}
          >
            {[
              { id: 'copy', label: '复制' },
              { id: 'ask', label: '提问' },
              { id: 'explain', label: '解释' },
              { id: 'translate', label: '翻译' },
              { id: 'summarize', label: '总结' },
              { id: 'search', label: '搜索' },
              { id: 'speak', label: '朗读' }
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  const text = selectionMenu.text;
                  setSelectionMenu(null);
                  inputRef.current?.blur();
                  onSelectionAction({ action: item.id, text });
                }}
              >
                {item.label}
              </button>
            ))}
          </div>,
          document.body
        )}

      {suggestOpen && suggestRows.length > 0 && (
        <div
          className="address-suggest"
          id="address-suggest-list"
          role="listbox"
          aria-label="地址栏建议"
        >
          {suggestRows.map((row, index) => (
            <button
              key={row.key}
              id={`address-suggest-${index}`}
              className={`address-suggest-item address-suggest-${row.kind}${index === suggestIndex ? ' is-active' : ''}`}
              role="option"
              aria-selected={index === suggestIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setSuggestIndex(index)}
              onClick={() => pickRow(row)}
            >
              <span className="address-suggest-title">{row.title}</span>
              <span className="address-suggest-url">{row.hint}</span>
            </button>
          ))}
        </div>
      )}
      </div>

      {toolbar.speed && (
        <button
          className="nav-btn speed-btn"
          title={`播放速度 ${formatMediaRate(tab?.playbackRate ?? 1)}（Alt+Shift+S）`}
          disabled={!tab}
          onClick={() => void window.bsub.toggleMediaPanel()}
        >
          {formatMediaRate(tab?.playbackRate ?? 1)}
        </button>
      )}

      {toolbar.bookmark && (
        <button
          className={`nav-btn${bookmarked ? ' is-active' : ''}`}
          title={bookmarked ? '编辑书签（Ctrl+D）' : '收藏此页（Ctrl+D）'}
          disabled={!tab}
          onClick={onToggleBookmark}
        >
          <Star size={15} fill={bookmarked ? 'currentColor' : 'none'} />
        </button>
      )}

      {toolbar.startFavorite && (
        <button
          className={`nav-btn${startSaved ? ' is-active' : ''}`}
          title={startSaved ? '已添加到起始页' : '添加到起始页'}
          disabled={!tab || !/^https?:/i.test(tab.url)}
          onClick={() => void saveToStart()}
        >
          <StarPlus size={15} />
        </button>
      )}

      {toolbar.downloads && (
        <button
          className="nav-btn download-btn"
          title={downloadsActive > 0 ? `下载中 ${downloadsActive} 个` : '下载'}
          onClick={onOpenDownloads}
        >
          <Download size={15} />
          {downloadsActive > 0 && (
            <span className="nav-badge">{downloadsActive > 9 ? '9+' : downloadsActive}</span>
          )}
        </button>
      )}

      {toolbar.library && (
        <button className="nav-btn" title="工作台：资料库 / 成片" onClick={onOpenLibrary}>
          <Library size={15} />
        </button>
      )}

      {toolbar.home && (
        <button className="nav-btn" title="主页" onClick={onOpenHome || onOpenStart}>
          <Home size={15} />
        </button>
      )}

      {toolbar.zoom && (
        <button
          key={zoomPulse}
          type="button"
          className="nav-btn zoom-btn"
          title="缩放"
          aria-label={`缩放 ${Math.round((Number(zoom) || 1) * 100)}%`}
          disabled={!tab}
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            onOpenZoom?.({
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height
            });
          }}
        >
          {Math.round((Number(zoom) || 1) * 100)}%
        </button>
      )}

      {toolbar.dark && (
        <button
          className={`nav-btn${appDark ? ' is-active' : ''}`}
          title={appDark ? '切换浅色模式' : '切换深色模式（程序 + 网页）'}
          aria-pressed={appDark}
          onClick={() => onToggleDark?.()}
        >
          {appDark ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      )}

      {toolbar.settings && (
        <button className="nav-btn settings-entry" title="设置" onClick={onOpenSettings}>
          <Settings size={15} />
          {hasUpdate && <span className="settings-update-dot" />}
        </button>
      )}

      {toolbar.menu && (
      <div className="address-menu-wrap">
        <button className="nav-btn" title="菜单" onClick={() => void openMenu()}>
          <MoreHorizontal size={17} />
        </button>
      </div>
      )}

    </div>
  );
}
