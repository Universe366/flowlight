import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { BsubApi } from '../shared/api';
import type { PluginInfo, PluginListState, PluginMarketResult } from '../shared/plugins';
import type {
  CompanionTabsState,
  CompanionViewId,
  AgendaInput,
  AgendaItem,
  AgendaKind,
  AgendaPatch,
  AgendaStats,
  AgendaSubtask,
  FocusMode,
  FocusState,
  MemoInput,
  MemoItem,
  MemoPatch,
  MemoImageResult,
  MemoFileResult,
  NoteWebState,
  AiDeltaEvent,
  AiDoneEvent,
  AiErrorEvent,
  AiStatusEvent,
  AiReasoningEvent,
  AiPlatform,
  AsrPlatform,
  SearchPlatform,
  AppSettings,
  BrowserExtensionStatus,
  BrowserExtensionsState,
  BookmarkFolder,
  ReadingItem,
  DiagnosticsInfo,
  CorrectionRuleGroup,
  DefaultBrowserStatus,
  BridgeStatus,
  AgentStatus,
  ChatDeltaEvent,
  ChatDoneEvent,
  ChatErrorEvent,
  ChatStatusEvent,
  ChatRequest,
  AsrDoneEvent,
  AsrErrorEvent,
  AsrProgressEvent,
  AsrDownloadProgress,
  AsrLocalStatus,
  LocalEmbeddingStatus,
  LocalEmbeddingTestResult,
  OllamaPullProgress,
  TranslateRequest,
  TranslateProgressEvent,
  TranslateDoneEvent,
  TranslateErrorEvent,
  OptimizeProgressEvent,
  OptimizeDoneEvent,
  OptimizeErrorEvent,
  BatchProgressEvent,
  BatchDoneEvent,
  UrlBatchProgressEvent,
  UrlBatchDoneEvent,
  UrlBatchErrorEvent,
  BatchErrorEvent,
  Chapter,
  QualityReport,
  McpOAuth,
  McpResourceUpdate,
  McpServer,
  McpTool,
  SkillIndexEntry,
  SkillItem,
  LibraryHistoryItem,
  LibraryTranscriptionItem,
  FindResult,
  ExportPayload,
  SynthesizeRequest,
  SynthesizeDoneEvent,
  SynthesizeProgressEvent,
  SaveTextPayload,
  SaveTextResult,
  WhiteboardMeta,
  WhiteboardRecord,
  StorageCategoryId,
  StorageCategoryInfo,
  StorageCategoryChangeResult,
  LayoutRect,
  SidebarPage,
  PageInfo,
  Result,
  SettingsSnapshot,
  StoredSummary,
  WebReference,
  SubtitleBundle,
  SubtitleTrack,
  SubtitleLine,
  SummarizeRequest,
  SummaryRef,
  TabInfo,
  TabGroup,
  TrackBody,
  UpdateStatus,
  UsageEvent,
  UsageSummary,
  TtsSettings,
  ChatCompressionSummary,
  ChatConversation,
  ChatMessageSearchHit,
  ConversationUsageSummary,
  FavoriteChatMessage,
  StoredChatMessage,
  McpResource,
  McpPrompt,
  McpElicitationAction,
  McpElicitationRequest,
  McpPromptOption,
  McpResourceOption,
  McpServerChangedEvent,
  McpToolOption,
  ChatToolEvent,
  ChatToolRecord,
  ChatApprovalEvent,
  ChatAttachment,
  ChatCompareResult,
  KbChunk,
  WebSearchDiagnostics,
  KbCard,
  KbDocument,
  KbQaEntry,
  KbLearningStatus,
  KbStatus,
  KbHit,
  KbProgress,
  ConvertTargetResult,
  LibraryIngestPayload,
  LibraryIngestResult,
  LibraryList,
  LibrarySearchResult,
  LibraryDetail,
  LibraryDuplicateGroup,
  LibrarySort,
  LibraryTag,
  LibraryCollection,
  LibraryNote,
  NoteVersion,
  NoteVersionMeta,
  CollectionSummary,
  CollectionSummaryVersion,
  CollectionSummaryVersionMeta,
  CollectionResolveResult,
  ExportRecord,
  JobRecord,
  SummaryVersion,
  SummaryVersionMeta,
  GlobalSearchResult,
  TrashItem,
  HistoryEntry,
  Bookmark,
  DownloadRecord,
  DownloadProgressEvent,
  DownloadProbeResult,
  OnlineDownloadOptions,
  PageContextSummary,
  PodcastFeed,
  PageDocument,
  SiteMeta
} from '../shared/types';
import type {
  TransferAddResult,
  TransferConfig,
  TransferCopyTarget,
  TransferItem,
  TransferProgress,
  TransferShareState,
  TransferStartResult,
  TransferUsage
} from '../shared/transfer';

const on = <T>(channel: string, cb: (payload: T) => void) => {
  const handler = (_event: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

const api: BsubApi = {
  listTabs: () => ipcRenderer.invoke('tabs:list') as Promise<TabInfo[]>,
  readClipboard: () => ipcRenderer.invoke('clipboard:read') as Promise<string>,
  foregroundWindow: () => ipcRenderer.invoke('window:foreground'),
  readPetFile: (path: string) => ipcRenderer.invoke('pet:read-file', path),
  filePath: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  petFilePath: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  transcribeVoice: (dataUrl: string) => ipcRenderer.invoke('voice:transcribe', { dataUrl }),
  tabPreview: (id: string) =>
    ipcRenderer.invoke('tab:preview', id) as Promise<{
      dataUrl: string;
      title: string;
      url: string;
    } | null>,
  getTabGroups: () => ipcRenderer.invoke('tabs:groups') as Promise<TabGroup[]>,
  onTabGroups: (cb: (groups: TabGroup[]) => void) => on<TabGroup[]>('tabs:groups', cb),

  createTabGroup: (name: string, color: TabGroup['color']) =>
    ipcRenderer.invoke('group:create', name, color) as Promise<TabGroup>,
  assignTabGroup: (tabId: string, groupId: string | null) =>
    ipcRenderer.invoke('group:assign', tabId, groupId) as Promise<void>,
  renameTabGroup: (id: string, name: string) =>
    ipcRenderer.invoke('group:rename', id, name) as Promise<void>,
  setTabGroupColor: (id: string, color: TabGroup['color']) =>
    ipcRenderer.invoke('group:color', id, color) as Promise<void>,
  toggleTabGroupCollapsed: (id: string) =>
    ipcRenderer.invoke('group:collapse', id) as Promise<void>,
  closeTabGroup: (id: string) => ipcRenderer.invoke('group:close', id) as Promise<void>,
  newTab: (url?: string) => ipcRenderer.invoke('tab:new', url) as Promise<string>,
  openUrl: (url: string, start?: number) =>    ipcRenderer.invoke('tab:open', url, start) as Promise<{
      id: string;
      reused: boolean;
      ready: boolean;
    }>,
  moveTabs: (ids: string[], index: number) =>
    ipcRenderer.send('tab:move-many', ids, index),
  moveTab: (id: string, index: number) =>
    ipcRenderer.invoke('tab:move', id, index) as Promise<void>,
  focusMain: () => ipcRenderer.invoke('app:focus-main') as Promise<void>,
  petPosition: () =>
    ipcRenderer.invoke('pet:get-position') as Promise<{ x: number; y: number } | null>,
  resetPetPosition: () => ipcRenderer.invoke('pet:reset-position') as Promise<void>,
  movePet: (x: number, y: number) =>
    ipcRenderer.invoke('pet:move', x, y) as Promise<void>,
  dropPet: (x: number, y: number) =>
    ipcRenderer.invoke('pet:drop', x, y) as Promise<{ x: number; y: number } | null>,
  setPetLayout: (mode: 'compact' | 'bubble' | 'widget' | 'menu') =>
    ipcRenderer.invoke('pet:set-layout', mode) as Promise<void>,
  setPetAlwaysOnTop: (enabled: boolean) =>
    ipcRenderer.invoke('pet:set-always-on-top', enabled) as Promise<boolean>,
  petBlur: () => ipcRenderer.invoke('pet:blur') as Promise<void>,
  beginPetDrag: () => ipcRenderer.invoke('pet:begin-drag') as Promise<void>,
  endPetDrag: () =>
    ipcRenderer.invoke('pet:end-drag') as Promise<{ x: number; y: number; moved: boolean } | null>,
  petShortcutsStatus: () => ipcRenderer.invoke('pet:shortcuts-status'),
  onPetVoice: (cb: () => void) => on<void>('pet:voice', cb),
  onPetChat: (cb: () => void) => on<void>('pet:open-chat', cb),
  handoffChat: (payload: unknown) => ipcRenderer.invoke('chat:handoff', payload) as Promise<void>,
  onChatHandoff: (cb: (payload: { question: string; answer: string }) => void) =>
    on<{ question: string; answer: string }>('chat:handoff', cb),
  petShortcutStatus: () =>
    ipcRenderer.invoke('pet:shortcut-status') as Promise<{
      accelerator: string;
      registered: boolean;
      error: string;
    }>,
  petFlipped: () => ipcRenderer.invoke('pet:flipped') as Promise<boolean>,
  resizeBubble: (width: number, height: number, persist: boolean) =>
    ipcRenderer.invoke('pet:resize-bubble', { width, height, persist }) as Promise<{
      width: number;
      height: number;
    }>,
  onPetFlipped: (cb: (below: boolean) => void) => on<boolean>('pet:flipped', cb),
  petBodyRect: () =>
    ipcRenderer.invoke('pet:body-rect') as Promise<{
      x: number;
      y: number;
      width: number;
      height: number;
    } | null>,
  onPetShot: (cb) => on<{ action: 'image' | 'chat' | 'ocr' | 'copy' | 'transfer'; dataUrl: string; width: number; height: number }>('pet:shot', cb),
  openSettings: () => ipcRenderer.invoke('app:open-settings') as Promise<void>,
  onOpenSettings: (cb: () => void) => on<null>('ui:open-settings', () => cb()),
  closeSettingsWindow: () => ipcRenderer.invoke('settings:window-close') as Promise<void>,
  openSubtitlesFromSettings: () => ipcRenderer.invoke('settings:open-subtitles') as Promise<void>,
  onOpenSubtitles: (cb: () => void) => on<null>('ui:open-subtitles', () => cb()),
  onShortcut: (cb: (action: string) => void) => on<string>('app:shortcut', cb),
  isMediaPlaying: () =>
    ipcRenderer.invoke('media:playing') as Promise<{ ok: true; data: boolean }>,
  toggleMedia: () =>
    ipcRenderer.invoke('media:toggle') as Promise<{ ok: true; data: { playing: boolean } }>,
  setPetEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('pet:set-enabled', enabled) as Promise<void>,
  setPlaybackRate: (rate: number) =>
    ipcRenderer.invoke('media:set-rate', rate) as Promise<{ ok: true; data: number }>,
  toggleMediaPanel: () => ipcRenderer.invoke('media:toggle-panel') as Promise<void>,
  setActiveViewVisible: (visible: boolean) =>
    ipcRenderer.invoke('tab:set-visible', visible) as Promise<void>,
  pinTab: (id: string, pinned: boolean) =>
    ipcRenderer.invoke('tab:pin', id, pinned) as Promise<void>,
  closeTab: (id: string, nextId?: string) =>
    ipcRenderer.invoke('tab:close', id, nextId) as Promise<void>,
  duplicateTab: (id: string) =>
    ipcRenderer.invoke('tab:duplicate', id) as Promise<string | null>,
  reloadTab: (id: string) => ipcRenderer.send('tab:reload-tab', id),
  activateTab: (id: string) => ipcRenderer.invoke('tab:activate', id) as Promise<void>,
  navigate: (url: string) => ipcRenderer.invoke('tab:navigate', url) as Promise<void>,
  navigationHistory: () =>
    ipcRenderer.invoke('tab:nav-history') as Promise<
      Result<{ entries: Array<{ index: number; url: string; title: string }>; activeIndex: number }>
    >,
  goToNavigationHistory: (index: number) =>
    ipcRenderer.invoke('tab:go-nav-index', index) as Promise<void>,
  back: () => ipcRenderer.invoke('tab:back') as Promise<void>,
  forward: () => ipcRenderer.invoke('tab:forward') as Promise<void>,
  reload: () => ipcRenderer.invoke('tab:reload') as Promise<void>,
  stop: () => ipcRenderer.invoke('tab:stop') as Promise<void>,
  zoomIn: () => ipcRenderer.invoke('tab:zoom-in') as Promise<void>,
  zoomOut: () => ipcRenderer.invoke('tab:zoom-out') as Promise<void>,
  zoomReset: () => ipcRenderer.invoke('tab:zoom-reset') as Promise<void>,
  setZoom: (value: number) => ipcRenderer.invoke('tab:set-zoom', value) as Promise<void>,
  showZoomMenu: (rect?: { x: number; y: number; width: number; height: number }) =>
    ipcRenderer.invoke('page:zoom-menu', rect) as Promise<Result<boolean>>,
  showFindOverlay: () =>
    ipcRenderer.invoke('page:find-overlay') as Promise<Result<boolean>>,
  setSiteDark: (url: string, disabled: boolean) =>
    ipcRenderer.invoke('page:set-site-dark', { url, disabled }) as Promise<
      Result<{ host: string; disabled: boolean }>
    >,
  getPageZoom: () =>
    ipcRenderer.invoke('page:zoom-get') as Promise<
      Result<{ target: 'tab' | 'sidebar'; zoom: number }>
    >,
  onPageZoomChanged: (cb: (event: { target: 'tab' | 'sidebar'; zoom: number }) => void) =>
    on<{ target: 'tab' | 'sidebar'; zoom: number }>('page:zoom-changed', (event) => cb(event)),
  findInPage: (query: string, options?: { forward?: boolean; findNext?: boolean }) =>
    ipcRenderer.invoke('tab:find', query, options) as Promise<void>,
  stopFind: () => ipcRenderer.invoke('tab:stop-find') as Promise<void>,
  printPage: () => ipcRenderer.invoke('tab:print') as Promise<Result<boolean>>,
  savePagePdf: () =>
    ipcRenderer.invoke('tab:save-pdf') as Promise<Result<{ canceled: boolean; path?: string }>>,
  onFindResult: (cb: (result: FindResult) => void) => on<FindResult>('find:result', cb),
  setLayout: (rect: LayoutRect) => ipcRenderer.send('layout:set', rect),
  openLocalVideo: (path?: string) =>
    ipcRenderer.invoke('local:open', path ? { path } : undefined),
  saveSidebarPages: (pages: SidebarPage[]) => ipcRenderer.invoke('sidebar-pages:save', pages),
  addSidebarPage: (input: { title?: string; url: string }) =>
    ipcRenderer.invoke('sidebar-pages:add', input),
  listBrowserExtensions: () =>
    ipcRenderer.invoke('extensions:list') as Promise<Result<BrowserExtensionsState>>,
  addBrowserExtension: () =>
    ipcRenderer.invoke('extensions:add') as Promise<Result<BrowserExtensionStatus | null>>,
  addBrowserExtensionPath: (dir: string) =>
    ipcRenderer.invoke('extensions:add-path', dir) as Promise<Result<BrowserExtensionStatus>>,
  addBrowserExtensionArchive: () =>
    ipcRenderer.invoke('extensions:add-archive') as Promise<
      Result<BrowserExtensionStatus | null>
    >,
  toggleBrowserExtension: (id: string, enabled: boolean) =>
    ipcRenderer.invoke('extensions:toggle', id, enabled) as Promise<
      Result<BrowserExtensionStatus>
    >,
  removeBrowserExtension: (id: string) =>
    ipcRenderer.invoke('extensions:remove', id) as Promise<Result<boolean>>,
  revealBrowserExtension: (id: string) =>
    ipcRenderer.invoke('extensions:reveal', id) as Promise<Result<boolean>>,
  setBrowserExtensionsEnabled: (enabled: boolean) =>
    ipcRenderer.invoke('extensions:set-enabled', enabled) as Promise<
      Result<BrowserExtensionsState>
    >,
  listPlugins: () =>
    ipcRenderer.invoke('plugins:list') as Promise<Result<PluginListState>>,
  installPlugin: () =>
    ipcRenderer.invoke('plugins:install') as Promise<Result<PluginInfo | null>>,
  installPluginPath: (dir: string) =>
    ipcRenderer.invoke('plugins:install-path', dir) as Promise<Result<PluginInfo>>,
  installPluginArchive: () =>
    ipcRenderer.invoke('plugins:install-archive') as Promise<Result<PluginInfo | null>>,
  installPluginUrl: (url: string, sha256?: string) =>
    ipcRenderer.invoke('plugins:install-url', url, sha256) as Promise<Result<PluginInfo>>,
  getPluginMarketUrl: () =>
    ipcRenderer.invoke('plugins:market-url') as Promise<Result<string>>,
  setPluginMarketUrl: (url: string) =>
    ipcRenderer.invoke('plugins:set-market-url', url) as Promise<Result<string>>,
  fetchPluginMarket: (url?: string) =>
    ipcRenderer.invoke('plugins:market', url) as Promise<Result<PluginMarketResult>>,
  togglePlugin: (id: string, enabled: boolean) =>
    ipcRenderer.invoke('plugins:toggle', id, enabled) as Promise<Result<PluginInfo>>,
  removePlugin: (id: string) =>
    ipcRenderer.invoke('plugins:remove', id) as Promise<Result<boolean>>,
  revealPlugin: (id: string) =>
    ipcRenderer.invoke('plugins:reveal', id) as Promise<Result<boolean>>,
  pluginRpc: (pluginId: string, method: string, params?: unknown) =>
    ipcRenderer.invoke('plugins:rpc', pluginId, method, params) as Promise<Result<unknown>>,
  onPluginsChanged: (cb: () => void) => on<null>('plugins:changed', () => cb()),
  minimizeWindow: () =>
    ipcRenderer.invoke('window:minimize') as Promise<Result<boolean>>,
  toggleMaximizeWindow: () =>
    ipcRenderer.invoke('window:toggle-maximize') as Promise<Result<boolean>>,
  isWindowMaximized: () =>
    ipcRenderer.invoke('window:is-maximized') as Promise<Result<boolean>>,
  onWindowMaximized: (cb: (maximized: boolean) => void) =>
    on<boolean>('window:maximized', (value) => cb(value === true)),
  getAlwaysOnTop: () =>
    ipcRenderer.invoke('window:always-on-top') as Promise<Result<boolean>>,
  setAlwaysOnTop: (enabled: boolean) =>
    ipcRenderer.invoke('window:set-always-on-top', enabled) as Promise<Result<boolean>>,
  getAgentStatus: () => ipcRenderer.invoke('agent:status') as Promise<Result<AgentStatus>>,
  setAgent: (patch: { enabled?: boolean; port?: number; trusted?: boolean }) =>
    ipcRenderer.invoke('agent:set', patch) as Promise<Result<AgentStatus>>,
  regenerateAgentToken: () =>
    ipcRenderer.invoke('agent:regenerate-token') as Promise<Result<AgentStatus>>,
  sidebarWebActivate: (page: SidebarPage) => ipcRenderer.invoke('sidebar-web:activate', page),
  sidebarWebDeactivate: () => ipcRenderer.send('sidebar-web:deactivate'),
  sidebarWebReload: () => ipcRenderer.send('sidebar-web:reload'),
  sidebarWebNavigate: (url: string) =>
    ipcRenderer.invoke('sidebar-web:navigate', url) as Promise<Result<boolean>>,
  sidebarWebBack: () => ipcRenderer.send('sidebar-web:back'),
  sidebarWebForward: () => ipcRenderer.send('sidebar-web:forward'),
  sidebarWebZoomIn: () =>
    ipcRenderer.invoke('sidebar-web:zoom-in') as Promise<Result<number>>,
  sidebarWebZoomOut: () =>
    ipcRenderer.invoke('sidebar-web:zoom-out') as Promise<Result<number>>,
  sidebarWebZoomReset: () =>
    ipcRenderer.invoke('sidebar-web:zoom-reset') as Promise<Result<number>>,
  sidebarWebState: () => ipcRenderer.invoke('sidebar-web:state'),
  sidebarWebFind: (query: string, forward = true) =>
    ipcRenderer.invoke('sidebar-web:find', query, forward) as Promise<Result<boolean>>,
  sidebarWebStopFind: () => ipcRenderer.send('sidebar-web:find-stop'),
  onSidebarWebFindResult: (cb: (result: { matches: number; active: number }) => void) =>
    on<{ matches: number; active: number }>('sidebar-web:find-result', (result) => cb(result)),
  onSidebarWebFindOpen: (cb: () => void) => on('sidebar-web:find-open', () => cb()),
  onSidebarWebState: (
    cb: (state: {
      id: string;
      url: string;
      title: string;
      zoom: number;
      canBack: boolean;
      canForward: boolean;
      loading: boolean;
      error: string;
    }) => void
  ) =>
    on('sidebar-web:state', (state) =>
      cb(
        state as {
          id: string;
          url: string;
          title: string;
          zoom: number;
          canBack: boolean;
          canForward: boolean;
          loading: boolean;
          error: string;
        }
      )
    ),
  sidebarWebBounds: (rect: LayoutRect) => ipcRenderer.send('sidebar-web:bounds', rect),
  sidebarWebVisible: (visible: boolean) => ipcRenderer.send('sidebar-web:visible', visible),
  clearSidebarWebData: () => ipcRenderer.invoke('sidebar-web:clear'),
  exitFullscreen: () => ipcRenderer.send('tabs:exit-fullscreen'),
  refreshView: () => ipcRenderer.send('tabs:refresh-view'),
  onTabs: (cb: (tabs: TabInfo[]) => void) => on<TabInfo[]>('tabs:changed', cb),
  setTabMuted: (id: string, muted: boolean) =>
    ipcRenderer.invoke('tab:set-muted', id, muted) as Promise<void>,
  sleepTab: (id: string) => ipcRenderer.invoke('tab:sleep', id) as Promise<boolean>,
  wakeTab: (id: string) => ipcRenderer.invoke('tab:wake', id) as Promise<boolean>,
  listClosedTabs: () => ipcRenderer.invoke('tabs:closed') as Promise<Array<{ url: string; title: string }>>,
  reopenClosedAt: (index: number) =>
    ipcRenderer.invoke('tabs:reopen-at', index) as Promise<string | null>,
  reopenClosedTab: () => ipcRenderer.invoke('tab:reopen-closed') as Promise<string | null>,

  listBrowseHistory: (query?: string, limit?: number) =>
    ipcRenderer.invoke('browse-history:list', query, limit) as Promise<Result<HistoryEntry[]>>,
  clearBrowseHistory: () =>
    ipcRenderer.invoke('browse-history:clear') as Promise<Result<{ removed: number }>>,
  deleteBrowseHistory: (id: number) =>
    ipcRenderer.invoke('browse-history:delete', id) as Promise<Result<{ removed: boolean }>>,
  deleteBrowseHistorySite: (url: string) =>
    ipcRenderer.invoke('browse-history:delete-site', url) as Promise<Result<{ removed: number }>>,
  clearBrowseHistoryRange: (since: number) =>
    ipcRenderer.invoke('browse-history:clear-range', since) as Promise<
      Result<{ removed: number }>
    >,

  listBookmarks: () => ipcRenderer.invoke('bookmarks:list') as Promise<Result<Bookmark[]>>,
  saveBookmark: (payload: { url: string; title?: string; favicon?: string | null; folder?: string }) =>
    ipcRenderer.invoke('bookmarks:save', payload) as Promise<Result<Bookmark>>,
  updateBookmark: (payload: { url: string; title?: string; folder?: string }) =>
    ipcRenderer.invoke('bookmarks:update', payload) as Promise<Result<{ updated: boolean }>>,
  listBookmarkFolders: () =>
    ipcRenderer.invoke('bookmark-folders:list') as Promise<Result<BookmarkFolder[]>>,
  createBookmarkFolder: (name: string) =>
    ipcRenderer.invoke('bookmark-folders:create', name) as Promise<Result<BookmarkFolder[]>>,
  renameBookmarkFolder: (from: string, to: string) =>
    ipcRenderer.invoke('bookmark-folders:rename', from, to) as Promise<Result<BookmarkFolder[]>>,
  deleteBookmarkFolder: (name: string) =>
    ipcRenderer.invoke('bookmark-folders:delete', name) as Promise<Result<BookmarkFolder[]>>,
  listReadingList: () =>
    ipcRenderer.invoke('reading-list:list') as Promise<Result<ReadingItem[]>>,
  addToReadingList: (payload: { url: string; title?: string; favicon?: string | null }) =>
    ipcRenderer.invoke('reading-list:add', payload) as Promise<Result<ReadingItem>>,
  removeReadingItem: (id: number) =>
    ipcRenderer.invoke('reading-list:remove', id) as Promise<Result<{ removed: boolean }>>,
  markReadingRead: (id: number, read: boolean) =>
    ipcRenderer.invoke('reading-list:mark', id, read) as Promise<Result<{ updated: boolean }>>,
  exportBookmarksHtml: (html: string) =>
    ipcRenderer.invoke('bookmarks:export-html', html) as Promise<
      Result<{ canceled: boolean; path?: string }>
    >,
  isBookmarked: (url: string) =>
    ipcRenderer.invoke('bookmarks:check', url) as Promise<Result<{ bookmarked: boolean }>>,
  removeBookmark: (url: string) =>
    ipcRenderer.invoke('bookmarks:remove', url) as Promise<Result<{ removed: boolean }>>,

  listDownloads: () => ipcRenderer.invoke('downloads:list') as Promise<Result<DownloadRecord[]>>,
  deleteDownload: (id: number) =>
    ipcRenderer.invoke('downloads:delete', id) as Promise<Result<{ removed: boolean }>>,
  clearDownloads: () =>
    ipcRenderer.invoke('downloads:clear') as Promise<Result<{ removed: number }>>,
  openDownload: (id: number) =>
    ipcRenderer.invoke('downloads:open', id) as Promise<Result<boolean>>,
  revealDownload: (id: number) =>
    ipcRenderer.invoke('downloads:reveal', id) as Promise<Result<boolean>>,
  controlDownload: (id: number, action: 'pause' | 'resume' | 'cancel') =>
    ipcRenderer.invoke('downloads:control', { id, action }) as Promise<Result<{ state: string }>>,
  bulkDownloads: (action: 'pause' | 'resume') =>
    ipcRenderer.invoke('downloads:bulk', action) as Promise<Result<{ changed: number }>>,
  revealDownloadsFolder: () =>
    ipcRenderer.invoke('downloads:reveal-folder') as Promise<Result<boolean>>,
  clearSiteData: (url: string) =>
    ipcRenderer.invoke('page:clear-site-data', url) as Promise<Result<{ origin: string }>>,
  clearBrowsingDataRange: (payload: {
    since?: number;
    history?: boolean;
    downloads?: boolean;
    cookies?: boolean;
    cache?: boolean;
  }) =>
    ipcRenderer.invoke('browser:clear-data-range', payload) as Promise<
      Result<{ history: number; downloads: number }>
    >,
  onDownloadsChanged: (cb: () => void) => on<null>('downloads:changed', () => cb()),
  onBookmarksChanged: (cb: () => void) => on<null>('bookmarks:changed', () => cb()),

  getPageInfo: (tabId?: string) =>
    ipcRenderer.invoke('page:info', tabId) as Promise<Result<PageInfo>>,
  getPageContext: () =>
    ipcRenderer.invoke('page:context') as Promise<Result<PageContextSummary>>,
  getPageDocument: () =>
    ipcRenderer.invoke('page:document') as Promise<Result<PageDocument>>,
  resolveCollection: (input: string) =>
    ipcRenderer.invoke('source:resolve-collection', input) as Promise<
      Result<CollectionResolveResult>
    >,
  getSubtitles: (expectSignature?: string, tabId?: string) =>
    ipcRenderer.invoke('page:subtitles', expectSignature, tabId) as Promise<Result<SubtitleBundle>>,
  savedSubtitles: (info: PageInfo) =>
    ipcRenderer.invoke('page:saved-subtitles', info) as Promise<Result<SubtitleTrack[]>>,
  readSelection: () =>
    ipcRenderer.invoke('page:selection') as Promise<
      Result<{ title: string; url: string; selection: string }>
    >,
  capturePage: () =>
    ipcRenderer.invoke('page:capture') as Promise<Result<{ dataUrl: string }>>,
  captureRegion: (mode?: 'chat' | 'transfer' | 'whiteboard') =>
    ipcRenderer.invoke('shot:capture-region', mode) as Promise<{
      action: 'image' | 'chat' | 'ocr' | 'copy' | 'transfer' | 'whiteboard';
      dataUrl: string;
      width: number;
      height: number;
      } | null>,
  pickScreenColor: () =>
    ipcRenderer.invoke('color:pick') as Promise<{
      action: 'color';
      color: string;
      dataUrl: string;
      width: number;
      height: number;
    } | null>,
  shotColor: (hex: string) =>
    ipcRenderer.invoke('color:pick-done', hex) as Promise<void>,
  shotInit: () =>
    ipcRenderer.invoke('shot:init') as Promise<{
      dataUrl: string;
      width: number;
      height: number;
      mode: 'chat' | 'transfer' | 'color' | 'whiteboard';
    } | null>,
  shotDone: (payload) => ipcRenderer.invoke('shot:done', payload) as Promise<void>,
  triggerSubtitleMenu: () =>
    ipcRenderer.invoke('page:trigger-subtitle') as Promise<Result<boolean>>,
  getTrackBody: (url: string) => ipcRenderer.invoke('page:track-body', url) as Promise<Result<TrackBody>>,
  getTime: () =>
    ipcRenderer.invoke('page:time') as Promise<Result<{ currentTime: number; duration: number }>>,
  seek: (time: number) => ipcRenderer.invoke('page:seek', time) as Promise<void>,

  ingestLibrary: (payload: LibraryIngestPayload) =>
    ipcRenderer.invoke('library:ingest', payload) as Promise<Result<LibraryIngestResult>>,
  listLibrary: (sort?: LibrarySort) =>
    ipcRenderer.invoke('library:list', sort) as Promise<Result<LibraryList>>,
  getLibraryItem: (id: number) =>
    ipcRenderer.invoke('library:get', id) as Promise<Result<LibraryDetail>>,
  getNote: (videoId: number) =>
    ipcRenderer.invoke('library:note', videoId) as Promise<Result<LibraryNote | null>>,
  saveNote: (videoId: number, content: string) =>
    ipcRenderer.invoke('library:note-save', { videoId, content }) as Promise<
      Result<LibraryNote | null>
    >,
  getNoteVersions: (videoId: number) =>
    ipcRenderer.invoke('library:note-versions', videoId) as Promise<Result<NoteVersionMeta[]>>,
  getNoteVersion: (id: number) =>
    ipcRenderer.invoke('library:note-version', id) as Promise<Result<NoteVersion | null>>,
  listTags: () => ipcRenderer.invoke('library:tags') as Promise<Result<LibraryTag[]>>,
  setLibraryTags: (videoId: number, tags: string[]) =>
    ipcRenderer.invoke('library:set-tags', { videoId, tags }) as Promise<
      Result<{ tags: string[] }>
    >,
  renameTag: (name: string, newName: string) =>
    ipcRenderer.invoke('library:tag-rename', { name, newName }) as Promise<
      Result<{ renamed: boolean }>
    >,
  deleteTag: (name: string) =>
    ipcRenderer.invoke('library:tag-delete', name) as Promise<Result<{ removed: boolean }>>,
  bulkTag: (videoIds: number[], name: string) =>
    ipcRenderer.invoke('library:bulk-tag', { videoIds, name }) as Promise<
      Result<{ linked: number }>
    >,
  bulkCollection: (videoIds: number[], name: string) =>
    ipcRenderer.invoke('library:bulk-collection', { videoIds, name }) as Promise<
      Result<{ linked: number }>
    >,
  bulkRemove: (videoIds: number[]) =>
    ipcRenderer.invoke('library:bulk-remove', { videoIds }) as Promise<
      Result<{ removed: number }>
    >,
  libraryDuplicates: () =>
    ipcRenderer.invoke('library:duplicates') as Promise<
      Result<LibraryDuplicateGroup[]>
    >,
  ingestLocalFile: (payload) =>
    ipcRenderer.invoke('library:ingest-file', payload) as Promise<
      Result<{ videoId: number; created: boolean }>
    >,
  importLocalMedia: () =>
    ipcRenderer.invoke('local:import') as Promise<
      Result<{ canceled: boolean; requestId?: string; filename?: string }>
    >,
  previewPodcast: (url: string) =>
    ipcRenderer.invoke('podcast:preview', url) as Promise<Result<PodcastFeed>>,
  importPodcast: (payload: {
    audioUrl: string;
    title: string;
    pageUrl?: string;
    duration?: number;
  }) => ipcRenderer.invoke('podcast:import', payload) as Promise<Result<{ requestId: string }>>,
  listTrash: () => ipcRenderer.invoke('trash:list') as Promise<Result<TrashItem[]>>,
  restoreTrash: (id: number) =>
    ipcRenderer.invoke('trash:restore', id) as Promise<Result<{ videoId: number }>>,
  deleteTrash: (id: number) =>
    ipcRenderer.invoke('trash:delete', id) as Promise<Result<{ removed: boolean }>>,
  clearTrash: () => ipcRenderer.invoke('trash:clear') as Promise<Result<{ removed: number }>>,
  vacuumLibrary: () =>
    ipcRenderer.invoke('library:vacuum') as Promise<Result<{ before: number; after: number }>>,
  listCollections: () =>
    ipcRenderer.invoke('library:collections') as Promise<Result<LibraryCollection[]>>,
  createCollection: (name: string) =>
    ipcRenderer.invoke('library:collection-create', name) as Promise<
      Result<LibraryCollection>
    >,
  addToCollection: (videoId: number, name: string) =>
    ipcRenderer.invoke('library:collection-add', { videoId, name }) as Promise<
      Result<{ collections: string[] }>
    >,
  removeFromCollection: (videoId: number, name: string) =>
    ipcRenderer.invoke('library:collection-remove', { videoId, name }) as Promise<
      Result<{ collections: string[] }>
    >,
  renameCollection: (id: number, name: string) =>
    ipcRenderer.invoke('library:collection-rename', { id, name }) as Promise<
      Result<{ renamed: boolean }>
    >,
  deleteCollection: (id: number) =>
    ipcRenderer.invoke('library:collection-delete', id) as Promise<
      Result<{ removed: boolean }>
    >,
  getCollectionSummary: (collectionId: number) =>
    ipcRenderer.invoke('collection:summary', collectionId) as Promise<
      Result<CollectionSummary | null>
    >,
  getCollectionSummaryVersions: (collectionId: number) =>
    ipcRenderer.invoke('collection:summary-versions', collectionId) as Promise<
      Result<CollectionSummaryVersionMeta[]>
    >,
  getCollectionSummaryVersion: (id: number) =>
    ipcRenderer.invoke('collection:summary-version', id) as Promise<
      Result<CollectionSummaryVersion | null>
    >,
  restoreCollectionSummaryVersion: (id: number) =>
    ipcRenderer.invoke('collection:summary-restore', id) as Promise<
      Result<CollectionSummary>
    >,
  summarizeCollection: (collectionId: number) =>
    ipcRenderer.invoke('collection:summarize', collectionId) as Promise<
      Result<{ requestId: string }>
    >,
  onCollectionSummaryDone: (
    cb: (event: { collectionId: number; summary: CollectionSummary }) => void
  ) => on<{ collectionId: number; summary: CollectionSummary }>('collection:summary-done', cb),
  onCollectionSummaryError: (cb: (event: { collectionId: number; error: string }) => void) =>
    on<{ collectionId: number; error: string }>('collection:summary-error', cb),
  searchLibrary: (query: string) =>
    ipcRenderer.invoke('library:search', query) as Promise<Result<LibrarySearchResult>>,
  globalSearch: (query: string) =>
    ipcRenderer.invoke('search:global', query) as Promise<Result<GlobalSearchResult>>,
  onSearchRequest: (cb: () => void) => on<null>('app:search', () => cb()),
  onAskSelectionRequest: (cb: () => void) => on<null>('app:ask-selection', () => cb()),
  onSelectionAction: (cb: (payload: { action: string; text: string }) => void) =>
    on<{ action: string; text: string }>('app:selection-action', cb),
  onTabSearchRequest: (cb: () => void) => on<null>('app:tab-search', () => cb()),
  onOpenHubRequest: (cb: (section: 'history' | 'bookmarks' | 'reading' | 'downloads' | 'tabs') => void) =>
    on<'history' | 'bookmarks' | 'reading' | 'downloads' | 'tabs'>('app:open-hub', (section) => cb(section)),
  onOpenSidebarPageRequest: (cb: (pageId: string) => void) =>
    on<string>('app:open-sidebar-page', (pageId) => cb(pageId)),
  onBookmarkRequest: (cb: () => void) => on<null>('app:bookmark', () => cb()),
  onReaderRequest: (cb: () => void) => on<null>('app:reader', () => cb()),
  onTasksRequest: (cb: () => void) => on<null>('app:tasks', () => cb()),
  removeLibrary: (id: number) =>
    ipcRenderer.invoke('library:remove', id) as Promise<Result<{ removed: boolean }>>,
  savePageSummary: (payload: { title: string; url: string; content: string; model?: string }) =>
    ipcRenderer.invoke('library:save-page-summary', payload) as Promise<
      Result<{ videoId: number; created: boolean }>
    >,
  openLibrarySource: (id: number, startMs = 0) =>
    ipcRenderer.invoke('library:open-source', { id, startMs }) as Promise<Result<boolean>>,
  onLibraryChanged: (cb: () => void) => on<null>('library:changed', () => cb()),

  getSettings: () => ipcRenderer.invoke('settings:get') as Promise<Result<SettingsSnapshot>>,
  getDiagnostics: () => ipcRenderer.invoke('diagnostics:get') as Promise<Result<DiagnosticsInfo>>,
  exportDiagnostics: () =>
    ipcRenderer.invoke('diagnostics:export') as Promise<
      Result<{ canceled: boolean; path?: string }>
    >,
  clearSitePermissions: () =>
    ipcRenderer.invoke('permissions:clear') as Promise<Result<{ removed: number }>>,
  listSitePermissions: () =>
    ipcRenderer.invoke('permissions:list') as Promise<
      Result<Array<{ origin: string; permission: string; decision: 'allow' | 'deny' }>>
    >,
  revokeSitePermission: (origin: string, permission: string) =>
    ipcRenderer.invoke('permissions:revoke', { origin, permission }) as Promise<
      Result<{ removed: boolean }>
    >,
  beginSidebarDrag: () =>
    ipcRenderer.invoke('browser:begin-drag') as Promise<Result<string | null>>,
  endSidebarDrag: () => ipcRenderer.invoke('browser:end-drag') as Promise<void>,
  setBrowserVisible: (visible: boolean) =>
    ipcRenderer.invoke('browser:set-visible', visible) as Promise<void>,
  setTabsLayout: (patch: { width?: number; collapsed?: boolean }) =>
    ipcRenderer.invoke('settings:tabs-layout', patch) as Promise<Result<SettingsSnapshot>>,
  setSidebarLayout: (patch: {
    width?: number;
    position?: 'left' | 'right';
    collapsed?: boolean;
  }) =>
    ipcRenderer.invoke('settings:sidebar-layout', patch) as Promise<Result<SettingsSnapshot>>,
  setSidebarWidth: (width: number) =>
    ipcRenderer.invoke('settings:sidebar-width', width) as Promise<Result<SettingsSnapshot>>,
  saveSettings: (next: AppSettings) =>
    ipcRenderer.invoke('settings:set', next) as Promise<Result<SettingsSnapshot>>,
  usageSummary: (days?: number) =>
    ipcRenderer.invoke('usage:summary', days) as Promise<Result<UsageSummary>>,
  usageEvents: (limit?: number, day?: string, days?: number) =>
    ipcRenderer.invoke('usage:events', limit, day, days) as Promise<Result<UsageEvent[]>>,
  clearUsage: () => ipcRenderer.invoke('usage:clear') as Promise<Result<{ removed: number }>>,
  exportUsage: () =>
    ipcRenderer.invoke('usage:export') as Promise<Result<{ canceled: boolean; path?: string }>>,
  ocrRecognize: (payload: { dataUrl?: string; path?: string; lang?: string }) =>
    ipcRenderer.invoke('ocr:recognize', payload) as Promise<
      Result<{ text: string; ms: number; engine?: 'system' | 'paddle' }>
    >,
  ocrStatus: () =>
    ipcRenderer.invoke('ocr:status') as Promise<Result<{ available: boolean }>>,
  kbStatus: () => ipcRenderer.invoke('kb:status') as Promise<Result<KbStatus>>,
  kbIndex: () => ipcRenderer.invoke('kb:index') as Promise<Result<KbStatus>>,
  kbDocuments: () => ipcRenderer.invoke('kb:documents') as Promise<Result<KbDocument[]>>,
  kbChunks: (videoId: number) =>
    ipcRenderer.invoke('kb:chunks', videoId) as Promise<Result<KbChunk[]>>,
  kbStatusSet: (videoId: number, status: KbLearningStatus) =>
    ipcRenderer.invoke('kb:status-set', { videoId, status }) as Promise<Result<KbLearningStatus>>,
  kbCollectionVideos: (collectionId: number) =>
    ipcRenderer.invoke('kb:collection-videos', collectionId) as Promise<Result<number[]>>,
  kbExport: (format: 'markdown' | 'json') =>
    ipcRenderer.invoke('kb:export', format) as Promise<Result<string | null>>,
  webMetrics: () =>
    ipcRenderer.invoke('web:metrics') as Promise<Result<WebSearchDiagnostics>>,
  webMetricsClear: () => ipcRenderer.invoke('web:metrics-clear') as Promise<Result<number>>,
  webCacheClear: () => ipcRenderer.invoke('web:cache-clear') as Promise<Result<number>>,
  kbHistory: (payload?: { videoId?: number; limit?: number }) =>
    ipcRenderer.invoke('kb:history', payload) as Promise<Result<KbQaEntry[]>>,
  kbCards: (payload?: { dueOnly?: boolean; videoId?: number; limit?: number }) =>
    ipcRenderer.invoke('kb:cards', payload) as Promise<Result<KbCard[]>>,
  kbCardAdd: (payload: { videoId?: number; front: string; back: string }) =>
    ipcRenderer.invoke('kb:card-add', payload) as Promise<Result<KbCard>>,
  kbCardReview: (id: number, grade: 'again' | 'hard' | 'good') =>
    ipcRenderer.invoke('kb:card-review', { id, grade }) as Promise<Result<KbCard>>,
  kbCardDelete: (id: number) =>
    ipcRenderer.invoke('kb:card-delete', id) as Promise<Result<boolean>>,
  kbSearch: (question: string, scope?: { videoId?: number; collectionId?: number }) =>
    ipcRenderer.invoke('kb:search', { question, ...scope }) as Promise<Result<KbHit[]>>,
  kbAsk: (question: string, scope?: { videoId?: number; collectionId?: number }) =>
    ipcRenderer.invoke('kb:ask', { question, ...scope }) as Promise<
      Result<{ text: string; hits: KbHit[] }>
    >,
  onKbProgress: (cb: (progress: KbProgress) => void) => on<KbProgress>('kb:progress', cb),
  pickConvertFiles: () =>
    ipcRenderer.invoke('convert:pick') as Promise<Result<string[]>>,
  runConvert: (paths: string[], target: string) =>
    ipcRenderer.invoke('convert:run', { paths, target }) as Promise<Result<{ requestId: string }>>,
  cancelConvert: (requestId: string) => {
    void ipcRenderer.invoke('convert:cancel', requestId);
  },
  revealConverted: (file: string) => {
    void ipcRenderer.invoke('convert:reveal', file);
  },
  onConvertProgress: (
    cb: (event: {
      requestId: string;
      file: string;
      index: number;
      total: number;
      percent: number;
      message: string;
    }) => void
  ) => on('convert:progress', cb),
  onConvertDone: (cb: (event: { requestId: string; files: ConvertTargetResult[] }) => void) =>
    on('convert:done', cb),
  onConvertError: (cb: (event: { requestId: string; error: string }) => void) =>
    on('convert:error', cb),
  ttsSpeak: (payload: { text: string; override?: TtsSettings }) =>
    ipcRenderer.invoke('tts:speak', payload) as Promise<
      Result<{ dataUrl: string; mime: string; engine: 'edge' | 'sapi' | 'openai'; ms: number }>
    >,
  ttsVoices: () =>
    ipcRenderer.invoke('tts:voices') as Promise<
      Result<{ edge: Array<{ id: string; label: string }>; sapi: string[] }>
    >,
  imageGenerate: (prompt: string) =>
    ipcRenderer.invoke('image:generate', prompt) as Promise<
      Result<{ dataUrl: string; mime: string; ms: number; provider: string }>
    >,
  onDictationStart: (cb: () => void) => on<void>('dictation:start', cb),
  onDictationStop: (cb: () => void) => on<void>('dictation:stop', cb),
  dictationFinish: (payload: { text: string; error?: string }) =>
    ipcRenderer.send('dictation:finish', payload),
  finishWizard: () =>
    ipcRenderer.invoke('settings:wizard', true) as Promise<Result<SettingsSnapshot>>,
  setWizardVisible: (visible: boolean) =>
    ipcRenderer.invoke('settings:wizard', !visible) as Promise<Result<SettingsSnapshot>>,
  popupMenu: (items: unknown) => ipcRenderer.invoke('ui:popup-menu', items),
  requestClose: () => ipcRenderer.invoke('app:close-window') as Promise<void>,
  onCloseRequest: (cb: () => void) => on<void>('app:close-request', cb),
  onCloseCancel: (cb: () => void) => on<void>('app:close-cancel', cb),
  closeShown: () => ipcRenderer.send('app:close-shown'),
  closeDecision: (choice: 'tray' | 'quit' | 'cancel', remember: boolean) =>
    ipcRenderer.send('app:close-decision', { choice, remember }),
  startWeather: (city: string, force?: boolean) =>
    ipcRenderer.invoke('start:weather', city, force === true),
  startHotSearch: (force?: boolean) => ipcRenderer.invoke('start:hot', force === true),
  startSuggest: (query: string) => ipcRenderer.invoke('start:suggest', query),
  startLocate: () => ipcRenderer.invoke('start:locate'),
  startBingWallpaper: () => ipcRenderer.invoke('start:bing-wallpaper'),
  startBingGallery: () => ipcRenderer.invoke('start:bing-gallery'),
  startGallery: (source: 'bing' | 'gradient' | 'picsum' | 'wallhaven') =>
    ipcRenderer.invoke('start:gallery', source),
  startSync: (action: 'push' | 'pull' | 'status', payload?: unknown) =>
    ipcRenderer.invoke('start:sync', action, payload),
  setDefaultModel: (platformId: string, model: string) =>
    ipcRenderer.invoke('ai:set-default-model', { platformId, model }) as Promise<
      Result<{ platformId: string; model: string }>
    >,
  testFetchPage: (payload: { url: string; platform?: SearchPlatform }) =>
    ipcRenderer.invoke('search:test-fetch', payload) as Promise<
      Result<{ url: string; title: string; chars: number; preview: string }>
    >,
  searchClearCache: () =>
    ipcRenderer.invoke('search:clear-cache') as Promise<Result<boolean>>,
  pickDownloadDir: () =>
    ipcRenderer.invoke('download:pick-dir') as Promise<Result<string | null>>,
  startProbeSite: (url: string) =>
    ipcRenderer.invoke('start:probe-site', url) as Promise<Result<SiteMeta>>,
  startAddShortcut: (input: { url: string; title?: string }) =>
    ipcRenderer.invoke('start:add-shortcut', input),
  chooseSyncFolder: () => ipcRenderer.invoke('sync:choose'),
  syncStatus: (folder: string) => ipcRenderer.invoke('sync:status', folder),
  syncPush: (folder: string) => ipcRenderer.invoke('sync:push', folder),
  syncPull: (folder: string) => ipcRenderer.invoke('sync:pull', folder),
  exportSettings: () =>
    ipcRenderer.invoke('settings:export') as Promise<Result<{ canceled: boolean; path?: string }>>,
  importSettings: () =>
    ipcRenderer.invoke('settings:import') as Promise<
      Result<{ canceled: boolean; snapshot?: SettingsSnapshot }>
    >,
  onSettingsChanged: (cb: (snapshot: SettingsSnapshot) => void) =>
    on<SettingsSnapshot>('settings:changed', cb),
  onTrayAction: (cb: (action: string) => void) => on<string>('tray:action', cb),
  onWebContextAction: (
    cb: (event: { action: string; text: string; url: string; title?: string }) => void
  ) => on<{ action: string; text: string; url: string; title?: string }>('web:context-action', cb),
  testSearch: (query: string, override?: unknown) =>
    ipcRenderer.invoke('search:test', query, override) as Promise<Result<WebReference[]>>,
  exportRuleGroup: (group: CorrectionRuleGroup) =>
    ipcRenderer.invoke('rules:export', group) as Promise<
      Result<{ canceled: boolean; path?: string }>
    >,
  importRuleGroups: () =>
    ipcRenderer.invoke('rules:import') as Promise<Result<CorrectionRuleGroup[]>>,
  previewCorrection: (text: string, settings?: AppSettings) =>
    ipcRenderer.invoke('correction:preview', text, settings) as Promise<Result<string>>,
  probePlatformModels: (kind: 'ai' | 'asr', platform: AiPlatform | AsrPlatform) =>
    ipcRenderer.invoke('platform:models', { kind, platform }) as Promise<
      Result<{ models: string[]; url: string }>
    >,
  testPlatform: (
    kind: 'ai' | 'asr' | 'search',
    platform: AiPlatform | AsrPlatform | SearchPlatform
  ) =>
    ipcRenderer.invoke('platform:test', { kind, platform }) as Promise<
      Result<{ ok: boolean; ms: number; sample: string }>
    >,
  openDataDir: () => ipcRenderer.invoke('settings:open-data') as Promise<void>,
  defaultBrowserStatus: () =>
    ipcRenderer.invoke('browser:default-status') as Promise<Result<DefaultBrowserStatus>>,
  setDefaultBrowser: () =>
    ipcRenderer.invoke('browser:set-default') as Promise<
      Result<{ status: DefaultBrowserStatus; settingsOpened: boolean }>
    >,
  openDefaultApps: () =>
    ipcRenderer.invoke('browser:open-default-apps') as Promise<
      Result<{ opened: boolean; registered: boolean }>
    >,
  pickFile: (options?: { title?: string; filters?: Array<{ name: string; extensions: string[] }> }) =>
    ipcRenderer.invoke('dialog:pick-file', options) as Promise<Result<string | null>>,
  openExternal: (url: string) => ipcRenderer.invoke('system:open-external', url) as Promise<void>,
  openTransferWindow: () =>
    ipcRenderer.invoke('transfer:open-window') as Promise<Result<boolean>>,
  openToolboxWindow: () => ipcRenderer.invoke('toolbox:open') as Promise<Result<boolean>>,
  companionOpen: () => ipcRenderer.invoke('companion:open') as Promise<Result<boolean>>,
  companionOpenAgenda: () =>
    ipcRenderer.invoke('companion:open-agenda') as Promise<Result<boolean>>,
  companionClose: () => ipcRenderer.invoke('companion:close') as Promise<Result<boolean>>,
  onPetDock: (cb: (state: { enabled: boolean; offset: { x: number; y: number } }) => void) =>
    on<{ enabled: boolean; offset: { x: number; y: number } }>('pet:dock', cb),
  onPetDockOffset: (cb: (offset: { x: number; y: number }) => void) =>
    on<{ x: number; y: number }>('pet:dock-offset', cb),
  companionRestoreMain: () => ipcRenderer.invoke('companion:restore-main') as Promise<Result<boolean>>,
  onCompanionWebState: (cb: (state: { url: string; title: string; loading: boolean }) => void) =>
    on<{ url: string; title: string; loading: boolean }>('companion:web-state', cb),
  companionSetAlwaysOnTop: (enabled: boolean) =>
    ipcRenderer.invoke('companion:set-always-on-top', enabled) as Promise<Result<boolean>>,
  companionGetAlwaysOnTop: () =>
    ipcRenderer.invoke('companion:get-always-on-top') as Promise<Result<boolean>>,
  companionWebZoom: (action: 'in' | 'out' | 'reset') =>
    ipcRenderer.invoke('companion:web-zoom', action) as Promise<Result<number>>,
  companionWebZoomGet: () =>
    ipcRenderer.invoke('companion:web-zoom-get') as Promise<Result<number>>,
  companionWebBack: () =>
    ipcRenderer.invoke('companion:web-back') as Promise<Result<boolean>>,
  companionWebForward: () =>
    ipcRenderer.invoke('companion:web-forward') as Promise<Result<boolean>>,
  companionWebReload: () =>
    ipcRenderer.invoke('companion:web-reload') as Promise<Result<boolean>>,
  companionWebStop: () =>
    ipcRenderer.invoke('companion:web-stop') as Promise<Result<boolean>>,
  companionWebExternal: () =>
    ipcRenderer.invoke('companion:web-external') as Promise<Result<boolean>>,
  companionPageContext: (withText?: boolean) =>
    ipcRenderer.invoke('companion:page-context', withText === true) as Promise<
      Result<{ url: string; title: string; selection: string; text: string } | null>
    >,
  companionOpenUrl: (url: string) =>
    ipcRenderer.invoke('companion:open-url', url) as Promise<Result<boolean>>,
  companionOpenPage: (pageId: string) =>
    ipcRenderer.invoke('companion:open-page', pageId) as Promise<Result<boolean>>,
  companionClosePage: () =>
    ipcRenderer.invoke('companion:close-page') as Promise<Result<boolean>>,
  companionTabsState: () =>
    ipcRenderer.invoke('companion:tabs-state') as Promise<Result<CompanionTabsState>>,
  onCompanionTabs: (cb: (state: CompanionTabsState) => void) =>
    on<CompanionTabsState>('companion:tabs', cb),
  companionTabNew: (url?: string) =>
    ipcRenderer.invoke('companion:tab-new', url) as Promise<Result<boolean>>,
  companionTabClose: (id?: string) =>
    ipcRenderer.invoke('companion:tab-close', id) as Promise<Result<boolean>>,
  companionAddressMenu: () => ipcRenderer.invoke('companion:address-menu') as Promise<Result<boolean>>,
  companionDownloadsMenu: () => ipcRenderer.invoke('companion:downloads-menu') as Promise<Result<boolean>>,
  companionOpenSettings: () => ipcRenderer.invoke('companion:open-settings') as Promise<Result<boolean>>,
  companionOpenSidebarPage: (pageId: string) =>
    ipcRenderer.invoke('companion:open-sidebar-page', pageId) as Promise<Result<boolean>>,
  companionOpenObjectLink: (uri: string) =>
    ipcRenderer.invoke('companion:open-object-link', uri) as Promise<Result<boolean>>,
  onCompanionObjectLink: (cb: (uri: string) => void) =>
    on<string>('companion:open-object-link', (uri) => cb(uri)),
  companionMenu: () =>
    ipcRenderer.invoke('companion:menu') as Promise<Result<boolean>>,
  companionRateMenu: () =>
    ipcRenderer.invoke('companion:rate-menu') as Promise<Result<boolean>>,
  companionZoomMenu: () =>
    ipcRenderer.invoke('companion:zoom-menu') as Promise<Result<boolean>>,
  companionTabZoomValue: (value: number) =>
    ipcRenderer.invoke('companion:tab-zoom-value', value) as Promise<Result<number>>,
  companionWebTop: (value: number) => ipcRenderer.send('companion:web-top', value),
  companionTabReopen: () =>
    ipcRenderer.invoke('companion:tab-reopen') as Promise<Result<boolean>>,
  companionTabMove: (id: string, beforeId: string | null) =>
    ipcRenderer.invoke('companion:tab-move', id, beforeId) as Promise<Result<boolean>>,
  companionTabMute: (id?: string) =>
    ipcRenderer.invoke('companion:tab-mute', id) as Promise<Result<boolean>>,
  companionTabMenu: (id: string) =>
    ipcRenderer.invoke('companion:tab-menu', id) as Promise<Result<boolean>>,
  companionTabListMenu: () =>
    ipcRenderer.invoke('companion:tab-list-menu') as Promise<Result<boolean>>,
  companionFontMenu: () =>
    ipcRenderer.invoke('companion:font-menu') as Promise<Result<boolean>>,
  onCompanionFontScale: (cb: (value: number) => void) =>
    on<number>('companion:font-scale', (value) => cb(value)),
  companionWebMenu: () =>
    ipcRenderer.invoke('companion:web-menu') as Promise<Result<boolean>>,
  onCompanionWebAction: (cb: (action: string) => void) =>
    on<string>('companion:web-action', (action) => cb(action)),
  companionFind: (text: string, forward?: boolean) =>
    ipcRenderer.invoke('companion:find', text, forward) as Promise<Result<boolean>>,
  companionFindStop: () =>
    ipcRenderer.invoke('companion:find-stop') as Promise<Result<boolean>>,
  onCompanionFindOpen: (cb: () => void) => on<null>('companion:find-open', () => cb()),
  onCompanionChatPrefill: (cb: (text: string) => void) =>
    on<string>('companion:chat-prefill', (text) => cb(String(text || ''))),
  onCompanionFindResult: (cb: (result: { matches: number; active: number }) => void) =>
    on<{ matches: number; active: number }>('companion:find-result', cb),
  onCompanionFocusAddress: (cb: () => void) =>
    on<null>('companion:focus-address', () => cb()),
  companionTabActivate: (id: string) =>
    ipcRenderer.invoke('companion:tab-activate', id) as Promise<Result<boolean>>,
  companionTabDeactivate: () =>
    ipcRenderer.invoke('companion:tab-deactivate') as Promise<Result<boolean>>,
  companionTabNavigate: (action: 'back' | 'forward' | 'reload') =>
    ipcRenderer.invoke('companion:tab-navigate', action) as Promise<Result<boolean>>,
  companionTabRate: (rate: number) =>
    ipcRenderer.invoke('companion:tab-rate', rate) as Promise<Result<number>>,
  companionTabZoom: (action: 'in' | 'out' | 'reset') =>
    ipcRenderer.invoke('companion:tab-zoom', action) as Promise<Result<number>>,
  companionTabVisible: (visible: boolean) => ipcRenderer.send('companion:tab-visible', visible),
  companionDock: (edge?: 'left' | 'right' | 'top' | 'bottom') =>
    ipcRenderer.invoke('companion:dock', edge) as Promise<Result<boolean>>,
  companionUndock: () =>
    ipcRenderer.invoke('companion:undock') as Promise<Result<boolean>>,
  companionToggleDock: (edge?: 'left' | 'right' | 'top' | 'bottom') =>
    ipcRenderer.invoke('companion:toggle-dock', edge) as Promise<Result<boolean>>,
  companionActivity: () => ipcRenderer.send('companion:activity'),
  companionReady: () => ipcRenderer.send('companion:ready'),
  companionSendPage: (url: string) =>
    ipcRenderer.invoke('companion:send-page', url) as Promise<Result<boolean>>,
  companionOpenConversation: (id: number) =>
    ipcRenderer.invoke('companion:open-conversation', id) as Promise<Result<boolean>>,
  onCompanionOpenConversation: (cb: (id: number) => void) =>
    on<number>('companion:open-conversation', cb),
  onCompanionShowWeb: (cb: () => void) => on<null>('companion:show-web', () => cb()),
  agendaList: () => ipcRenderer.invoke('agenda:list') as Promise<Result<AgendaItem[]>>,
  agendaCreate: (input: AgendaInput) =>
    ipcRenderer.invoke('agenda:create', input) as Promise<Result<AgendaItem>>,
  agendaUpdate: (id: number, patch: AgendaPatch) =>
    ipcRenderer.invoke('agenda:update', id, patch) as Promise<Result<AgendaItem>>,
  agendaRemove: (id: number) =>
    ipcRenderer.invoke('agenda:remove', id) as Promise<Result<boolean>>,
  agendaClearCompleted: (kind: AgendaKind) =>
    ipcRenderer.invoke('agenda:clear-completed', kind) as Promise<Result<number>>,
  agendaStats: () => ipcRenderer.invoke('agenda:stats') as Promise<Result<AgendaStats>>,
  agendaAiParse: (text: string) =>
    ipcRenderer.invoke('agenda:ai-parse', text) as Promise<Result<AgendaInput>>,
  diagramAi: (input: { kind: 'flowchart' | 'mindmap'; prompt: string; action?: 'generate' | 'modify'; source?: string }) =>
    ipcRenderer.invoke('diagram:ai', input) as Promise<Result<{ source: string; kind: 'flowchart' | 'mindmap' }>>,
  agendaSubtaskAdd: (taskId: number, title: string, parentId?: number | null) =>
    ipcRenderer.invoke('agenda:subtask-add', taskId, title, parentId) as Promise<Result<AgendaSubtask>>,
  agendaSubtaskUpdate: (id: number, patch: { title?: string; done?: boolean }) =>
    ipcRenderer.invoke('agenda:subtask-update', id, patch) as Promise<Result<AgendaSubtask>>,
  agendaSubtaskRemove: (id: number) =>
    ipcRenderer.invoke('agenda:subtask-remove', id) as Promise<Result<boolean>>,
  memoList: () => ipcRenderer.invoke('memo:list') as Promise<Result<MemoItem[]>>,
  memoCreate: (input?: MemoInput) =>
    ipcRenderer.invoke('memo:create', input) as Promise<Result<MemoItem>>,
  memoUpdate: (id: number, patch: MemoPatch) =>
    ipcRenderer.invoke('memo:update', id, patch) as Promise<Result<MemoItem>>,
  memoRemove: (id: number) =>
    ipcRenderer.invoke('memo:remove', id) as Promise<Result<boolean>>,
  memoAddImage: (dataBase64: string) =>
    ipcRenderer.invoke('memo:add-image', dataBase64) as Promise<Result<MemoImageResult>>,
  memoAddFile: (dataBase64: string, name: string) =>
    ipcRenderer.invoke('memo:add-file', dataBase64, name) as Promise<Result<MemoFileResult>>,
  memoAddImageFile: (file: File) => {
    const path = (() => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    })();
    if (!path) return Promise.resolve({ ok: false, error: '无法读取本地文件路径' } as Result<MemoImageResult>);
    return ipcRenderer.invoke('memo:add-image-path', path) as Promise<Result<MemoImageResult>>;
  },
  memoAddFileFile: (file: File, name: string) => {
    const path = (() => {
      try {
        return webUtils.getPathForFile(file);
      } catch {
        return '';
      }
    })();
    if (!path) return Promise.resolve({ ok: false, error: '无法读取本地文件路径' } as Result<MemoFileResult>);
    return ipcRenderer.invoke('memo:add-file-path', path, name) as Promise<Result<MemoFileResult>>;
  },
  memoOpenAsset: (url: string) =>
    ipcRenderer.invoke('memo:open-asset', url) as Promise<Result<boolean>>,
  noteWebOpen: (url: string) =>
    ipcRenderer.invoke('note-web:open', url) as Promise<Result<NoteWebState>>,
  noteWebBounds: (rect: LayoutRect) => ipcRenderer.send('note-web:bounds', rect),
  noteWebVisible: (visible: boolean) => ipcRenderer.send('note-web:visible', visible),
  noteWebHide: () => ipcRenderer.send('note-web:hide'),
  noteWebBack: () => ipcRenderer.invoke('note-web:back') as Promise<Result<boolean>>,
  noteWebForward: () => ipcRenderer.invoke('note-web:forward') as Promise<Result<boolean>>,
  noteWebReload: () => ipcRenderer.invoke('note-web:reload') as Promise<Result<boolean>>,
  noteWebStop: () => ipcRenderer.invoke('note-web:stop') as Promise<Result<boolean>>,
  noteWebExternal: () => ipcRenderer.invoke('note-web:external') as Promise<Result<boolean>>,
  noteWebState: () => ipcRenderer.invoke('note-web:state') as Promise<Result<NoteWebState>>,
  onNoteWebState: (cb: (state: NoteWebState) => void) =>
    on<NoteWebState>('note-web:state', (state) => cb(state)),
  islandSetExpanded: (expanded: boolean) =>
    ipcRenderer.invoke('island:set-expanded', expanded) as Promise<Result<boolean>>,
  islandOpenView: (kind: 'task' | 'countdown' | 'focus') =>
    ipcRenderer.invoke('island:open-view', kind) as Promise<Result<boolean>>,
  focusState: () => ipcRenderer.invoke('focus:state') as Promise<Result<FocusState>>,
  focusStart: () => ipcRenderer.invoke('focus:start') as Promise<Result<FocusState>>,
  focusPause: () => ipcRenderer.invoke('focus:pause') as Promise<Result<FocusState>>,
  focusReset: () => ipcRenderer.invoke('focus:reset') as Promise<Result<FocusState>>,
  focusSkip: () => ipcRenderer.invoke('focus:skip') as Promise<Result<FocusState>>,
  focusSetMode: (mode: FocusMode) =>
    ipcRenderer.invoke('focus:set-mode', mode) as Promise<Result<FocusState>>,
  focusSetTimer: (minutes: number) =>
    ipcRenderer.invoke('focus:set-timer', minutes) as Promise<Result<FocusState>>,
  focusSetPhases: (work: number, short: number, long: number) =>
    ipcRenderer.invoke('focus:set-phases', work, short, long) as Promise<Result<FocusState>>,
  onCompanionShowAgenda: (cb: (mode?: 'task' | 'countdown') => void) =>
    on<'task' | 'countdown' | null>('companion:show-agenda', (mode) => cb(mode === 'countdown' ? 'countdown' : 'task')),
  onCompanionShowFocus: (cb: () => void) => on<null>('companion:show-focus', () => cb()),
  onCompanionShowView: (cb: (view: CompanionViewId) => void) =>
    on<CompanionViewId>('companion:show-view', (view) => cb(view)),
  onAgendaReminderSound: (cb: () => void) =>
    on<null>('agenda:reminder-sound', () => cb()),
  companionDockState: () =>
    ipcRenderer.invoke('companion:dock-state') as Promise<
      Result<{ docked: boolean; hidden: boolean; edge: 'left' | 'right' | 'top' | 'bottom' }>
    >,
  onCompanionDockState: (
    cb: (state: {
      docked: boolean;
      hidden: boolean;
      edge: 'left' | 'right' | 'top' | 'bottom';
    }) => void
  ) =>
    on<{ docked: boolean; hidden: boolean; edge: 'left' | 'right' | 'top' | 'bottom' }>(
      'companion:dock-state',
      cb
    ),
  openInWindow: (url: string) =>
    ipcRenderer.invoke('window:open-url', url) as Promise<Result<boolean>>,
  backupData: (options?: { includeAssets?: boolean }) =>
    ipcRenderer.invoke('data:backup', options) as Promise<
      Result<{ canceled: boolean; path?: string }>
    >,
  restoreData: () =>
    ipcRenderer.invoke('data:restore') as Promise<
      Result<{ canceled: boolean; restored?: boolean }>
    >,
  changeDataDir: () =>
    ipcRenderer.invoke('data:change-dir') as Promise<
      Result<{ canceled: boolean; target?: string; failed?: number }>
    >,
  getBridgeStatus: () =>
    ipcRenderer.invoke('bridge:status') as Promise<Result<BridgeStatus>>,
  installExtension: () =>
    ipcRenderer.invoke('bridge:install-extension') as Promise<
      Result<{ path: string; browser: string; opened: boolean }>
    >,
  writeClipboardImage: (dataUrl: string) =>
    ipcRenderer.invoke('clipboard:write-image', dataUrl) as Promise<{
      ok: boolean;
      error?: string;
    }>,
  writeClipboard: (text: string) =>
    ipcRenderer.invoke('clipboard:write', text) as Promise<void>,

  getUpdateStatus: () =>
    ipcRenderer.invoke('update:status') as Promise<Result<UpdateStatus>>,
  checkForUpdates: () =>
    ipcRenderer.invoke('update:check') as Promise<Result<UpdateStatus>>,
  downloadUpdate: () =>
    ipcRenderer.invoke('update:download') as Promise<Result<UpdateStatus>>,
  installUpdate: () => ipcRenderer.invoke('update:install') as Promise<void>,
  skipUpdate: (version: string) =>
    ipcRenderer.invoke('update:skip', version) as Promise<Result<UpdateStatus>>,
  openReleasesPage: () => ipcRenderer.invoke('update:open-releases') as Promise<void>,
  onUpdateStatus: (cb: (status: UpdateStatus) => void) => on<UpdateStatus>('update:status', cb),

  summarize: (payload: SummarizeRequest) =>
    ipcRenderer.invoke('ai:summarize', payload) as Promise<Result<{ requestId: string }>>,
  cancelSummary: (requestId: string) =>
    ipcRenderer.invoke('ai:cancel', requestId) as Promise<void>,
  getSummary: (ref: SummaryRef) =>
    ipcRenderer.invoke('library:get-summary', ref) as Promise<Result<StoredSummary | null>>,
  getSummaryVersions: (videoId: number) =>
    ipcRenderer.invoke('library:summary-versions', videoId) as Promise<
      Result<SummaryVersionMeta[]>
    >,
  getSummaryVersion: (id: number) =>
    ipcRenderer.invoke('library:summary-version', id) as Promise<Result<SummaryVersion | null>>,
  restoreSummaryVersion: (id: number) =>
    ipcRenderer.invoke('library:restore-version', id) as Promise<Result<StoredSummary>>,
  onAiDelta: (cb: (event: AiDeltaEvent) => void) => on<AiDeltaEvent>('ai:delta', cb),
  onAiDone: (cb: (event: AiDoneEvent) => void) => on<AiDoneEvent>('ai:done', cb),
  onAiError: (cb: (event: AiErrorEvent) => void) => on<AiErrorEvent>('ai:error', cb),
  onAiStatus: (cb: (event: AiStatusEvent) => void) => on<AiStatusEvent>('ai:status', cb),
  onAiReasoning: (cb: (event: AiReasoningEvent) => void) =>
    on<AiReasoningEvent>('ai:reasoning', cb),

  chat: (payload: ChatRequest) =>
    ipcRenderer.invoke('chat:send', payload) as Promise<Result<{ requestId: string }>>,
  chatCompare: (payload: {
    info: PageInfo;
    lines: SubtitleLine[];
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    platformIds?: string[];
    targets?: Array<{ platformId: string; model?: string }>;
    includePage?: boolean;
  }) =>
    ipcRenderer.invoke('chat:compare', payload) as Promise<Result<ChatCompareResult[]>>,
  cancelChat: (requestId: string) =>
    ipcRenderer.invoke('chat:cancel', requestId) as Promise<void>,
  onChatDelta: (cb: (event: ChatDeltaEvent) => void) => on<ChatDeltaEvent>('chat:delta', cb),
  onChatDone: (cb: (event: ChatDoneEvent) => void) => on<ChatDoneEvent>('chat:done', cb),
  onChatError: (cb: (event: ChatErrorEvent) => void) => on<ChatErrorEvent>('chat:error', cb),
  onChatStatus: (cb: (event: ChatStatusEvent) => void) => on<ChatStatusEvent>('chat:status', cb),
  onChatTool: (cb: (event: ChatToolEvent) => void) => on<ChatToolEvent>('chat:tool', cb),
  onChatApproval: (cb: (event: ChatApprovalEvent) => void) =>
    on<ChatApprovalEvent>('chat:approval', cb),
  chatApprove: (approvalId: string, allow: boolean) =>
    ipcRenderer.invoke('chat:approve', { approvalId, allow }) as Promise<Result<boolean>>,
  chatHistoryList: (limit?: number) =>
    ipcRenderer.invoke('chat:history-list', limit) as Promise<Result<ChatConversation[]>>,
  chatHistoryLatest: (videoKey: string) =>
    ipcRenderer.invoke('chat:history-latest', videoKey) as Promise<Result<ChatConversation | null>>,
  chatHistoryCreate: (input: {
    title?: string;
    videoKey?: string;
    videoTitle?: string;
    profileId?: string;
    platformId?: string;
    model?: string;
  }) => ipcRenderer.invoke('chat:history-create', input) as Promise<Result<ChatConversation>>,
  chatHistorySetModel: (id: number, platformId: string, model: string) =>
    ipcRenderer.invoke('chat:history-set-model', { id, platformId, model }) as Promise<
      Result<boolean>
    >,
  chatHistoryMessages: (id: number) =>
    ipcRenderer.invoke('chat:history-messages', id) as Promise<Result<StoredChatMessage[]>>,
  chatHistoryAppend: (
    conversationId: number,
    message: {
      role: 'user' | 'assistant';
      content: string;
      reasoning?: string;
      model?: string;
      images?: string[];
      sources?: WebReference[];
      webEngine?: string;
      webNotice?: string;
      compare?: ChatCompareResult[];
      tools?: ChatToolRecord[];
      attachments?: ChatAttachment[];
    }
  ) =>
    ipcRenderer.invoke('chat:history-append', { conversationId, message }) as Promise<
      Result<StoredChatMessage>
    >,
  chatHistoryRename: (id: number, title: string) =>
    ipcRenderer.invoke('chat:history-rename', { id, title }) as Promise<Result<boolean>>,
  chatHistoryProfile: (conversationId: number, profileId: string) =>
    ipcRenderer.invoke('chat:history-profile', { conversationId, profileId }) as Promise<
      Result<boolean>
    >,
  chatHistoryBranch: (conversationId: number, keep: number) =>
    ipcRenderer.invoke('chat:history-branch', { conversationId, keep }) as Promise<
      Result<ChatConversation | null>
    >,
  chatHistoryTruncate: (conversationId: number, keep: number) =>
    ipcRenderer.invoke('chat:history-truncate', { conversationId, keep }) as Promise<
      Result<boolean>
    >,
  chatHistoryDelete: (id: number) =>
    ipcRenderer.invoke('chat:history-delete', id) as Promise<Result<boolean>>,
  chatHistoryClear: (videoKey?: string) =>
    ipcRenderer.invoke('chat:history-clear', videoKey) as Promise<Result<number>>,
  chatHistoryExport: (id: number) =>
    ipcRenderer.invoke('chat:history-export', id) as Promise<
      Result<{ canceled: boolean; path?: string }>
    >,
  chatMessageFavorite: (messageId: number, favorite: boolean) =>
    ipcRenderer.invoke('chat:message-favorite', { messageId, favorite }) as Promise<
      Result<boolean>
    >,
  chatFavorites: (limit?: number) =>
    ipcRenderer.invoke('chat:favorites', limit) as Promise<Result<FavoriteChatMessage[]>>,
  chatMessageSearch: (query: string, limit?: number) =>
    ipcRenderer.invoke('chat:message-search', { query, limit }) as Promise<
      Result<ChatMessageSearchHit[]>
    >,
  chatUsageSummary: () =>
    ipcRenderer.invoke('chat:usage-summary') as Promise<Result<ConversationUsageSummary[]>>,
  chatCompressionSummary: (conversationId: number) =>
    ipcRenderer.invoke('chat:compression-summary', conversationId) as Promise<
      Result<ChatCompressionSummary | null>
    >,
  clearChatCompression: (conversationId: number) =>
    ipcRenderer.invoke('chat:compression-clear', conversationId) as Promise<Result<boolean>>,

  transcribe: (requestId: string) =>
    ipcRenderer.invoke('asr:transcribe', { requestId }) as Promise<Result<{ requestId: string }>>,
  cancelTranscribe: (requestId: string) =>
    ipcRenderer.invoke('asr:cancel', requestId) as Promise<void>,
  onAsrProgress: (cb: (event: AsrProgressEvent) => void) => on<AsrProgressEvent>('asr:progress', cb),
  onAsrDone: (cb: (event: AsrDoneEvent) => void) => on<AsrDoneEvent>('asr:done', cb),
  onAsrError: (cb: (event: AsrErrorEvent) => void) => on<AsrErrorEvent>('asr:error', cb),
  localAsrStatus: () =>
    ipcRenderer.invoke('asr:local-status') as Promise<Result<AsrLocalStatus>>,
  downloadAsrModel: (id: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo') =>
    ipcRenderer.invoke('asr:download-model', id) as Promise<Result<{ path: string }>>,
  downloadAsrBinary: (variant: 'cpu' | 'vulkan' | 'cuda118' | 'cuda124' = 'cpu') =>
    ipcRenderer.invoke('asr:download-binary', variant) as Promise<Result<{ path: string }>>,
  detectGpu: () =>
    ipcRenderer.invoke('asr:gpu-info') as Promise<Result<{ names: string[] }>>,
  cancelAsrDownload: (key: string) => ipcRenderer.send('asr:cancel-download', key),
  deleteAsrModel: (id: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo') =>
    ipcRenderer.invoke('asr:delete-model', id) as Promise<
      Result<{ removed: boolean; status: AsrLocalStatus }>
    >,
  deleteAsrBinary: (variant: 'cpu' | 'vulkan' | 'cuda118' | 'cuda124') =>
    ipcRenderer.invoke('asr:delete-binary', variant) as Promise<
      Result<{ removed: boolean; status: AsrLocalStatus }>
    >,
  onAsrDownloadProgress: (cb: (event: AsrDownloadProgress) => void) =>
    on<AsrDownloadProgress>('asr:download-progress', cb),
  testLocalEmbedding: (payload: { baseUrl: string; model: string; apiKey?: string }) =>
    ipcRenderer.invoke('local:embedding-test', payload) as Promise<
      Result<LocalEmbeddingTestResult>
    >,
  pullOllamaEmbedding: (payload: { baseUrl: string; model: string }) =>
    ipcRenderer.invoke('local:ollama-pull', payload) as Promise<Result<{ model: string }>>,
  localEmbeddingStatus: () =>
    ipcRenderer.invoke('local:builtin-status') as Promise<Result<LocalEmbeddingStatus>>,
  downloadLocalEmbedding: () =>
    ipcRenderer.invoke('local:builtin-download') as Promise<Result<LocalEmbeddingStatus>>,
  cancelLocalEmbeddingDownload: () => ipcRenderer.send('local:builtin-cancel'),
  removeLocalEmbedding: () =>
    ipcRenderer.invoke('local:builtin-remove') as Promise<
      Result<{ removed: boolean; status: LocalEmbeddingStatus }>
    >,
  testLocalEmbeddingBuiltin: () =>
    ipcRenderer.invoke('local:builtin-test') as Promise<
      Result<{ dimensions: number; latencyMs: number }>
    >,
  onLocalEmbeddingProgress: (cb: (event: AsrDownloadProgress) => void) =>
    on<AsrDownloadProgress>('local:builtin-progress', cb),
  cancelOllamaPull: (model: string) => ipcRenderer.send('local:pull-cancel', model),
  onOllamaPullProgress: (cb: (event: OllamaPullProgress) => void) =>
    on<OllamaPullProgress>('local:pull-progress', cb),
  pickSubtitleFile: () =>
    ipcRenderer.invoke('subtitle:pick-file') as Promise<
      Result<{ name: string; text: string } | null>
    >,
  resegmentSubtitles: (payload: {
    requestId?: string;
    lines: SubtitleLine[];
    options: { maxChars: number; minDuration: number; useAi: boolean };
  }) =>
    ipcRenderer.invoke('subtitle:resegment', payload) as Promise<
      Result<{ lines: SubtitleLine[]; mode: string; note: string }>
    >,

  translate: (payload: TranslateRequest) =>
    ipcRenderer.invoke('translate:start', payload) as Promise<Result<{ requestId: string }>>,
  cancelTranslate: (requestId: string) =>
    ipcRenderer.invoke('translate:cancel', requestId) as Promise<void>,
  onTranslateProgress: (cb: (event: TranslateProgressEvent) => void) =>
    on<TranslateProgressEvent>('translate:progress', cb),
  onTranslateDone: (cb: (event: TranslateDoneEvent) => void) =>
    on<TranslateDoneEvent>('translate:done', cb),
  onTranslateError: (cb: (event: TranslateErrorEvent) => void) =>
    on<TranslateErrorEvent>('translate:error', cb),

  optimize: (payload: { requestId: string; lines: SubtitleLine[] }) =>
    ipcRenderer.invoke('optimize:start', payload) as Promise<Result<{ requestId: string }>>,
  cancelOptimize: (requestId: string) =>
    ipcRenderer.invoke('optimize:cancel', requestId) as Promise<void>,
  onOptimizeProgress: (cb: (event: OptimizeProgressEvent) => void) =>
    on<OptimizeProgressEvent>('optimize:progress', cb),
  onOptimizeDone: (cb: (event: OptimizeDoneEvent) => void) =>
    on<OptimizeDoneEvent>('optimize:done', cb),
  onOptimizeError: (cb: (event: OptimizeErrorEvent) => void) =>
    on<OptimizeErrorEvent>('optimize:error', cb),

  batchSummarize: (videoIds: number[], concurrency?: number) =>
    ipcRenderer.invoke('batch:summarize', { videoIds, concurrency }) as Promise<
      Result<{ requestId: string }>
    >,
  cancelBatch: (requestId: string) =>
    ipcRenderer.invoke('batch:cancel', requestId) as Promise<void>,
  pauseBatch: (requestId: string) =>
    ipcRenderer.invoke('batch:pause', requestId) as Promise<void>,
  resumeBatch: (requestId: string) =>
    ipcRenderer.invoke('batch:resume', requestId) as Promise<void>,
  removeBatchItem: (requestId: string, videoId: number) =>
    ipcRenderer.invoke('batch:remove', { requestId, videoId }) as Promise<void>,
  onBatchProgress: (cb: (event: BatchProgressEvent) => void) =>
    on<BatchProgressEvent>('batch:progress', cb),
  onBatchDone: (cb: (event: BatchDoneEvent) => void) => on<BatchDoneEvent>('batch:done', cb),
  onBatchError: (cb: (event: BatchErrorEvent) => void) => on<BatchErrorEvent>('batch:error', cb),

  batchUrls: (urls: string[], summarize: boolean) =>
    ipcRenderer.invoke('urlbatch:start', { urls, summarize }) as Promise<
      Result<{ requestId: string }>
    >,
  cancelUrlBatch: (requestId: string) =>
    ipcRenderer.invoke('urlbatch:cancel', requestId) as Promise<void>,
  onUrlBatchProgress: (cb: (event: UrlBatchProgressEvent) => void) =>
    on<UrlBatchProgressEvent>('urlbatch:progress', cb),
  onUrlBatchDone: (cb: (event: UrlBatchDoneEvent) => void) =>
    on<UrlBatchDoneEvent>('urlbatch:done', cb),
  onUrlBatchError: (cb: (event: UrlBatchErrorEvent) => void) =>
    on<UrlBatchErrorEvent>('urlbatch:error', cb),

  getHistory: () => ipcRenderer.invoke('history:list') as Promise<Result<LibraryHistoryItem[]>>,
  getTranscriptions: () =>
    ipcRenderer.invoke('history:transcriptions') as Promise<Result<LibraryTranscriptionItem[]>>,
  deleteHistory: (id: number) =>
    ipcRenderer.invoke('history:delete', id) as Promise<Result<{ removed: boolean }>>,
  clearHistory: () =>
    ipcRenderer.invoke('history:clear') as Promise<Result<{ removed: number }>>,
  listExports: () => ipcRenderer.invoke('exports:list') as Promise<Result<ExportRecord[]>>,
  clearExports: () =>
    ipcRenderer.invoke('exports:clear') as Promise<Result<{ removed: number }>>,
  deleteExport: (id: number) =>
    ipcRenderer.invoke('exports:delete', id) as Promise<Result<{ removed: boolean }>>,
  openExport: (filePath: string) =>
    ipcRenderer.invoke('exports:open', filePath) as Promise<Result<boolean>>,
  revealExport: (filePath: string) =>
    ipcRenderer.invoke('exports:reveal', filePath) as Promise<Result<boolean>>,

  listJobs: () => ipcRenderer.invoke('jobs:list') as Promise<Result<JobRecord[]>>,
  getJob: (id: string) => ipcRenderer.invoke('jobs:get', id) as Promise<Result<JobRecord | null>>,
  cancelJob: (id: string) => ipcRenderer.invoke('jobs:cancel', id) as Promise<void>,
  retryJob: (id: string) =>
    ipcRenderer.invoke('jobs:retry', id) as Promise<Result<{ requestId: string }>>,
  clearFinishedJobs: () =>
    ipcRenderer.invoke('jobs:clear-finished') as Promise<Result<{ removed: number }>>,
  onJobsChanged: (cb: (jobs: JobRecord[]) => void) => on<JobRecord[]>('jobs:changed', cb),

  checkQuality: (info: PageInfo, lines: SubtitleLine[]) =>
    ipcRenderer.invoke('quality:check', { info, lines }) as Promise<Result<QualityReport>>,
  generateChapters: (info: PageInfo, lines: SubtitleLine[]) =>
    ipcRenderer.invoke('chapters:generate', { info, lines }) as Promise<Result<Chapter[]>>,

  mcpRestoreSubscriptions: (servers: McpServer[]) =>
    ipcRenderer.invoke('mcp:restore-subscriptions', servers) as Promise<Result<boolean>>,
  mcpWatchResource: (server: McpServer, uri: string) =>
    ipcRenderer.invoke('mcp:watch-resource', { server, uri }) as Promise<Result<boolean>>,
  mcpUnwatchResource: (server: McpServer, uri: string) =>
    ipcRenderer.invoke('mcp:unwatch-resource', { server, uri }) as Promise<Result<boolean>>,
  onMcpResourceUpdated: (cb: (event: McpResourceUpdate) => void) =>
    on<McpResourceUpdate>('mcp:resource-updated', cb),
  onMcpServerChanged: (cb: (event: McpServerChangedEvent) => void) =>
    on<McpServerChangedEvent>('mcp:server-changed', cb),
  onMcpElicitation: (cb: (event: McpElicitationRequest) => void) =>
    on<McpElicitationRequest>('mcp:elicitation', cb),
  replyMcpElicitation: (
    requestId: string,
    action: McpElicitationAction,
    content?: Record<string, unknown>
  ) =>
    ipcRenderer.invoke('mcp:elicitation-reply', { requestId, action, content }) as Promise<
      Result<boolean>
    >,
  mcpOAuth: (server: McpServer) =>
    ipcRenderer.invoke('mcp:oauth', server) as Promise<Result<McpOAuth>>,
  testMcp: (server: McpServer) =>
    ipcRenderer.invoke('mcp:test', server) as Promise<Result<McpTool[]>>,
  callMcp: (server: McpServer, name: string, args: Record<string, unknown>) =>
    ipcRenderer.invoke('mcp:call', { server, name, args }) as Promise<Result<string>>,
  mcpResources: (server: McpServer) =>
    ipcRenderer.invoke('mcp:resources', server) as Promise<Result<McpResource[]>>,
  mcpReadResource: (server: McpServer, uri: string) =>
    ipcRenderer.invoke('mcp:read-resource', { server, uri }) as Promise<Result<string>>,
  mcpPrompts: (server: McpServer) =>
    ipcRenderer.invoke('mcp:prompts', server) as Promise<Result<McpPrompt[]>>,
  mcpAllTools: () =>
    ipcRenderer.invoke('mcp:all-tools') as Promise<Result<McpToolOption[]>>,
  mcpAllPrompts: () =>
    ipcRenderer.invoke('mcp:all-prompts') as Promise<Result<McpPromptOption[]>>,
  mcpAllResources: () =>
    ipcRenderer.invoke('mcp:all-resources') as Promise<Result<McpResourceOption[]>>,
  mcpPrompt: (server: McpServer, name: string, args: Record<string, string>) =>
    ipcRenderer.invoke('mcp:prompt', { server, name, args }) as Promise<Result<string>>,
  mcpRunPrompt: (serverId: string, name: string, args: Record<string, string>) =>
    ipcRenderer.invoke('mcp:run-prompt', { serverId, name, args }) as Promise<
      Result<string>
    >,
  mcpResourceText: (serverId: string, uri: string) =>
    ipcRenderer.invoke('mcp:resource-text', { serverId, uri }) as Promise<Result<string>>,
  importSkill: () =>
    ipcRenderer.invoke('skills:import') as Promise<Result<SkillItem | null>>,
  fetchSkillIndex: (url: string) =>
    ipcRenderer.invoke('skills:index', url) as Promise<Result<SkillIndexEntry[]>>,
  importSkillRepo: (url: string) =>
    ipcRenderer.invoke('skills:import-repo', url) as Promise<Result<SkillItem[]>>,
  importSkillUrl: (url: string) =>
    ipcRenderer.invoke('skills:import-url', url) as Promise<Result<SkillItem>>,
  importSkillFolder: () =>
    ipcRenderer.invoke('skills:import-folder') as Promise<Result<SkillItem[]>>,

  exportBatch: (payload: { ids: number[]; kind: 'subtitles' | 'summary' }) =>
    ipcRenderer.invoke('export:batch', payload) as Promise<
      Result<{ canceled: true } | { dir: string; exported: number; skipped: string[] }>
    >,
  exportVideo: (payload: ExportPayload) =>
    ipcRenderer.invoke('export:save', payload) as Promise<
      Result<{ path: string } | { canceled: true }>
    >,
  synthesizeVideo: (payload: SynthesizeRequest) =>
    ipcRenderer.invoke('video:synthesize', payload) as Promise<
      Result<{ requestId: string; path: string } | { canceled: true }>
    >,
  cancelSynthesize: (requestId: string) => ipcRenderer.send('video:synthesize-cancel', requestId),
  batchSynthesize: (payload: {
    ids: number[];
    mode?: 'hard' | 'soft';
    style?: SynthesizeRequest['style'];
  }) =>
    ipcRenderer.invoke('video:batch-synthesize', payload) as Promise<
      Result<{ requestId: string; dir: string; total: number } | { canceled: true }>
    >,
  probeOnlineVideo: (url: string) =>
    ipcRenderer.invoke('video:download-probe', { url }) as Promise<Result<DownloadProbeResult>>,
  downloadOnlineVideo: (
    payload: string | { url: string; options?: OnlineDownloadOptions; title?: string }
  ) =>
    ipcRenderer.invoke('video:download', payload) as Promise<Result<{ requestId: string }>>,
  cancelOnlineDownload: (requestId: string) =>
    ipcRenderer.send('video:download-cancel', requestId),
  onDownloadProgress: (cb: (event: DownloadProgressEvent) => void) =>
    on<DownloadProgressEvent>('download:progress', cb),
  onDownloadDone: (cb: (event: { requestId: string; path: string }) => void) =>
    on<{ requestId: string; path: string }>('download:done', cb),
  onDownloadError: (cb: (event: { requestId: string; error: string }) => void) =>
    on<{ requestId: string; error: string }>('download:error', cb),
  listTtsVoices: () =>
    ipcRenderer.invoke('video:tts-voices') as Promise<Result<{ voices: string[] }>>,
  dubVideo: (payload: {
    videoPath: string;
    title: string;
    lines: SubtitleLine[];
    voice?: string;
    mode: 'audio' | 'video';
  }) =>
    ipcRenderer.invoke('video:dub', payload) as Promise<
      Result<{ requestId: string; path: string } | { canceled: true }>
    >,
  cancelDub: (requestId: string) => ipcRenderer.send('video:dub-cancel', requestId),
  onDubDone: (cb: (event: { requestId: string; path: string }) => void) =>
    on<{ requestId: string; path: string }>('dub:done', cb),
  onDubError: (cb: (event: { requestId: string; error: string }) => void) =>
    on<{ requestId: string; error: string }>('dub:error', cb),
  pickLocalMedia: () =>
    ipcRenderer.invoke('video:pick-local') as Promise<
      Result<{ path: string; name: string; duration: number } | { canceled: true }>
    >,
  transcribeLocalVideo: (path: string, language?: string) =>
    ipcRenderer.invoke('video:transcribe-local', { path, language }) as Promise<
      Result<{ requestId: string }>
    >,
  cancelLocalTranscribe: (requestId: string) =>
    ipcRenderer.send('video:transcribe-cancel', requestId),
  onLocalTransProgress: (
    cb: (event: { requestId: string; percent: number; message: string }) => void
  ) => on<{ requestId: string; percent: number; message: string }>('localtrans:progress', cb),
  onLocalTransDone: (
    cb: (event: {
      requestId: string;
      lines: SubtitleLine[];
      name: string;
      duration: number;
      path: string;
    }) => void
  ) =>
    on<{
      requestId: string;
      lines: SubtitleLine[];
      name: string;
      duration: number;
      path: string;
    }>('localtrans:done', cb),
  onLocalTransError: (cb: (event: { requestId: string; error: string }) => void) =>
    on<{ requestId: string; error: string }>('localtrans:error', cb),
  saveLocalTranscript: (payload: {
    path: string;
    name: string;
    duration: number;
    lines: SubtitleLine[];
  }) =>
    ipcRenderer.invoke('video:save-local', payload) as Promise<Result<{ videoId: number }>>,
  onSynthesizeProgress: (cb: (event: SynthesizeProgressEvent) => void) =>
    on<SynthesizeProgressEvent>('synthesize:progress', cb),
  onSynthesizeDone: (cb: (event: SynthesizeDoneEvent) => void) =>
    on<SynthesizeDoneEvent>('synthesize:done', cb),
  onSynthesizeError: (cb: (event: { requestId: string; error: string }) => void) =>
    on<{ requestId: string; error: string }>('synthesize:error', cb),
  saveTextFile: (payload: SaveTextPayload) =>
    ipcRenderer.invoke('file:save-text', payload) as Promise<Result<SaveTextResult>>,

  openWhiteboardWindow: () => ipcRenderer.invoke('whiteboard:open') as Promise<Result<boolean>>,
  whiteboardList: () => ipcRenderer.invoke('whiteboard:list') as Promise<Result<WhiteboardMeta[]>>,
  whiteboardLoad: (id: string) =>
    ipcRenderer.invoke('whiteboard:load', id) as Promise<Result<WhiteboardRecord | null>>,
  whiteboardSave: (record: Partial<WhiteboardRecord> & { data: string }) =>
    ipcRenderer.invoke('whiteboard:save', record) as Promise<Result<WhiteboardMeta>>,
  whiteboardDelete: (id: string) =>
    ipcRenderer.invoke('whiteboard:delete', id) as Promise<Result<boolean>>,
  whiteboardMinimize: () => ipcRenderer.invoke('whiteboard:minimize') as Promise<Result<boolean>>,
  whiteboardMaximizeToggle: () => ipcRenderer.invoke('whiteboard:maximize-toggle') as Promise<Result<boolean>>,
  whiteboardClose: () => ipcRenderer.invoke('whiteboard:close') as Promise<Result<boolean>>,

  storageCategories: () =>
    ipcRenderer.invoke('storage:categories') as Promise<Result<StorageCategoryInfo[]>>,
  changeStorageCategory: (id: StorageCategoryId) =>
    ipcRenderer.invoke('storage:change-category', id) as Promise<Result<StorageCategoryChangeResult>>,
  resetStorageCategory: (id: StorageCategoryId) =>
    ipcRenderer.invoke('storage:reset-category', id) as Promise<Result<StorageCategoryChangeResult>>,
  clearStorageCache: () =>
    ipcRenderer.invoke('storage:clear-cache') as Promise<Result<{ freed: number }>>,
  onWhiteboardMaximized: (cb: (maximized: boolean) => void) => {
    const listener = (_event: IpcRendererEvent, maximized: boolean) => cb(maximized === true);
    ipcRenderer.on('whiteboard:maximized', listener);
    return () => ipcRenderer.removeListener('whiteboard:maximized', listener);
  },
  transferList: () =>
    ipcRenderer.invoke('transfer:list') as Promise<Result<TransferItem[]>>,
  transferToMemo: (id: string) =>
    ipcRenderer.invoke('transfer:to-memo', id) as Promise<Result<{ memo: MemoItem }>>,
  transferToWhiteboard: (id: string) =>
    ipcRenderer.invoke('transfer:to-whiteboard', id) as Promise<
      Result<{ whiteboard: WhiteboardMeta; link: string }>
    >,
  transferAdd: (paths: string[], options?: { batchId?: string; allowDuplicate?: boolean }) =>
    ipcRenderer.invoke('transfer:add', paths, options) as Promise<Result<TransferAddResult>>,
  transferCancel: (batchId: string) =>
    ipcRenderer.invoke('transfer:cancel', batchId) as Promise<Result<boolean>>,
  transferTrashList: () =>
    ipcRenderer.invoke('transfer:trash-list') as Promise<Result<TransferItem[]>>,
  transferRestore: (id: string) =>
    ipcRenderer.invoke('transfer:restore', id) as Promise<Result<boolean>>,
  transferPurge: (id: string) =>
    ipcRenderer.invoke('transfer:purge', id) as Promise<Result<boolean>>,
  transferTrashClear: () =>
    ipcRenderer.invoke('transfer:trash-clear') as Promise<Result<boolean>>,
  transferUsage: () =>
    ipcRenderer.invoke('transfer:usage') as Promise<Result<TransferUsage>>,
  transferConfig: () =>
    ipcRenderer.invoke('transfer:config') as Promise<Result<TransferConfig>>,
    transferSetConfig: (autoCleanDays: number) =>
      ipcRenderer.invoke('transfer:set-config', autoCleanDays) as Promise<Result<TransferConfig>>,
    transferPickStorageDir: () =>
      ipcRenderer.invoke('transfer:pick-storage-dir') as Promise<
        Result<{ canceled: boolean; dir?: string }>
      >,
    transferSetStorageDir: (dir: string | null) =>
      ipcRenderer.invoke('transfer:set-storage-dir', dir) as Promise<Result<TransferConfig>>,
    transferReorder: (ids: string[]) =>
      ipcRenderer.invoke('transfer:reorder', ids) as Promise<Result<boolean>>,
    transferMovePath: (sourcePath: string, targetDir: string) =>
      ipcRenderer.invoke('transfer:move-path', sourcePath, targetDir) as Promise<Result<string>>,
  transferToggleFavorite: (id: string) =>
    ipcRenderer.invoke('transfer:favorite', id) as Promise<Result<boolean>>,
  transferSetTags: (id: string, tags: string[]) =>
    ipcRenderer.invoke('transfer:tags', id, tags) as Promise<Result<string[]>>,
  transferDuplicate: (id: string) =>
    ipcRenderer.invoke('transfer:duplicate', id) as Promise<Result<TransferItem>>,
  transferAddImage: (dataUrl: string, name?: string) =>
    ipcRenderer.invoke('transfer:add-image', dataUrl, name) as Promise<Result<TransferItem>>,
  transferPasteClipboard: () =>
    ipcRenderer.invoke('transfer:paste-clipboard') as Promise<Result<TransferAddResult>>,
  transferRemovePath: (path: string) =>
    ipcRenderer.invoke('transfer:remove-path', path) as Promise<Result<boolean>>,
  transferStartDrag: (id: string) =>
    ipcRenderer.invoke('transfer:start-drag', id) as Promise<Result<boolean>>,
  transferStartDragPath: (path: string) =>
    ipcRenderer.invoke('transfer:start-drag-path', path) as Promise<Result<boolean>>,
  transferCreateFolder: (name?: string) =>
    ipcRenderer.invoke('transfer:create-folder', name) as Promise<Result<TransferItem>>,
  transferRename: (id: string, name: string) =>
    ipcRenderer.invoke('transfer:rename', id, name) as Promise<Result<TransferItem>>,
  transferMkdir: (parentPath: string) =>
    ipcRenderer.invoke('transfer:mkdir', parentPath) as Promise<Result<string>>,
  transferRenamePath: (target: string, name: string) =>
    ipcRenderer.invoke('transfer:rename-path', target, name) as Promise<Result<string>>,
  transferPickFiles: () =>
    ipcRenderer.invoke('transfer:pick-files') as Promise<Result<TransferItem[]>>,
  transferPickFolder: () =>
    ipcRenderer.invoke('transfer:pick-folder') as Promise<Result<TransferItem[]>>,
  transferPickPaths: (kind: 'files' | 'folder') =>
    ipcRenderer.invoke('transfer:pick-paths', kind) as Promise<Result<string[]>>,
  transferOpenRoot: () =>
    ipcRenderer.invoke('transfer:open-root') as Promise<Result<boolean>>,
  transferTouch: (id: string) =>
    ipcRenderer.invoke('transfer:touch', id) as Promise<Result<boolean>>,
  transferReveal: (id: string) =>
    ipcRenderer.invoke('transfer:reveal', id) as Promise<Result<boolean>>,
  transferOpen: (id: string) =>
    ipcRenderer.invoke('transfer:open', id) as Promise<Result<boolean>>,
  transferCopyPath: (id: string, target?: TransferCopyTarget) =>
    ipcRenderer.invoke('transfer:copy-path', id, target) as Promise<Result<boolean>>,
  transferRemove: (id: string) =>
    ipcRenderer.invoke('transfer:remove', id) as Promise<Result<boolean>>,
  transferClear: () =>
    ipcRenderer.invoke('transfer:clear') as Promise<Result<boolean>>,
  transferStartShare: () =>
    ipcRenderer.invoke('transfer:start-share') as Promise<Result<TransferStartResult>>,
  transferStopShare: () =>
    ipcRenderer.invoke('transfer:stop-share') as Promise<Result<boolean>>,
  transferShareState: () =>
    ipcRenderer.invoke('transfer:share-state') as Promise<Result<TransferShareState>>,
  transferShareQr: (url: string) =>
    ipcRenderer.invoke('transfer:share-qr', url) as Promise<Result<{ dataUrl: string }>>,
  transferRoots: () =>
    ipcRenderer.invoke('transfer:roots') as Promise<Result<import('../shared/transfer').TransferRoot[]>>,
  transferBrowse: (path?: string, offset?: number, limit?: number) =>
    ipcRenderer.invoke('transfer:browse', path, offset, limit) as Promise<
      Result<import('../shared/transfer').TransferBrowseResult>
    >,
  transferPreviewPath: (path: string) =>
    ipcRenderer.invoke('transfer:preview-path', path) as Promise<
      Result<{ dataUrl: string } | null>
    >,
  transferOpenPath: (path: string) =>
    ipcRenderer.invoke('transfer:open-path', path) as Promise<Result<boolean>>,
  transferRevealPath: (path: string) =>
    ipcRenderer.invoke('transfer:reveal-path', path) as Promise<Result<boolean>>,
  transferMinimize: () =>
    ipcRenderer.invoke('transfer:minimize') as Promise<Result<boolean>>,
  transferClose: () =>
    ipcRenderer.invoke('transfer:close') as Promise<Result<boolean>>,
  transferRotateShare: () =>
    ipcRenderer.invoke('transfer:rotate-share') as Promise<Result<TransferStartResult>>,
  onTransferChanged: (cb: () => void) => on<null>('transfer:changed', () => cb()),
  onTransferProgress: (cb: (progress: TransferProgress) => void) =>
    on<TransferProgress>('transfer:progress', cb)
};

contextBridge.exposeInMainWorld('bsub', api);
