import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ChevronLeft,
  CornerDownLeft,
  Globe2,
  History,
  House,
  Image as ImageIcon,
  ListChecks,
  MessageSquare,
  Minus,
  MoreHorizontal,
  PanelRight,
  PanelRightClose,
  Pin,
  PinOff,
  Plus,
  RotateCw,
  Send,
  Settings2,
  Square,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import type { AiPlatform, Bookmark, ChatConversation, ChatMessage, CompanionTabInfo, PageInfo, StartShortcut, StoredChatMessage, WebReference } from '../../shared/types';
import {
  SEARCH_ENGINES,
  buildSearchUrl,
  isSearchEngineId,
  type SearchEngineId
} from '../../shared/searchEngines';
import { formatMediaRate } from '../../shared/media';
import { faviconOf, hostOf, originOf } from './components/start/model';
import { Markdown } from './components/Markdown';
import { ChatHistoryPanel } from './components/ChatHistoryPanel';
import { ChatModelPicker, type ModelRef } from './components/ChatModelPicker';
import { ChatMessageList } from './components/ChatMessageList';
import { CompanionAgenda } from './components/CompanionAgenda';
import { applyAppearance } from './lib/appearance';

const PORTABLE_KEY = '__pet__';
const SHOT_PROMPT = '这张截图里是什么？用 3 条说清楚重点；如果有文字、数字或报错，原样摘出来。';
const OCR_PROMPT = '只输出这张图里识别到的文字本身，不要任何说明或前后缀；保留原有换行。';

function desktopInfo(): PageInfo {
  return {
    kind: 'page', bvid: null, aid: null, cid: null, epId: null, seasonId: null,
    page: 1, partTitle: '', parts: [], title: '随身助手', owner: '', desc: '',
    duration: 0, url: '', signature: 'companion'
  } as PageInfo;
}

interface Line { role: 'user' | 'assistant'; text: string; sources?: WebReference[]; images?: string[] }

function CompanionLinkIcon({ url, label }: { url: string; label: string }) {
  const [failed, setFailed] = useState(false);
  const origin = originOf(url);
  return (
    <span className="companion-link-icon" aria-hidden>
      {origin && !failed ? (
        <img
          src={faviconOf(url)}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{label.slice(0, 1).toUpperCase()}</span>
      )}
    </span>
  );
}

export function CompanionWindow() {
  const [tab, setTab] = useState<'chat' | 'web' | 'tasks'>('chat');
  const [agendaRequest, setAgendaRequest] = useState<{ mode: 'task' | 'focus'; at: number }>({
    mode: 'task',
    at: 0
  });
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState('');
  const [stream, setStream] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pages, setPages] = useState<Array<{ id: string; title: string; url: string }>>([]);
  const [convs, setConvs] = useState<ChatConversation[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tabs, setTabs] = useState<CompanionTabInfo[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [addressDraft, setAddressDraft] = useState('');
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findState, setFindState] = useState<{ matches: number; active: number }>({
    matches: 0,
    active: 0
  });
  const [draggingTabId, setDraggingTabId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [pinned, setPinned] = useState(false);
  const [engine, setEngine] = useState<SearchEngineId>(() => {
    const saved = localStorage.getItem('companion-engine');
    if (saved === 'bili') return 'bilibili';
    return isSearchEngineId(saved) ? saved : 'bing';
  });
  const [customEngine, setCustomEngine] = useState(
    () => localStorage.getItem('companion-custom-engine') || ''
  );
  const [shortcuts, setShortcuts] = useState<StartShortcut[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [webSettingsOpen, setWebSettingsOpen] = useState(false);
  const [fontScale, setFontScale] = useState(1);
  const [dockState, setDockState] = useState<{
    docked: boolean;
    hidden: boolean;
    edge: 'left' | 'right' | 'top' | 'bottom';
  }>({ docked: false, hidden: false, edge: 'right' });
  const [dockEnabled, setDockEnabled] = useState(true);
  const [addPageOpen, setAddPageOpen] = useState(false);
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageUrl, setNewPageUrl] = useState('');
  const [addPageError, setAddPageError] = useState('');
  const [addingPage, setAddingPage] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [webOn, setWebOn] = useState(false);
  const [platforms, setPlatforms] = useState<AiPlatform[]>([]);
  const [defaultModel, setDefaultModel] = useState<ModelRef | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [override, setOverride] = useState<{ platformId: string; model: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const findRef = useRef<HTMLInputElement | null>(null);
  const headRef = useRef<HTMLDivElement | null>(null);
  const findQueryRef = useRef('');
  const openConversationRef = useRef<((id: number) => void) | null>(null);
  const conversationRef = useRef<number | null>(null);
  const requestRef = useRef('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const latest = await window.bsub.chatHistoryLatest?.(PORTABLE_KEY);
      if (!alive) return;
      if (latest?.ok && latest.data) {
        conversationRef.current = latest.data.id;
        const rows = await window.bsub.chatHistoryMessages?.(latest.data.id);
        if (alive && rows?.ok) {
          setLines(rows.data.filter((r: StoredChatMessage) => r.role === 'user' || r.role === 'assistant').map((r) => ({ role: r.role as 'user' | 'assistant', text: String(r.content || ''), sources: r.sources })));
        }
      } else {
        const created = await window.bsub.chatHistoryCreate?.({ title: '随身对话', videoKey: PORTABLE_KEY });
        if (alive && created?.ok) conversationRef.current = created.data.id;
      }
    })();
    void window.bsub.chatHistoryList?.(60).then((result) => {
      if (alive && result?.ok) {
        setConvs(result.data.filter((item) => item.videoKey === PORTABLE_KEY));
      }
    });
    void window.bsub.getSettings?.().then((result) => {
      if (alive && result?.ok) {
        applyAppearance(result.data.settings.general);
        setDockEnabled(result.data.settings.general.companionEdgeDock !== false);
        setFontScale(result.data.settings.general.sidebarFontScale || 1);
        setPages(result.data.settings.general.sidebarPages || []);
        setShortcuts(result.data.settings.general.startShortcuts || []);
        setCustomEngine((current) => {
          if (current) return current;
          return result.data.settings.general.searchEngineCustom || '';
        });
        if (!localStorage.getItem('companion-engine') && isSearchEngineId(result.data.settings.general.searchEngine)) {
          setEngine(result.data.settings.general.searchEngine);
        }
        setPlatforms(
          result.data.settings.ai.platforms.filter(
            (platform) =>
              platform.enabled !== false &&
              (platform.kind === 'ollama' ||
                Boolean(platform.apiKey?.trim()) ||
                /localhost|127\.0\.0\.1/.test(platform.baseUrl || ''))
          )
        );
        setDefaultModel(result.data.settings.ai.defaultModel || null);
      }
    });
    void window.bsub.listBookmarks?.().then((result) => {
      if (alive && result?.ok) setBookmarks(result.data.slice(0, 8));
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const offDelta = window.bsub.onChatDelta((event) => { if (event.requestId === requestRef.current) setStream((v) => v + event.delta); });
    const offDone = window.bsub.onChatDone((event) => {
      if (event.requestId !== requestRef.current) return;
      requestRef.current = '';
      setBusy(false);
      setStream('');
      setLines((items) => [...items, { role: 'assistant', text: event.text, sources: event.references }]);
      if (conversationRef.current) void window.bsub.chatHistoryAppend?.(conversationRef.current, { role: 'assistant', content: event.text });
    });
    const offError = window.bsub.onChatError((event) => {
      if (event.requestId !== requestRef.current) return;
      requestRef.current = '';
      setBusy(false);
      setStream('');
      setError(event.error);
    });
    return () => { offDelta(); offDone(); offError(); };
  }, []);

  useEffect(() => {
    void window.bsub.companionGetAlwaysOnTop?.().then((result) => {
      if (result?.ok) setPinned(result.data);
    });
  }, []);

  useEffect(
    () =>
      window.bsub.onCompanionTabs?.((state) => {
        setTabs(state.tabs);
        setActiveTabId(state.activeId);
      }),
    []
  );

  useEffect(() => {
    void window.bsub.companionTabsState?.().then((result) => {
      if (result?.ok) {
        setTabs(result.data.tabs);
        setActiveTabId(result.data.activeId);
      }
    });
  }, []);

  useEffect(() => {
    window.bsub.companionTabVisible?.(tab === 'web' && !webSettingsOpen);
  }, [tab, webSettingsOpen]);

  const activeTab = tabs.find((item) => item.id === activeTabId) || null;
  const zoom = activeTab?.zoom ?? 1;
  const rate = activeTab?.rate ?? 1;

  useEffect(() => {
    const node = headRef.current;
    if (!node) return;
    const send = () => {
      const bottom = node.getBoundingClientRect().bottom;
      window.bsub.companionWebTop?.(Math.round(bottom));
    };
    send();
    const observer = new ResizeObserver(send);
    observer.observe(node);
    window.addEventListener('resize', send);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', send);
    };
  }, [tab, findOpen, webSettingsOpen, activeTab?.error, activeTab?.loading]);

  useEffect(() => {
    setAddressDraft(activeTab?.url || '');
  }, [activeTabId, activeTab?.url]);

  useEffect(() => {
    document
      .querySelector('.companion-tab.is-active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTabId, tabs.length]);

  useEffect(() => window.bsub.onCompanionDockState?.((state) => setDockState(state)), []);

  useEffect(() => {
    window.bsub.companionReady?.();
  }, []);

  useEffect(() => {
    void window.bsub.companionDockState?.().then((result) => {
      if (result?.ok) setDockState(result.data);
    });
  }, []);

  useEffect(() => {
    const ping = () => window.bsub.companionActivity?.();
    window.addEventListener('keydown', ping, true);
    window.addEventListener('mousedown', ping, true);
    return () => {
      window.removeEventListener('keydown', ping, true);
      window.removeEventListener('mousedown', ping, true);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (dockState.docked) {
        void window.bsub.companionToggleDock?.();
        return;
      }
      void window.bsub.companionClose?.();
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
  }, [dockState.docked]);

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [lines, stream]);

  const refreshConvs = async () => {
    const result = await window.bsub.chatHistoryList?.(60);
    if (result?.ok) setConvs(result.data.filter((item) => item.videoKey === PORTABLE_KEY));
  };

  const saveTitle = async () => {
    if (editingId === null) return;
    await window.bsub.chatHistoryRename?.(editingId, editingTitle);
    setEditingId(null);
    await refreshConvs();
  };

  const removeConversation = async (id: number) => {
    await window.bsub.chatHistoryDelete?.(id);
    if (conversationRef.current === id) {
      conversationRef.current = null;
      setLines([]);
    }
    await refreshConvs();
  };

  const exportConversation = async (id: number) => {
    await window.bsub.chatHistoryExport?.(id);
  };

  const openConversation = async (id: number) => {
    if (requestRef.current) void window.bsub.cancelChat(requestRef.current);
    requestRef.current = '';
    setBusy(false);
    setStream('');
    setError('');
    setHistoryOpen(false);
    setTab('chat');
    conversationRef.current = id;
    const rows = await window.bsub.chatHistoryMessages?.(id);
    if (rows?.ok) {
      setLines(
        rows.data
          .filter((row: StoredChatMessage) => row.role === 'user' || row.role === 'assistant')
          .map((row) => ({
            role: row.role as 'user' | 'assistant',
            text: String(row.content || ''),
            sources: row.sources,
            images: row.images
          }))
      );
    }
  };

  useEffect(() => {
    openConversationRef.current = openConversation;
  });

  useEffect(
    () =>
      window.bsub.onCompanionOpenConversation?.((id) => {
        void window.bsub.companionClosePage?.();
        setTab('chat');
        void openConversationRef.current?.(id);
      }),
    []
  );

  useEffect(() => window.bsub.onCompanionShowWeb?.(() => setTab('web')), []);

  useEffect(
    () =>
      window.bsub.onCompanionShowAgenda?.(() => {
        setTab('tasks');
        setAgendaRequest({ mode: 'task', at: Date.now() });
      }),
    []
  );

  useEffect(
    () =>
      window.bsub.onCompanionShowFocus?.(() => {
        setTab('tasks');
        setAgendaRequest({ mode: 'focus', at: Date.now() });
      }),
    []
  );

  useEffect(
    () =>
      window.bsub.onCompanionFocusAddress?.(() => {
        setTab('web');
        setFindOpen(false);
        void window.bsub.companionFindStop?.();
        addressRef.current?.focus();
        addressRef.current?.select();
      }),
    []
  );

  useEffect(
    () =>
      window.bsub.onCompanionFindOpen?.(() => {
        setTab('web');
        setFindOpen(true);
        window.setTimeout(() => {
          findRef.current?.focus();
          findRef.current?.select();
        }, 30);
      }),
    []
  );

  useEffect(() => window.bsub.onCompanionFindResult?.((result) => setFindState(result)), []);

  useEffect(() => {
    if (!findOpen || !findQueryRef.current) return;
    void window.bsub.companionFind?.(findQueryRef.current, true);
  }, [activeTabId, findOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === 't' && !event.shiftKey) {
        event.preventDefault();
        void window.bsub.companionTabNew?.();
      } else if (key === 't' && event.shiftKey) {
        event.preventDefault();
        void window.bsub.companionTabReopen?.();
      } else if (key === 'w' && tab === 'web') {
        event.preventDefault();
        void window.bsub.companionTabClose?.();
      } else if (key === 'l') {
        event.preventDefault();
        setFindOpen(false);
        setTab('web');
        window.setTimeout(() => {
          addressRef.current?.focus();
          addressRef.current?.select();
        }, 30);
      } else if (key === 'f' && tab === 'web') {
        event.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => {
          findRef.current?.focus();
          findRef.current?.select();
        }, 30);
      } else if (key === 'r' && tab === 'web') {
        event.preventDefault();
        void window.bsub.companionTabNavigate?.('reload');
      } else if (key === 'tab' && tab === 'web' && tabs.length > 1) {
        event.preventDefault();
        const index = tabs.findIndex((item) => item.id === activeTabId);
        const step = event.shiftKey ? -1 : 1;
        const next = tabs[(index + step + tabs.length) % tabs.length];
        if (next) void window.bsub.companionTabActivate?.(next.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, tabs, activeTabId]);

  useEffect(
    () =>
      window.bsub.onCompanionChatPrefill?.((text) => {
        setTab('chat');
        setInput((value) => (value ? `${value}\n\n${text}` : text));
        window.setTimeout(() => inputRef.current?.focus(), 80);
      }),
    []
  );

  const newChat = async () => {
    if (requestRef.current) void window.bsub.cancelChat(requestRef.current);
    requestRef.current = '';
    setBusy(false);
    setStream('');
    setError('');
    setLines([]);
    conversationRef.current = null;
    const created = await window.bsub.chatHistoryCreate?.({ title: '随身对话', videoKey: PORTABLE_KEY });
    if (created?.ok) conversationRef.current = created.data.id;
  };

  const send = async (overrideText?: string, overrideImages?: string[]) => {
    const text = (overrideText ?? input).trim();
    if (!text || busy) return;
    if (!conversationRef.current) {
      const created = await window.bsub.chatHistoryCreate?.({ title: '随身对话', videoKey: PORTABLE_KEY });
      if (created?.ok) conversationRef.current = created.data.id;
    }
    const requestId = `companion-${Date.now()}`;
    requestRef.current = requestId;
    setBusy(true);
    setError('');
    setInput('');
    const sendingImages = overrideImages ? [...overrideImages] : [...images];
    setLines((items) => [
      ...items,
      { role: 'user', text, ...(sendingImages.length ? { images: sendingImages } : {}) }
    ]);
    setImages([]);
    if (conversationRef.current) {
      void window.bsub.chatHistoryAppend?.(conversationRef.current, {
        role: 'user',
        content: text,
        images: sendingImages
      });
    }
    const messages: ChatMessage[] = [
      ...lines.slice(-6).map((line) => ({ role: line.role, content: line.text })),
      { role: 'user', content: text, ...(sendingImages.length ? { images: sendingImages } : {}) }
    ];
    const started = await window.bsub.chat({
      requestId,
      info: desktopInfo(),
      lines: [],
      messages,
      conversationId: conversationRef.current || undefined,
      surface: 'pet',
      webMode: webOn ? 'auto' : 'off',
      platformId: override?.platformId,
      model: override?.model
    });
    if (!started.ok) { setBusy(false); setError(started.error); }
  };

  const regenerate = async () => {
    if (busy) return;
    const index = lines.map((line) => line.role).lastIndexOf('user');
    if (index < 0) return;
    const text = lines[index].text;
    const historyLines = lines.slice(0, index);
    const requestId = `companion-${Date.now()}`;
    requestRef.current = requestId;
    setBusy(true);
    setError('');
    setStream('');
    setLines(historyLines);
    const messages: ChatMessage[] = [
      ...historyLines.slice(-6).map((line) => ({ role: line.role, content: line.text })),
      { role: 'user', content: text }
    ];
    const started = await window.bsub.chat({
      requestId,
      info: desktopInfo(),
      lines: [],
      messages,
      conversationId: conversationRef.current || undefined,
      surface: 'pet',
      webMode: webOn ? 'auto' : 'off',
      platformId: override?.platformId,
      model: override?.model
    });
    if (!started.ok) {
      setBusy(false);
      setError(started.error);
    }
  };

  const changeFontScale = (next: number) => {
    const value = Math.min(1.3, Math.max(0.85, Math.round(next * 100) / 100));
    setFontScale(value);
    void window.bsub.getSettings().then((response) => {
      if (!response.ok) return;
      const settings = response.data.settings;
      settings.general.sidebarFontScale = value;
      void window.bsub.saveSettings(settings);
    });
  };

  const addPage = async () => {
    let url = newPageUrl.trim();
    if (!url) {
      setAddPageError('请填写网址');
      return;
    }
    if (/^(javascript|data|file|ftp|mailto|blob|chrome|edge|about):/i.test(url)) {
      setAddPageError('只支持 http/https 网址');
      return;
    }
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`;
    setAddingPage(true);
    setAddPageError('');
    try {
      const response = await window.bsub.addSidebarPage?.({
        title: newPageTitle.trim(),
        url
      });
      if (!response?.ok) {
        setAddPageError(response?.error || '添加失败');
        return;
      }
      if (!response.data.added) {
        setAddPageError('这个网址已经在侧栏里了');
        return;
      }
      setPages((current) => [...current, response.data.page]);
      setAddPageOpen(false);
      setNewPageTitle('');
      setNewPageUrl('');
    } finally {
      setAddingPage(false);
    }
  };

  const startShortcuts = shortcuts
    .filter((item) => !pages.some((page) => originOf(page.url) === originOf(item.url)))
    .slice(0, 8);
  const startBookmarks = bookmarks
    .filter(
      (item) =>
        !pages.some((page) => originOf(page.url) === originOf(item.url)) &&
        !startShortcuts.some((shortcut) => originOf(shortcut.url) === originOf(item.url))
    )
    .slice(0, 8);

  return (
    <div
      className="companion"
      data-dock-edge={dockState.edge}
      data-dock-hidden={dockState.hidden ? 'true' : 'false'}
      style={{ ['--companion-scale' as string]: String(fontScale) }}
    >
      {dockState.hidden ? <div className="companion-edge" aria-hidden /> : null}
      <header className="companion-bar">
        <span className="companion-title">拾字 · 随身</span>
        <div className="companion-tabs">
          <button className={tab === 'chat' ? 'is-active' : ''} onClick={() => setTab('chat')}>
            <MessageSquare size={13} /> 对话
          </button>
          <button className={tab === 'web' ? 'is-active' : ''} onClick={() => setTab('web')}>
            <Globe2 size={13} /> 网页
          </button>
          <button className={tab === 'tasks' ? 'is-active' : ''} onClick={() => setTab('tasks')}>
            <ListChecks size={13} /> 任务
          </button>
        </div>
        <div className="companion-font-controls">
          <button
            type="button"
            className="companion-font-btn"
            title={`缩小随身窗口字体（当前 ${Math.round(fontScale * 100)}%）`}
            aria-label="缩小随身窗口字体"
            disabled={fontScale <= 0.85}
            onClick={() => changeFontScale(fontScale - 0.05)}
          >
            A−
          </button>
          <button
            type="button"
            className="companion-font-btn"
            title={`放大随身窗口字体（当前 ${Math.round(fontScale * 100)}%）`}
            aria-label="放大随身窗口字体"
            disabled={fontScale >= 1.3}
            onClick={() => changeFontScale(fontScale + 0.05)}
          >
            A+
          </button>
        </div>
        <button
          className={`companion-action${pinned ? ' is-active' : ''}`}
          title={pinned ? '取消置顶' : '窗口置顶'}
          onClick={() => {
            void window.bsub.companionSetAlwaysOnTop?.(!pinned).then((result) => {
              if (result?.ok) setPinned(result.data);
            });
          }}
        >
          {pinned ? <PinOff size={14} /> : <Pin size={14} />}
        </button>
        <button
          className={`companion-action${dockState.docked ? ' is-active' : ''}`}
          disabled={!dockEnabled}
          title={
            !dockEnabled
              ? '设置里已关闭「贴边收起」'
              : dockState.docked
                ? '取消贴边，恢复为普通窗口'
                : '贴边收起：贴到屏幕边缘，鼠标移到细边呼出'
          }
          onClick={() => {
            if (dockState.docked) void window.bsub.companionUndock?.();
            else void window.bsub.companionDock?.();
          }}
        >
          {dockState.docked ? <PanelRight size={14} /> : <PanelRightClose size={14} />}
          {dockState.docked ? '取消贴边' : '贴边'}
        </button>
        <button
          className="companion-action"
          title="更多（主窗口 / 快捷键 / 贴边 / 退出）"
          onClick={() => void window.bsub.companionMenu?.()}
        >
          <MoreHorizontal size={14} />
        </button>
        <button className="companion-close" title="收进屏幕边缘（Ctrl+Alt+C 或悬停细边回来）" onClick={() => void window.bsub.companionClose?.()}>
          <X size={14} />
        </button>
      </header>
      {tab === 'chat' ? (
        <div className="companion-chat">
          {historyOpen ? (
            <>
            <div className="companion-history-backdrop" onClick={() => setHistoryOpen(false)} />
            <div className="companion-history-popover">
          <div className="companion-history-head">
            <span>历史对话</span>
            <button type="button" onClick={() => setHistoryOpen(false)}>
              <ChevronLeft size={13} /> 返回
            </button>
          </div>
          <ChatHistoryPanel
            conversations={convs}
            conversationId={conversationRef.current}
            historyQuery={historyQuery}
            editingConversationId={editingId}
            editingTitle={editingTitle}
            profiles={[]}
            platforms={[]}
            onHistoryQuery={setHistoryQuery}
            onRefresh={() => void refreshConvs()}
            onOpen={(conversation) => void openConversation(conversation.id)}
            onStartRename={(conversation) => {
              setEditingId(conversation.id);
              setEditingTitle(conversation.title);
            }}
            onEditingTitle={setEditingTitle}
            onSaveTitle={() => void saveTitle()}
            onCancelRename={() => setEditingId(null)}
            onExport={(id) => void exportConversation(id)}
            onRemove={(id) => void removeConversation(id)}
          />
            </div>
            </>
          ) : null}
          <div className="companion-lines" ref={listRef}>
            {lines.length === 0 && !stream ? (
              <div className="companion-welcome">
                <div className="companion-logo">拾</div>
                <div className="companion-welcome-title">随身助手</div>
                <div className="companion-welcome-sub">问一句、解释选中、看屏幕，都可以</div>
                <div className="companion-suggestions">
                  {['帮我把这段话改得简洁些', '解释一个我不太懂的概念', '帮我列一个三步计划'].map((text) => (
                    <button
                      key={text}
                      type="button"
                      onClick={() => {
                        setInput(text);
                        inputRef.current?.focus();
                      }}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <ChatMessageList
              messages={lines.map((line) => ({
                role: line.role,
                content: line.text,
                ...(line.images?.length ? { images: line.images } : {}),
                ...(line.sources?.length ? { sources: line.sources } : {})
              }))}
              contextStart={null}
              highlightIndex={null}
              detailsIndex={null}
              expandReasoning={false}
              onDetails={() => undefined}
              onFavorite={() => undefined}
              onSpeak={() => undefined}
              onCopy={(text) => void navigator.clipboard?.writeText(text)}
              onQuote={(message) => {
                setInput(`> ${message.content.slice(0, 300)}\n`);
                inputRef.current?.focus();
              }}
              onBranch={() => undefined}
              onRegenerate={() => void regenerate()}
              onEdit={(index) => {
                const target = lines[index];
                if (target) {
                  setInput(target.text);
                  inputRef.current?.focus();
                }
              }}
            />
            {stream ? (
              <div className="companion-line assistant">
                <Markdown content={stream} />
              </div>
            ) : null}
            {error ? <div className="companion-error">{error}</div> : null}
            {notice ? <div className="companion-notice">{notice}</div> : null}
          </div>
          <div className="companion-input">
            <div className="companion-tools">
              <button type="button" title="历史对话" aria-label="历史对话" onClick={() => setHistoryOpen((value) => !value)}>
                <History size={14} />
              </button>
              <button type="button" title="新对话" aria-label="新对话" onClick={() => void newChat()}>
                <Plus size={14} />
              </button>
              <button
                type="button"
                title="截图并添加"
                aria-label="截图并添加"
                onClick={async () => {
                  const shot = await window.bsub.captureRegion?.();
                  if (!shot) return;
                  if (shot.action === 'image') {
                    setImages((items) => [...items, shot.dataUrl].slice(0, 3));
                    return;
                  }
                  if (shot.action === 'copy') {
                    const copied = await window.bsub.writeClipboardImage?.(shot.dataUrl);
                    setNotice(copied?.ok ? '已复制到剪贴板' : '复制失败');
                    setTimeout(() => setNotice(''), 2000);
                    return;
                  }
                  if (shot.action === 'ocr') {
                    const ocr = await window.bsub.ocrRecognize?.({ dataUrl: shot.dataUrl });
                    const text = ocr?.ok ? ocr.data.text.trim() : '';
                    if (text) {
                      setInput((value) => (value ? `${value}\n${text}` : text));
                      return;
                    }
                    setImages((items) => [...items, shot.dataUrl].slice(0, 3));
                    setInput(OCR_PROMPT);
                    return;
                  }
                  void send(SHOT_PROMPT, [shot.dataUrl]);
                }}
              >
                <Camera size={14} />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(event) => {
                  const files = [...(event.target.files || [])].slice(0, 3 - images.length);
                  event.target.value = '';
                  for (const file of files) {
                    const reader = new FileReader();
                    reader.onload = () => {
                      const src = String(reader.result || '');
                      if (src) setImages((items) => (items.length >= 3 ? items : [...items, src]));
                    };
                    reader.readAsDataURL(file);
                  }
                }}
              />
              <button type="button" title="添加图片" aria-label="添加图片" onClick={() => fileRef.current?.click()} disabled={images.length >= 3}>
                <ImageIcon size={14} />
              </button>
              <button type="button" title="联网搜索" aria-label="联网搜索" className={webOn ? 'is-active' : ''} onClick={() => setWebOn((value) => !value)}>
                <Globe2 size={14} />
              </button>

            </div>
            {images.length ? (
              <div className="companion-previews">
                {images.map((src, index) => (
                  <div key={index} className="companion-preview">
                    <img src={src} alt="" />
                    <button type="button" onClick={() => setImages((items) => items.filter((_, i) => i !== index))}>×</button>
                  </div>
                ))}
              </div>
            ) : null}
            <textarea
              ref={inputRef}
              value={input}
              placeholder="随手问一句…"
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); }
              }}
            />
            <div className="companion-send-row">
              <ChatModelPicker
                platforms={platforms}
                defaultModel={defaultModel}
                modelOverride={override}
                capabilityOverrides={{}}
                currentPlatformName={
                  platforms.find((item) => item.id === (override?.platformId || defaultModel?.platformId))
                    ?.name
                }
                currentModel={override?.model || defaultModel?.model || ''}
                menuOpen={modelMenuOpen}
                query={modelQuery}
                overridePlatform={Boolean(override)}
                onToggle={() => setModelMenuOpen((value) => !value)}
                onQuery={setModelQuery}
                onUseModel={(platformId, model) => {
                  setOverride({ platformId, model });
                  setModelMenuOpen(false);
                }}
                onClearOverride={() => {
                  setOverride(null);
                  setModelMenuOpen(false);
                }}
                onSaveDefault={() => {
                  const target = override || defaultModel;
                  if (!target) return;
                  void (async () => {
                    const snap = await window.bsub.getSettings?.();
                    if (!snap?.ok) return;
                    const settings = snap.data.settings;
                    settings.ai.defaultModel = target;
                    await window.bsub.saveSettings?.(settings);
                    setDefaultModel(target);
                  })();
                }}
              />
            {busy ? (
              <button
                className="companion-stop"
                onClick={() => {
                  if (requestRef.current) void window.bsub.cancelChat(requestRef.current);
                  requestRef.current = '';
                  setBusy(false);
                  setStream('');
                }}
              >
                <Square size={12} /> 停止
              </button>
            ) : (
              <button onClick={() => void send()} disabled={!input.trim()}>
                <Send size={13} /> 发送
              </button>
            )}
            </div>
          </div>
        </div>
      ) : tab === 'web' ? (
        <div className="companion-web">
          <div className="companion-web-head" ref={headRef}>
          <div className="companion-tabbar">
            <div
              className="companion-tablist"
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (draggingTabId) {
                  void window.bsub.companionTabMove?.(draggingTabId, null);
                  setDraggingTabId(null);
                }
              }}
            >
              {tabs.map((item) => (
                <div
                  key={item.id}
                  className={`companion-tab${item.id === activeTabId ? ' is-active' : ''}${draggingTabId === item.id ? ' is-dragging' : ''}`}
                  title={item.title || item.url}
                  draggable
                  onDragStart={() => setDraggingTabId(item.id)}
                  onDragEnd={() => setDraggingTabId(null)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (draggingTabId && draggingTabId !== item.id) {
                      void window.bsub.companionTabMove?.(draggingTabId, item.id);
                    }
                    setDraggingTabId(null);
                  }}
                  onClick={() => void window.bsub.companionTabActivate?.(item.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) {
                      event.preventDefault();
                      void window.bsub.companionTabClose?.(item.id);
                    }
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    void window.bsub.companionTabMenu?.(item.id);
                  }}
                >
                  {item.muted || item.audible ? (
                    <button
                      type="button"
                      className={`companion-tab-audio${item.muted ? ' is-muted' : ''}`}
                      title={item.muted ? '取消静音' : '静音标签页'}
                      onClick={(event) => {
                        event.stopPropagation();
                        void window.bsub.companionTabMute?.(item.id);
                      }}
                    >
                      {item.muted ? <VolumeX size={11} /> : <Volume2 size={11} />}
                    </button>
                  ) : item.favicon && !item.favicon.startsWith('data:,') ? (
                    <img src={item.favicon} alt="" />
                  ) : (
                    <span className="companion-tab-fallback">
                      {(hostOf(item.url) || '·').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="companion-tab-title">
                    {item.title || hostOf(item.url) || '新标签页'}
                  </span>
                  {item.loading ? <span className="companion-tab-loading" /> : null}
                  <button
                    type="button"
                    className="companion-tab-close"
                    title="关闭标签页"
                    onClick={(event) => {
                      event.stopPropagation();
                      void window.bsub.companionTabClose?.(item.id);
                    }}
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
            </div>
            <div className="companion-web-tools">
              <button
                type="button"
                className="companion-rate-btn"
                disabled={!activeTab?.url}
                title="播放倍速（Shift+←/→ 也可调）"
                onClick={() => void window.bsub.companionRateMenu?.()}
              >
                {formatMediaRate(rate)}
              </button>
              <span className="companion-zoom">
                <button
                  type="button"
                  title="缩小（Ctrl+-）"
                  disabled={!activeTab?.url}
                  onClick={() => void window.bsub.companionTabZoom?.('out')}
                >
                  <Minus size={12} />
                </button>
                <button
                  type="button"
                  title="缩放（Ctrl+0 重置）"
                  disabled={!activeTab?.url}
                  onClick={() => void window.bsub.companionZoomMenu?.()}
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  title="放大（Ctrl++）"
                  disabled={!activeTab?.url}
                  onClick={() => void window.bsub.companionTabZoom?.('in')}
                >
                  <Plus size={12} />
                </button>
              </span>
              <button
                type="button"
                className="companion-tab-new"
                title="新标签页"
                onClick={() => void window.bsub.companionTabNew?.()}
              >
                <Plus size={12} />
              </button>
            </div>
          </div>
          {findOpen ? (
            <form
              className="companion-find"
              onSubmit={(event) => {
                event.preventDefault();
                if (findQuery) void window.bsub.companionFind?.(findQuery, true);
              }}
            >
              <input
                ref={findRef}
                value={findQuery}
                placeholder="在页面中查找"
                onChange={(event) => {
                  const next = event.target.value;
                  findQueryRef.current = next;
                  setFindQuery(next);
                  if (next) void window.bsub.companionFind?.(next, true);
                  else void window.bsub.companionFindStop?.();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.shiftKey && findQuery) {
                    event.preventDefault();
                    void window.bsub.companionFind?.(findQuery, false);
                    return;
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setFindOpen(false);
                    void window.bsub.companionFindStop?.();
                  }
                }}
              />
              <span className="companion-find-count">
                {findState.matches ? `${findState.active}/${findState.matches}` : '无结果'}
              </span>
              <button
                type="button"
                title="上一个"
                onClick={() => findQuery && void window.bsub.companionFind?.(findQuery, false)}
              >
                ↑
              </button>
              <button
                type="button"
                title="下一个"
                onClick={() => findQuery && void window.bsub.companionFind?.(findQuery, true)}
              >
                ↓
              </button>
              <button
                type="button"
                title="关闭查找"
                onClick={() => {
                  setFindOpen(false);
                  void window.bsub.companionFindStop?.();
                }}
              >
                <X size={12} />
              </button>
            </form>
          ) : (
          <form
            className="companion-address"
            onSubmit={(event) => {
              event.preventDefault();
              const raw = addressDraft.trim();
              if (!raw) return;
              const isUrl =
                /^https?:\/\//i.test(raw) || /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(raw);
              const target = isUrl ? raw : buildSearchUrl(engine, raw, customEngine);
              void window.bsub.companionOpenUrl?.(target);
            }}
          >
            <button type="button" title="后退" onClick={() => void window.bsub.companionWebBack?.()}>
              <ArrowLeft size={14} />
            </button>
            <button type="button" title="前进" onClick={() => void window.bsub.companionWebForward?.()}>
              <ArrowRight size={14} />
            </button>
            <button type="button" title="刷新" onClick={() => void window.bsub.companionWebReload?.()}>
              <RotateCw size={14} />
            </button>
            <button
              type="button"
              title="新标签页（起始页）"
              onClick={() => void window.bsub.companionTabNew?.()}
            >
              <House size={14} />
            </button>
            <button
              type="button"
              className="companion-engine-btn"
              title="搜索引擎与搜索设置"
              aria-expanded={webSettingsOpen}
              onClick={() => setWebSettingsOpen((value) => !value)}
            >
              <span>{SEARCH_ENGINES.find((item) => item.id === engine)?.label || '必应'}</span>
              <Settings2 size={11} />
            </button>
            <input
              ref={addressRef}
              value={addressDraft}
              onChange={(event) => setAddressDraft(event.target.value)}
              placeholder="搜索或输入网址"
            />
            <button type="submit" title="打开">
              <CornerDownLeft size={14} />
            </button>
          </form>
          )}
          {webSettingsOpen && (
            <>
            <div className="companion-settings-backdrop" onClick={() => setWebSettingsOpen(false)} />
            <div className="companion-web-settings">
              <div className="companion-web-settings-head">
                <strong>搜索设置</strong>
                <button
                  type="button"
                  onClick={() => void window.bsub.openSettings?.()}
                >
                  打开主窗口设置
                </button>
              </div>
              <label>
                <span>搜索引擎</span>
                <select
                  value={engine}
                  onChange={(event) => {
                    const next = event.target.value as SearchEngineId;
                    setEngine(next);
                    localStorage.setItem('companion-engine', next);
                  }}
                >
                  {SEARCH_ENGINES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>自定义搜索模板</span>
                <input
                  value={customEngine}
                  placeholder="https://example.com/search?q={q}"
                  spellCheck={false}
                  onChange={(event) => {
                    const next = event.target.value;
                    setCustomEngine(next);
                    localStorage.setItem('companion-custom-engine', next);
                  }}
                />
              </label>
              <div className="companion-web-settings-hint">
                选择「自定义」时使用，模板必须包含 <code>{'{q}'}</code>；引擎列表与主窗口共用。
              </div>
            </div>
            </>
          )}
          {activeTab?.error && (
            <div className="companion-error-strip">
              <span>{activeTab.error}</span>
              <button type="button" onClick={() => void window.bsub.companionTabNavigate?.('reload')}>
                重试
              </button>
            </div>
          )}
          {activeTab?.loading && <span className="companion-loadline" aria-hidden />}
          </div>
          {(!activeTab || !activeTab.url) && <div className="companion-start">
            {startShortcuts.length > 0 && (
              <section className="companion-start-section">
                <div className="companion-start-label">快捷方式</div>
                <div className="companion-link-grid">
                  {startShortcuts.map((item) => (
                    <button
                      key={item.id}
                      className="companion-link"
                      type="button"
                      title={item.url}
                      onClick={() => void window.bsub.companionTabNew?.(item.url)}
                    >
                      <CompanionLinkIcon url={item.url} label={item.label} />
                      <span className="companion-link-copy">
                        <strong>{item.label}</strong>
                        <small>{hostOf(item.url)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="companion-start-section">
              <div className="companion-start-section-head">
                <div className="companion-start-label">侧栏网页</div>
                <button
                  type="button"
                  className="companion-add-page"
                  onClick={() => {
                    setNewPageTitle('');
                    setNewPageUrl('');
                    setAddPageError('');
                    setAddPageOpen(true);
                  }}
                >
                  <Plus size={11} /> 添加
                </button>
              </div>
              {pages.length > 0 ? (
                <div className="companion-link-grid">
                  {pages.slice(0, 8).map((page) => (
                    <button
                      key={page.id}
                      className="companion-link"
                      type="button"
                      title={page.url}
                      onClick={() => void window.bsub.companionOpenPage?.(page.id)}
                    >
                      <CompanionLinkIcon url={page.url} label={page.title || page.url} />
                      <span className="companion-link-copy">
                        <strong>{page.title || hostOf(page.url)}</strong>
                        <small>{hostOf(page.url)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="companion-empty">还没有侧栏网页，点「添加」加一个。</div>
              )}
            </section>

            {startBookmarks.length > 0 && (
              <section className="companion-start-section">
                <div className="companion-start-label">书签</div>
                <div className="companion-link-grid">
                  {startBookmarks.map((item) => (
                    <button
                      key={item.id}
                      className="companion-link"
                      type="button"
                      title={item.url}
                      onClick={() => void window.bsub.companionTabNew?.(item.url)}
                    >
                      <CompanionLinkIcon url={item.url} label={item.title || item.url} />
                      <span className="companion-link-copy">
                        <strong>{item.title || hostOf(item.url)}</strong>
                        <small>{hostOf(item.url)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

          </div>}
        </div>
      ) : (
        <CompanionAgenda request={agendaRequest} />
      )}
      {addPageOpen && (
        <div
          className="companion-dialog-backdrop"
          onClick={() => {
            if (!addingPage) setAddPageOpen(false);
          }}
        >
          <form
            className="companion-dialog"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void addPage();
            }}
          >
            <div className="companion-dialog-head">
              <strong>添加侧栏网页</strong>
              <button
                type="button"
                title="关闭"
                onClick={() => {
                  if (!addingPage) setAddPageOpen(false);
                }}
              >
                <X size={14} />
              </button>
            </div>
            <label>
              <span>名称</span>
              <input
                value={newPageTitle}
                placeholder="留空自动用域名"
                autoFocus
                onChange={(event) => setNewPageTitle(event.target.value)}
              />
            </label>
            <label>
              <span>网址</span>
              <input
                value={newPageUrl}
                placeholder="https://example.com 或 example.com"
                spellCheck={false}
                onChange={(event) => setNewPageUrl(event.target.value)}
              />
            </label>
            {addPageError && <div className="companion-dialog-error">{addPageError}</div>}
            <div className="companion-dialog-actions">
              <button type="button" onClick={() => setAddPageOpen(false)} disabled={addingPage}>
                取消
              </button>
              <button type="submit" className="is-primary" disabled={addingPage}>
                {addingPage ? '添加中…' : '添加'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
