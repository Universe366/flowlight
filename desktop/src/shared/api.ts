import type {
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
  AgendaInput,
  AgendaItem,
  AgendaPatch,
  AgendaStats,
  AgendaSubtask,
  FocusMode,
  FocusState,
  CompanionViewId,
  TabGroup,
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
  LayoutRect,
  Result,
  PageInfo,
  SettingsSnapshot,
  StoredSummary,
  SubtitleBundle,
  SubtitleTrack,
  SubtitleLine,
  SummarizeRequest,
  SummaryRef,
  TrackBody,
  TabInfo,
  SidebarPage,
  WebReference,
  UpdateStatus,
  ExportPayload,
  SynthesizeRequest,
  SynthesizeDoneEvent,
  SynthesizeProgressEvent,
  SubtitleStyle,
  SaveTextPayload,
  SaveTextResult,
  WhiteboardMeta,
  WhiteboardRecord,
  StorageCategoryId,
  StorageCategoryInfo,
  StorageCategoryChangeResult,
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
  DownloadProbeResult,
  DownloadProgressEvent,
  OnlineDownloadOptions,
  PageContextSummary,
  UsageEvent,
  UsageSummary,
  LocalEmbeddingStatus,
  LocalEmbeddingTestResult,
  OllamaPullProgress,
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
  AiUsage,
  ChatCompareResult,
  KbCard,
  KbChunk,
  WebSearchDiagnostics,
  KbQaEntry,
  KbDocument,
  KbLearningStatus,
  KbStatus,
  KbHit,
  KbProgress,
  ConvertTargetResult,
  PodcastFeed,
  PageDocument,
  SiteMeta,
  MemoInput,
  MemoItem,
  MemoPatch,
  MemoImageResult,
  MemoFileResult,
  NoteWebState
} from './types';
import type { PluginInfo, PluginListState, PluginMarketResult } from './plugins';
import type { TransferApi } from './transfer';

export interface BsubApi extends TransferApi {
  listTabs(): Promise<TabInfo[]>;
  newTab(url?: string): Promise<string>;
  /** 打开链接：同一视频已打开时复用标签；start 为秒级播放位置。 */
  openUrl(url: string, start?: number): Promise<{ id: string; reused: boolean; ready: boolean }>;
  moveTab(id: string, index: number): void;
  moveTabs(ids: string[], index: number): void;
  petPosition(): Promise<{ x: number; y: number } | null>;
  resetPetPosition(): Promise<void>;
  movePet(x: number, y: number): Promise<void>;
  /** 拖拽松手：吸附屏幕边缘并保存位置。 */
  dropPet(x: number, y: number): Promise<{ x: number; y: number } | null>;
  /** 桌宠窗口随气泡/挂件/菜单伸缩，避免透明区域挡住桌面点击。 */
  setPetLayout(mode: 'compact' | 'bubble' | 'widget' | 'menu'): Promise<void>;
  setPetAlwaysOnTop(enabled: boolean): Promise<boolean>;
  /** 收起气泡后把焦点还给上一个窗口。 */
  petBlur(): Promise<void>;
  /** 主进程跟随光标拖拽（指针移出窗口也不会掉）。 */
  beginPetDrag(): Promise<void>;
  endPetDrag(): Promise<{ x: number; y: number; moved: boolean } | null>;
  /** 全局截图快捷键的注册状态。 */
  petShortcutStatus(): Promise<{ accelerator: string; registered: boolean; error: string }>;
  petShortcutsStatus(): Promise<
    Array<{ id: 'shot' | 'voice' | 'chat'; accelerator: string; registered: boolean; error: string }>
  >;
  onPetVoice(cb: () => void): () => void;
  onPetChat(cb: () => void): () => void;
  /** 拖角调整气泡大小；persist=true 时落盘。 */
  resizeBubble(
    width: number,
    height: number,
    persist: boolean
  ): Promise<{ width: number; height: number }>;
  /** 面板是否翻到了桌宠下方。 */
  petFlipped(): Promise<boolean>;
  onPetFlipped(cb: (below: boolean) => void): () => void;
  /** 桌宠本体矩形（跨布局稳定，用于位置断言/调试）。 */
  petBodyRect(): Promise<{ x: number; y: number; width: number; height: number } | null>;
  /** 全局快捷键框选后的结果（已裁剪压缩）。 */
  onPetShot(
    cb: (result: {
        action: 'image' | 'chat' | 'ocr' | 'copy' | 'transfer';
      dataUrl: string;
      width: number;
      height: number;
    }) => void
  ): () => void;
  openSettings(): Promise<void>;
  /** 独立设置窗口：关闭窗口；打开主窗口字幕面板。 */
  closeSettingsWindow?(): Promise<void>;
  openSubtitlesFromSettings?(): Promise<void>;
  onOpenSubtitles?(cb: () => void): () => void;
  onOpenSettings(cb: () => void): () => void;
  /** 焦点在网页里时，主进程转发的可自定义快捷键动作 id */
  onShortcut?(cb: (action: string) => void): () => void;
  isMediaPlaying(): Promise<{ ok: true; data: boolean }>;
  /** 播放/暂停当前标签页的媒体。 */
  toggleMedia(): Promise<{ ok: true; data: { playing: boolean } }>;
  setPetEnabled(enabled: boolean): Promise<void>;
  focusMain(): Promise<void>;
  setPlaybackRate(rate: number): Promise<{ ok: true; data: number }>;
  /** 打开/收起当前页面里的倍速面板 */
  toggleMediaPanel(): Promise<void>;
  setActiveViewVisible(visible: boolean): Promise<void>;
  pinTab(id: string, pinned: boolean): Promise<void>;
  closeTab(id: string, nextId?: string): Promise<void>;
  duplicateTab(id: string): Promise<string | null>;
  reloadTab(id: string): void;
  activateTab(id: string): Promise<void>;
  navigate(url: string): Promise<void>;
  /** 当前标签的浏览历史（后退/前进菜单） */
  navigationHistory(): Promise<
    Result<{ entries: Array<{ index: number; url: string; title: string }>; activeIndex: number }>
  >;
  goToNavigationHistory(index: number): Promise<void>;
  back(): Promise<void>;
  forward(): Promise<void>;
  reload(): Promise<void>;
  stop(): Promise<void>;
  setLayout(rect: LayoutRect): void;
  /** 保存侧栏网页列表（预置 + 自定义）。 */
  /** 选择本地视频并在浏览器区域打开播放（自动入库）。 */
  openLocalVideo(path?: string): Promise<Result<{ tabId: string; title: string } | null>>;
  saveSidebarPages(pages: SidebarPage[]): Promise<Result<SidebarPage[]>>;
  /** 把当前网页直接加入侧栏（去重、带上限）。 */
  addSidebarPage(input: {
    title?: string;
    url: string;
  }): Promise<Result<{ page: SidebarPage; added: boolean }>>;
  /** 浏览器扩展管理：列表 + 运行期状态。 */
  listBrowserExtensions(): Promise<Result<BrowserExtensionsState>>;
  /** 打开目录选择框添加扩展；取消时 data 为 null。 */
  addBrowserExtension(): Promise<Result<BrowserExtensionStatus | null>>;
  /** 按路径添加（拖拽/命令行）。 */
  addBrowserExtensionPath(dir: string): Promise<Result<BrowserExtensionStatus>>;
  /** 从 .zip / .crx 安装扩展；取消时 data 为 null。 */
  addBrowserExtensionArchive(): Promise<Result<BrowserExtensionStatus | null>>;
  /** 启用或停用单个扩展（立即加载/卸载）。 */
  toggleBrowserExtension(
    id: string,
    enabled: boolean
  ): Promise<Result<BrowserExtensionStatus>>;
  removeBrowserExtension(id: string): Promise<Result<boolean>>;
  /** 在资源管理器里定位扩展目录。 */
  revealBrowserExtension(id: string): Promise<Result<boolean>>;
  /** 扩展总开关：关闭时全部卸载，配置保留。 */
  setBrowserExtensionsEnabled(enabled: boolean): Promise<Result<BrowserExtensionsState>>;
  /** 应用插件列表（面板/命令/权限与运行状态）。 */
  listPlugins(): Promise<Result<PluginListState>>;
  /** 打开目录选择框安装插件；取消时 data 为 null。 */
  installPlugin(): Promise<Result<PluginInfo | null>>;
  installPluginPath(dir: string): Promise<Result<PluginInfo>>;
  /** 从 .zip 安装插件；取消时 data 为 null。 */
  installPluginArchive(): Promise<Result<PluginInfo | null>>;
  /** 从 http(s) 链接安装插件（下载 zip）；传 sha256 时校验包完整性。 */
  installPluginUrl(url: string, sha256?: string): Promise<Result<PluginInfo>>;
  /** 读取已保存的市场索引地址。 */
  getPluginMarketUrl(): Promise<Result<string>>;
  setPluginMarketUrl(url: string): Promise<Result<string>>;
  /** 拉取市场索引，并合并已安装版本。 */
  fetchPluginMarket(url?: string): Promise<Result<PluginMarketResult>>;
  togglePlugin(id: string, enabled: boolean): Promise<Result<PluginInfo>>;
  removePlugin(id: string): Promise<Result<boolean>>;
  revealPlugin(id: string): Promise<Result<boolean>>;
  /** 插件 iframe 的能力调用；权限在主进程按 manifest 校验。 */
  pluginRpc(pluginId: string, method: string, params?: unknown): Promise<Result<unknown>>;
  /** 插件安装/启停/卸载后广播，用于刷新侧栏与命令面板。 */
  onPluginsChanged(cb: () => void): () => void;
  /** 主窗口最小化。 */
  minimizeWindow(): Promise<Result<boolean>>;
  /** 最大化 / 还原主窗口，返回最新状态。 */
  toggleMaximizeWindow(): Promise<Result<boolean>>;
  isWindowMaximized(): Promise<Result<boolean>>;
  onWindowMaximized(cb: (maximized: boolean) => void): () => void;
  /** 主窗口是否置顶（读取实际窗口状态）。 */
  getAlwaysOnTop(): Promise<Result<boolean>>;
  /** 设置主窗口置顶，并持久化到设置。 */
  setAlwaysOnTop(enabled: boolean): Promise<Result<boolean>>;
  /** 本地 Agent 网关状态。 */
  getAgentStatus(): Promise<Result<AgentStatus>>;
  setAgent(patch: {
    enabled?: boolean;
    port?: number;
    trusted?: boolean;
  }): Promise<Result<AgentStatus>>;
  regenerateAgentToken(): Promise<Result<AgentStatus>>;
  /** 激活某个侧栏网页（必要时创建视图并加载）。 */
  sidebarWebActivate(page: SidebarPage): Promise<Result<boolean>>;
  /** 离开侧栏网页：视图保留，开始休眠计时。 */
  sidebarWebDeactivate(): void;
  /** 重新加载当前侧栏网页。 */
  sidebarWebReload(): void;
  sidebarWebNavigate(url: string): Promise<Result<boolean>>;
  sidebarWebBack(): void;
  sidebarWebForward(): void;
  sidebarWebZoomIn(): Promise<Result<number>>;
  sidebarWebZoomOut(): Promise<Result<number>>;
  sidebarWebZoomReset(): Promise<Result<number>>;
  sidebarWebFind(query: string, forward?: boolean): Promise<Result<boolean>>;
  sidebarWebStopFind(): void;
  onSidebarWebFindResult(cb: (result: { matches: number; active: number }) => void): () => void;
  onSidebarWebFindOpen(cb: () => void): () => void;
  sidebarWebState(): Promise<Result<{ id: string; url: string; title: string; zoom: number; canBack: boolean; canForward: boolean; loading: boolean; error: string } | null>>;
  onSidebarWebState(cb: (state: { id: string; url: string; title: string; zoom: number; canBack: boolean; canForward: boolean; loading: boolean; error: string }) => void): () => void;
  /** 侧栏网页视图的位置（窗口坐标）。 */
  sidebarWebBounds(rect: LayoutRect): void;
  /** 浮层/设置页出现时临时隐藏侧栏网页。 */
  sidebarWebVisible(visible: boolean): void;
  /** 清空侧栏网页分区的登录态与缓存。 */
  clearSidebarWebData(): Promise<Result<boolean>>;
  exitFullscreen(): void;
  refreshView(): void;
  onTabs(cb: (tabs: TabInfo[]) => void): () => void;
  reopenClosedTab(): Promise<string | null>;

  listBrowseHistory(query?: string, limit?: number): Promise<Result<HistoryEntry[]>>;
  clearBrowseHistory(): Promise<Result<{ removed: number }>>;
  deleteBrowseHistory(id: number): Promise<Result<{ removed: boolean }>>;
  deleteBrowseHistorySite(url: string): Promise<Result<{ removed: number }>>;
  clearBrowseHistoryRange(since: number): Promise<Result<{ removed: number }>>;
  listBookmarks(): Promise<Result<Bookmark[]>>;
  saveBookmark(payload: {
    url: string;
    title?: string;
    favicon?: string | null;
    folder?: string;
  }): Promise<Result<Bookmark>>;
  updateBookmark(payload: {
    url: string;
    title?: string;
    folder?: string;
  }): Promise<Result<{ updated: boolean }>>;
  listBookmarkFolders(): Promise<Result<BookmarkFolder[]>>;
  createBookmarkFolder(name: string): Promise<Result<BookmarkFolder[]>>;
  renameBookmarkFolder(from: string, to: string): Promise<Result<BookmarkFolder[]>>;
  deleteBookmarkFolder(name: string): Promise<Result<BookmarkFolder[]>>;
  listReadingList(): Promise<Result<ReadingItem[]>>;
  addToReadingList(payload: {
    url: string;
    title?: string;
    favicon?: string | null;
  }): Promise<Result<ReadingItem>>;
  removeReadingItem(id: number): Promise<Result<{ removed: boolean }>>;
  markReadingRead(id: number, read: boolean): Promise<Result<{ updated: boolean }>>;
  /** 把导出的 bookmarks.html 保存到磁盘 */
  exportBookmarksHtml(html: string): Promise<Result<{ canceled: boolean; path?: string }>>;
  isBookmarked(url: string): Promise<Result<{ bookmarked: boolean }>>;
  removeBookmark(url: string): Promise<Result<{ removed: boolean }>>;
  listDownloads(): Promise<Result<DownloadRecord[]>>;
  deleteDownload(id: number): Promise<Result<{ removed: boolean }>>;
  clearDownloads(): Promise<Result<{ removed: number }>>;
  openDownload(id: number): Promise<Result<boolean>>;
  revealDownload(id: number): Promise<Result<boolean>>;
  controlDownload(id: number, action: 'pause' | 'resume' | 'cancel'): Promise<Result<{ state: string }>>;
  bulkDownloads(action: 'pause' | 'resume'): Promise<Result<{ changed: number }>>;
  revealDownloadsFolder(): Promise<Result<boolean>>;
  /** 只清当前站点（origin）的 Cookie 与存储 */
  clearSiteData(url: string): Promise<Result<{ origin: string }>>;
  /** 按范围清理浏览数据：历史/下载按时间，Cookie/缓存全量 */
  clearBrowsingDataRange(payload: {
    since?: number;
    history?: boolean;
    downloads?: boolean;
    cookies?: boolean;
    cache?: boolean;
  }): Promise<Result<{ history: number; downloads: number }>>;
  onDownloadsChanged(cb: () => void): () => void;
  /** 书签或文件夹变化（书签栏实时刷新） */
  onBookmarksChanged?(cb: () => void): () => void;

  getPageInfo(tabId?: string): Promise<Result<PageInfo>>;
  getPageContext(): Promise<Result<PageContextSummary>>;
  getPageDocument(): Promise<Result<PageDocument>>;
  resolveCollection(input: string): Promise<Result<CollectionResolveResult>>;
  getSubtitles(expectSignature?: string, tabId?: string): Promise<Result<SubtitleBundle>>;
  savedSubtitles(info: PageInfo): Promise<Result<SubtitleTrack[]>>;
  /** 当前页面选中的文字（桌宠「问选中」，不抽整页正文）。 */
  readSelection(): Promise<Result<{ title: string; url: string; selection: string }>>;
  /** 截当前标签页，返回 data URL（桌宠「看屏幕」/识图）。 */
  capturePage(): Promise<Result<{ dataUrl: string }>>;
  /** 框选截图：全屏覆盖窗选中区域后，按「识别图片 / 对话 / 提取文字」返回裁剪图。 */
  captureRegion(mode?: 'chat' | 'transfer' | 'whiteboard'): Promise<{
    action: 'image' | 'chat' | 'ocr' | 'copy' | 'transfer' | 'color' | 'whiteboard';
    dataUrl: string;
    width: number;
    height: number;
  } | null>;
  /** 全屏取色：覆盖窗显示放大镜，单击返回颜色。 */
  pickScreenColor(): Promise<{
    action: 'color';
    color: string;
    dataUrl: string;
    width: number;
    height: number;
  } | null>;
  shotColor(hex: string): Promise<void>;
  /** 覆盖窗：取背景截图与尺寸。 */
  shotInit(): Promise<{
    dataUrl: string;
    width: number;
    height: number;
    mode: 'chat' | 'transfer' | 'color' | 'whiteboard';
  } | null>;
  /** 覆盖窗：回传选中区域（null = 取消）与动作。 */
  shotDone(
    payload: {
      selection: { x: number; y: number; width: number; height: number } | null;
        action: 'image' | 'chat' | 'ocr' | 'copy' | 'transfer' | 'whiteboard';
      annotatedDataUrl?: string;
    } | null
  ): Promise<void>;
  triggerSubtitleMenu(): Promise<Result<boolean>>;
  getTrackBody(url: string): Promise<Result<TrackBody>>;
  getTime(): Promise<Result<{ currentTime: number; duration: number }>>;
  seek(time: number): Promise<void>;

  ingestLibrary(payload: LibraryIngestPayload): Promise<Result<LibraryIngestResult>>;
  listLibrary(sort?: LibrarySort): Promise<Result<LibraryList>>;
  getLibraryItem(id: number): Promise<Result<LibraryDetail>>;
  getNote(videoId: number): Promise<Result<LibraryNote | null>>;
  saveNote(videoId: number, content: string): Promise<Result<LibraryNote | null>>;
  getNoteVersions(videoId: number): Promise<Result<NoteVersionMeta[]>>;
  getNoteVersion(id: number): Promise<Result<NoteVersion | null>>;
  listTags(): Promise<Result<LibraryTag[]>>;
  setLibraryTags(videoId: number, tags: string[]): Promise<Result<{ tags: string[] }>>;
  renameTag(name: string, newName: string): Promise<Result<{ renamed: boolean }>>;
  deleteTag(name: string): Promise<Result<{ removed: boolean }>>;
  bulkTag(videoIds: number[], name: string): Promise<Result<{ linked: number }>>;
  bulkCollection(videoIds: number[], name: string): Promise<Result<{ linked: number }>>;
  bulkRemove(videoIds: number[]): Promise<Result<{ removed: number }>>;
  libraryDuplicates(): Promise<Result<LibraryDuplicateGroup[]>>;
  importLocalMedia(): Promise<
    Result<{ canceled: boolean; requestId?: string; filename?: string }>
  >;
  /** 把已下载到本地的文件加入资料库；不跑 ASR。 */
  ingestLocalFile(payload: {
    path: string;
    title?: string;
    owner?: string;
    cover?: string;
    sourceUrl?: string;
    duration?: number;
  }): Promise<Result<{ videoId: number; created: boolean }>>;
  previewPodcast(url: string): Promise<Result<PodcastFeed>>;
  importPodcast(payload: {
    audioUrl: string;
    title: string;
    pageUrl?: string;
    duration?: number;
  }): Promise<Result<{ requestId: string }>>;
  listTrash(): Promise<Result<TrashItem[]>>;
  restoreTrash(id: number): Promise<Result<{ videoId: number }>>;
  deleteTrash(id: number): Promise<Result<{ removed: boolean }>>;
  clearTrash(): Promise<Result<{ removed: number }>>;
  vacuumLibrary(): Promise<Result<{ before: number; after: number }>>;
  listCollections(): Promise<Result<LibraryCollection[]>>;
  createCollection(name: string): Promise<Result<LibraryCollection>>;
  addToCollection(videoId: number, name: string): Promise<Result<{ collections: string[] }>>;
  removeFromCollection(
    videoId: number,
    name: string
  ): Promise<Result<{ collections: string[] }>>;
  renameCollection(id: number, name: string): Promise<Result<{ renamed: boolean }>>;
  deleteCollection(id: number): Promise<Result<{ removed: boolean }>>;
  getCollectionSummary(collectionId: number): Promise<Result<CollectionSummary | null>>;
  getCollectionSummaryVersions(
    collectionId: number
  ): Promise<Result<CollectionSummaryVersionMeta[]>>;
  getCollectionSummaryVersion(id: number): Promise<Result<CollectionSummaryVersion | null>>;
  restoreCollectionSummaryVersion(id: number): Promise<Result<CollectionSummary>>;
  summarizeCollection(collectionId: number): Promise<Result<{ requestId: string }>>;
  onCollectionSummaryDone(
    cb: (event: { collectionId: number; summary: CollectionSummary }) => void
  ): () => void;
  onCollectionSummaryError(
    cb: (event: { collectionId: number; error: string }) => void
  ): () => void;
  searchLibrary(query: string): Promise<Result<LibrarySearchResult>>;
  globalSearch(query: string): Promise<Result<GlobalSearchResult>>;
  onSearchRequest(cb: () => void): () => void;
  onAskSelectionRequest(cb: () => void): () => void;
  onSelectionAction(cb: (payload: { action: string; text: string }) => void): () => void;
  onTabSearchRequest(cb: () => void): () => void;
  onOpenHubRequest(cb: (section: 'history' | 'bookmarks' | 'reading' | 'downloads' | 'tabs') => void): () => void;
  onOpenSidebarPageRequest(cb: (pageId: string) => void): () => void;
  onBookmarkRequest(cb: () => void): () => void;
  onReaderRequest(cb: () => void): () => void;
  onTasksRequest(cb: () => void): () => void;
  removeLibrary(id: number): Promise<Result<{ removed: boolean }>>;
  savePageSummary(payload: {
    title: string;
    url: string;
    content: string;
    model?: string;
  }): Promise<Result<{ videoId: number; created: boolean }>>;
  openLibrarySource(id: number, startMs?: number): Promise<Result<boolean>>;
  onLibraryChanged(cb: () => void): () => void;

  getSettings(): Promise<Result<SettingsSnapshot>>;
  getDiagnostics(): Promise<Result<DiagnosticsInfo>>;
  exportDiagnostics(): Promise<Result<{ canceled: boolean; path?: string }>>;
  clearSitePermissions(): Promise<Result<{ removed: number }>>;
  listSitePermissions(): Promise<
    Result<Array<{ origin: string; permission: string; decision: 'allow' | 'deny' }>>
  >;
  revokeSitePermission(origin: string, permission: string): Promise<Result<{ removed: boolean }>>;
  saveSettings(next: AppSettings): Promise<Result<SettingsSnapshot>>;
  /** 用量统计：最近 N 天的汇总（按模型/任务/日期）。 */
  usageSummary(days?: number): Promise<Result<UsageSummary>>;
  /** 最近的请求明细；day 为 'YYYY-MM-DD' 时只返回当天，days 限定最近 N 天。 */
  usageEvents(limit?: number, day?: string, days?: number): Promise<Result<UsageEvent[]>>;
  clearUsage(): Promise<Result<{ removed: number }>>;
  exportUsage(): Promise<Result<{ canceled: boolean; path?: string }>>;
  /** 本地 OCR（Windows 系统 OCR）。 */
  ocrRecognize(payload: {
    dataUrl?: string;
    path?: string;
    lang?: string;
  }): Promise<Result<{ text: string; ms: number; engine?: 'system' | 'paddle' }>>;
  ocrStatus(): Promise<Result<{ available: boolean }>>;
  kbStatus(): Promise<Result<KbStatus>>;
  kbDocuments(): Promise<Result<KbDocument[]>>;
  kbChunks(videoId: number): Promise<Result<KbChunk[]>>;
  kbStatusSet(videoId: number, status: KbLearningStatus): Promise<Result<KbLearningStatus>>;
  kbCollectionVideos(collectionId: number): Promise<Result<number[]>>;
  kbExport(format: 'markdown' | 'json'): Promise<Result<string | null>>;
  webMetrics(): Promise<Result<WebSearchDiagnostics>>;
  webMetricsClear(): Promise<Result<number>>;
  webCacheClear(): Promise<Result<number>>;
  kbHistory(payload?: { videoId?: number; limit?: number }): Promise<Result<KbQaEntry[]>>;
  kbCards(payload?: {
    dueOnly?: boolean;
    videoId?: number;
    limit?: number;
  }): Promise<Result<KbCard[]>>;
  kbCardAdd(payload: { videoId?: number; front: string; back: string }): Promise<Result<KbCard>>;
  kbCardReview(id: number, grade: 'again' | 'hard' | 'good'): Promise<Result<KbCard>>;
  kbCardDelete(id: number): Promise<Result<boolean>>;
  kbIndex(): Promise<Result<KbStatus>>;
  kbSearch(
    question: string,
    scope?: { videoId?: number; collectionId?: number }
  ): Promise<Result<KbHit[]>>;
  kbAsk(
    question: string,
    scope?: { videoId?: number; collectionId?: number }
  ): Promise<Result<{ text: string; hits: KbHit[] }>>;
  onKbProgress(cb: (progress: KbProgress) => void): () => void;
  pickConvertFiles(): Promise<Result<string[]>>;
  runConvert(paths: string[], target: string): Promise<Result<{ requestId: string }>>;
  cancelConvert(requestId: string): void;
  revealConverted(file: string): void;
  onConvertProgress(
    cb: (event: {
      requestId: string;
      file: string;
      index: number;
      total: number;
      percent: number;
      message: string;
    }) => void
  ): () => void;
  onConvertDone(cb: (event: { requestId: string; files: ConvertTargetResult[] }) => void): () => void;
  onConvertError(cb: (event: { requestId: string; error: string }) => void): () => void;
  /** 文字朗读：主进程合成音频，返回 dataURL。 */
  ttsSpeak(payload: { text: string; override?: TtsSettings }): Promise<
    Result<{ dataUrl: string; mime: string; engine: 'edge' | 'sapi' | 'openai'; ms: number }>
  >;
  imageGenerate(prompt: string): Promise<
    Result<{ dataUrl: string; mime: string; ms: number; provider: string }>
  >;
  ttsVoices(): Promise<Result<{ edge: Array<{ id: string; label: string }>; sapi: string[] }>>;
  /** 全局听写：主进程热键 → 渲染层录音 → dictationFinish 回传文字。 */
  onDictationStart(cb: () => void): () => void;
  onDictationStop(cb: () => void): () => void;
  dictationFinish(payload: { text: string; error?: string }): void;
  finishWizard(): Promise<Result<SettingsSnapshot>>;
  setWizardVisible(visible: boolean): Promise<Result<SettingsSnapshot>>;
  setSidebarWidth(width: number): Promise<Result<SettingsSnapshot>>;
  setBrowserVisible(visible: boolean): Promise<void>;
  beginSidebarDrag(): Promise<Result<string | null>>;
  endSidebarDrag(): Promise<void>;
  /** 垂直标签栏宽度/折叠状态（高频，不触发设置全量副作用） */
  setTabsLayout(patch: { width?: number; collapsed?: boolean }): Promise<Result<SettingsSnapshot>>;
  setSidebarLayout(patch: {
    width?: number;
    position?: 'left' | 'right';
    collapsed?: boolean;
  }): Promise<Result<SettingsSnapshot>>;
  handoffChat(payload: { question: string; answer: string }): Promise<void>;
  onChatHandoff(cb: (payload: { question: string; answer: string }) => void): () => void;
  readClipboard(): Promise<string>;
  foregroundWindow(): Promise<Result<{ title: string; process: string }>>;
  readPetFile(
    path: string
  ): Promise<Result<{ kind: 'image' | 'text'; name: string; dataUrl?: string; text?: string }>>;
  /** Electron 32+ 移除了 File.path，拖入文件要经 webUtils 取真实路径 */
  petFilePath(file: File): string;
  filePath(file: File): string;
  transcribeVoice(dataUrl: string): Promise<Result<{ text: string }>>;
  tabPreview(id: string): Promise<{ dataUrl: string; title: string; url: string } | null>;
  getTabGroups(): Promise<TabGroup[]>;
  onTabGroups(cb: (groups: TabGroup[]) => void): () => void;
  createTabGroup(name: string, color: TabGroup['color']): Promise<TabGroup>;
  assignTabGroup(tabId: string, groupId: string | null): Promise<void>;
  renameTabGroup(id: string, name: string): Promise<void>;
  setTabGroupColor(id: string, color: TabGroup['color']): Promise<void>;
  toggleTabGroupCollapsed(id: string): Promise<void>;
  closeTabGroup(id: string): Promise<void>;
  /** 用系统菜单渲染浮层（避免被网页视图盖住）。 */
  popupMenu(
    items: Array<{ id?: string; label?: string; type?: 'separator'; enabled?: boolean }>
  ): Promise<string | null>;

  setTabMuted(id: string, muted: boolean): Promise<void>;
  sleepTab(id: string): Promise<boolean>;
  wakeTab(id: string): Promise<boolean>;
  listClosedTabs(): Promise<Array<{ url: string; title: string }>>;
  reopenClosedAt(index: number): Promise<string | null>;
  /** 请求关闭主窗口（走应用内确认弹窗）。 */
  requestClose(): Promise<void>;
  /** 关闭窗口时主进程询问：最小化到托盘 / 退出 / 取消。 */
  onCloseRequest(cb: () => void): () => void;
  /** 自定义关闭框超时/被放弃时，主进程通知渲染层收起遮罩 */
  onCloseCancel(cb: () => void): () => void;
  /** 关闭框已显示：主进程据此取消「弹窗没出来」的兜底计时 */
  closeShown?(): void;
  closeDecision(choice: 'tray' | 'quit' | 'cancel', remember: boolean): void;
  /** 起始页天气（Open-Meteo） */
  startWeather(city: string, force?: boolean): Promise<
    Result<{
      city: string;
      temperature: number;
      description: string;
      high: number;
      low: number;
      humidity?: number;
      wind?: number;
      apparent?: number;
      forecast?: Array<{ date: string; high: number; low: number; description: string }>;
      hourly?: Array<{
        time: string;
        temperature: number;
        precipitation: number;
        description: string;
      }>;
      airQuality?: { aqi: number; level: string; pm25: number } | null;
    }>
  >;
  /** 起始页搜索联想（Bing osjson，失败返回空数组） */
  startSuggest(query: string): Promise<Result<string[]>>;
  /** 按出口 IP 粗略定位城市（免权限） */
  startLocate(): Promise<Result<{ city: string }>>;
  /** 起始页 B 站热搜 */
  startHotSearch(force?: boolean): Promise<Result<string[]>>;
  startBingWallpaper(): Promise<Result<{ url: string; copyright: string }>>;
  startBingGallery(): Promise<
    Result<Array<{ url: string; copyright: string; date: string }>>
  >;
  startGallery(source: 'bing' | 'gradient' | 'picsum' | 'wallhaven'): Promise<
    Result<Array<{ url: string; copyright: string; date: string }>>
  >;
  /** 起始页数据同步到设置的同步文件夹 */
  startSync(
    action: 'push' | 'pull' | 'status',
    payload?: unknown
  ): Promise<
    Result<{ path?: string; data?: unknown; exists?: boolean; modifiedAt?: number }>
  >;
  /** 设置跨服务商的默认模型（同时切换当前平台） */
  setDefaultModel(
    platformId: string,
    model: string
  ): Promise<Result<{ platformId: string; model: string }>>;
  /** 测试 URL 获取服务商：抓取一页并返回标题/字数/预览 */
  testFetchPage(payload: {
    url: string;
    platform?: import('./types').SearchPlatform;
  }): Promise<Result<{ url: string; title: string; chars: number; preview: string }>>;
  searchClearCache(): Promise<Result<boolean>>;
  /** 选择下载保存目录 */
  pickDownloadDir(): Promise<Result<string | null>>;
  /** 起始页：抓取站点标题/描述/图标 */
  startProbeSite(url: string): Promise<Result<SiteMeta>>;
  /** 把当前网页一键收藏为起始页快捷方式（按 URL 去重）。 */
  startAddShortcut(input: {
    url: string;
    title?: string;
  }): Promise<Result<{ id: string; added: boolean }>>;
  /** 云同步：选择文件夹 */
  chooseSyncFolder(): Promise<Result<string | null>>;
  syncStatus(folder: string): Promise<
    Result<{ exists: boolean; modifiedAt?: number; path: string }>
  >;
  syncPush(folder: string): Promise<Result<{ path: string }>>;
  syncPull(folder: string): Promise<
    Result<{ settings: AppSettings; path: string }>
  >;
  exportSettings(): Promise<Result<{ canceled: boolean; path?: string }>>;
  importSettings(): Promise<Result<{ canceled: boolean; snapshot?: SettingsSnapshot }>>;
  onSettingsChanged(cb: (snapshot: SettingsSnapshot) => void): () => void;
  onTrayAction(cb: (action: string) => void): () => void;
  onWebContextAction(
    cb: (event: { action: string; text: string; url: string; title?: string }) => void
  ): () => void;
  testSearch(
    query: string,
    override?: { platform?: SearchPlatform; search?: AppSettings['search'] }
  ): Promise<Result<WebReference[]>>;
  previewCorrection(text: string, settings?: AppSettings): Promise<Result<string>>;
  exportRuleGroup(group: CorrectionRuleGroup): Promise<Result<{ canceled: boolean; path?: string }>>;
  importRuleGroups(): Promise<Result<CorrectionRuleGroup[]>>;
  probePlatformModels(
    kind: 'ai' | 'asr',
    platform: AiPlatform | AsrPlatform
  ): Promise<Result<{ models: string[]; url: string }>>;
  testPlatform(
    kind: 'ai' | 'asr' | 'search',
    platform: AiPlatform | AsrPlatform | SearchPlatform
  ): Promise<Result<{ ok: boolean; ms: number; sample: string }>>;
  openDataDir(): Promise<void>;
  defaultBrowserStatus(): Promise<Result<DefaultBrowserStatus>>;
  /** 登记进「默认应用」并打开系统设置；Windows 需要用户自己点「设为默认」 */
  setDefaultBrowser(): Promise<
    Result<{ status: DefaultBrowserStatus; settingsOpened: boolean }>
  >;
  /** 只打开系统「默认应用」设置（会先登记，保证列表里有流光） */
  openDefaultApps?(): Promise<Result<{ opened: boolean; registered: boolean }>>;
  /** 打开系统文件选择框（本地 ASR 选 exe/模型用） */
  pickFile?(options?: {
    title?: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<Result<string | null>>;
  openExternal(url: string): Promise<void>;
  openTransferWindow(): Promise<Result<boolean>>;
  openToolboxWindow(): Promise<Result<boolean>>;
  companionOpen(): Promise<import('./types').Result<boolean>>;
  companionOpenAgenda(): Promise<import('./types').Result<boolean>>;
  companionClose(): Promise<import('./types').Result<boolean>>;
  onPetDock(cb: (state: { enabled: boolean; offset: { x: number; y: number } }) => void): () => void;
  onPetDockOffset(cb: (offset: { x: number; y: number }) => void): () => void;
  companionRestoreMain(): Promise<import('./types').Result<boolean>>;
  onCompanionWebState(cb: (state: { url: string; title: string; loading: boolean }) => void): () => void;
  companionSetAlwaysOnTop(enabled: boolean): Promise<import('./types').Result<boolean>>;
  companionGetAlwaysOnTop(): Promise<import('./types').Result<boolean>>;
  companionWebZoom(action: 'in' | 'out' | 'reset'): Promise<import('./types').Result<number>>;
  companionWebZoomGet(): Promise<import('./types').Result<number>>;
  companionWebBack(): Promise<import('./types').Result<boolean>>;
  companionWebForward(): Promise<import('./types').Result<boolean>>;
  companionWebReload(): Promise<import('./types').Result<boolean>>;
  companionWebStop(): Promise<import('./types').Result<boolean>>;
  companionWebExternal(): Promise<import('./types').Result<boolean>>;
  companionPageContext(withText?: boolean): Promise<
    import('./types').Result<{ url: string; title: string; selection: string; text: string } | null>
  >;
  companionOpenUrl(url: string): Promise<import('./types').Result<boolean>>;
  companionOpenPage(pageId: string): Promise<import('./types').Result<boolean>>;
  companionClosePage(): Promise<import('./types').Result<boolean>>;
  companionDock(edge?: 'left' | 'right' | 'top' | 'bottom'): Promise<import('./types').Result<boolean>>;
  companionUndock(): Promise<import('./types').Result<boolean>>;
  companionToggleDock(edge?: 'left' | 'right' | 'top' | 'bottom'): Promise<import('./types').Result<boolean>>;
  companionActivity(): void;
  companionReady(): void;
  companionSendPage(url: string): Promise<import('./types').Result<boolean>>;
  companionOpenConversation(id: number): Promise<import('./types').Result<boolean>>;
  onCompanionOpenConversation(cb: (id: number) => void): () => void;
  onCompanionShowWeb(cb: () => void): () => void;
  agendaList(): Promise<import('./types').Result<AgendaItem[]>>;
  agendaCreate(input: AgendaInput): Promise<import('./types').Result<AgendaItem>>;
  agendaUpdate(id: number, patch: AgendaPatch): Promise<import('./types').Result<AgendaItem>>;
  agendaRemove(id: number): Promise<import('./types').Result<boolean>>;
  agendaClearCompleted(kind: import('./types').AgendaKind): Promise<import('./types').Result<number>>;
  agendaStats(): Promise<import('./types').Result<AgendaStats>>;
  agendaAiParse(text: string): Promise<import('./types').Result<AgendaInput>>;
  /** 流程图 / 思维导图 AI：根据描述生成或修改 Mermaid 源码。 */
  diagramAi(input: { kind: 'flowchart' | 'mindmap'; prompt: string; action?: 'generate' | 'modify'; source?: string }): Promise<import('./types').Result<{ source: string; kind: 'flowchart' | 'mindmap' }>>;
  agendaSubtaskAdd(taskId: number, title: string, parentId?: number | null): Promise<import('./types').Result<AgendaSubtask>>;
  agendaSubtaskUpdate(id: number, patch: { title?: string; done?: boolean }): Promise<import('./types').Result<AgendaSubtask>>;
  agendaSubtaskRemove(id: number): Promise<import('./types').Result<boolean>>;
  memoList(): Promise<Result<MemoItem[]>>;
  memoCreate(input?: MemoInput): Promise<Result<MemoItem>>;
  memoUpdate(id: number, patch: MemoPatch): Promise<Result<MemoItem>>;
  memoRemove(id: number): Promise<Result<boolean>>;
  /** 粘贴/拖入/选择图片时调用：只传 base64 数据，主进程负责校验格式并落盘。 */
  memoAddImage(dataBase64: string): Promise<Result<MemoImageResult>>;
  /** 把任意文件保存到 memo-assets；name 只用于展示与扩展名，路径由主进程生成。 */
  memoAddFile(dataBase64: string, name: string): Promise<Result<MemoFileResult>>;
  memoAddImageFile(file: File): Promise<Result<MemoImageResult>>;
  memoAddFileFile(file: File, name: string): Promise<Result<MemoFileResult>>;
  /** 用系统默认程序打开笔记附件（只允许 memo-assets 内的文件）。 */
  memoOpenAsset(url: string): Promise<Result<boolean>>;
  /** 笔记侧栏内嵌网页：复用一个原生 WebContentsView，视图位置由渲染层上报。 */
  noteWebOpen(url: string): Promise<Result<NoteWebState>>;
  noteWebBounds(rect: LayoutRect): void;
  noteWebVisible(visible: boolean): void;
  noteWebHide(): void;
  noteWebBack(): Promise<Result<boolean>>;
  noteWebForward(): Promise<Result<boolean>>;
  noteWebReload(): Promise<Result<boolean>>;
  noteWebStop(): Promise<Result<boolean>>;
  noteWebExternal(): Promise<Result<boolean>>;
  noteWebState(): Promise<Result<NoteWebState>>;
  onNoteWebState(cb: (state: NoteWebState) => void): () => void;
  /** 随身「灵动岛」：折叠/展开并让主进程调整窗口尺寸；点击条目回到随身窗口的任务分段。 */
  islandSetExpanded(expanded: boolean): Promise<Result<boolean>>;
  islandOpenView(kind: 'task' | 'countdown' | 'focus'): Promise<Result<boolean>>;
  focusState(): Promise<import('./types').Result<FocusState>>;
  focusStart(): Promise<import('./types').Result<FocusState>>;
  focusPause(): Promise<import('./types').Result<FocusState>>;
  focusReset(): Promise<import('./types').Result<FocusState>>;
  focusSkip(): Promise<import('./types').Result<FocusState>>;
  focusSetMode(mode: FocusMode): Promise<import('./types').Result<FocusState>>;
  focusSetTimer(minutes: number): Promise<import('./types').Result<FocusState>>;
  focusSetPhases(work: number, short: number, long: number): Promise<import('./types').Result<FocusState>>;
  onCompanionShowAgenda(cb: (mode?: 'task' | 'countdown') => void): () => void;
  onCompanionShowFocus(cb: () => void): () => void;
  onCompanionShowView(cb: (view: CompanionViewId) => void): () => void;
  /** 任务/倒计时/专注到点的声音提示。 */
  onAgendaReminderSound(cb: () => void): () => void;
  companionTabsState(): Promise<import('./types').Result<import('./types').CompanionTabsState>>;
  onCompanionTabs(cb: (state: import('./types').CompanionTabsState) => void): () => void;
  companionTabNew(url?: string): Promise<import('./types').Result<boolean>>;
  companionTabClose(id?: string): Promise<import('./types').Result<boolean>>;
  companionTabMenu(id: string): Promise<import('./types').Result<boolean>>;
  /** 标签太多时用原生菜单列出全部标签（不会被网页视图遮挡）。 */
  companionTabListMenu(): Promise<import('./types').Result<boolean>>;
  /** 打开字体大小菜单。 */
  companionFontMenu(): Promise<import('./types').Result<boolean>>;
  onCompanionFontScale(cb: (value: number) => void): () => void;
  /** 窄窗口下的网页工具菜单。 */
  companionWebMenu(): Promise<import('./types').Result<boolean>>;
  onCompanionWebAction(cb: (action: string) => void): () => void;
  companionTabMute(id?: string): Promise<import('./types').Result<boolean>>;
  companionTabMove(id: string, beforeId: string | null): Promise<import('./types').Result<boolean>>;
  companionTabReopen(): Promise<import('./types').Result<boolean>>;
  companionTabZoomValue(value: number): Promise<import('./types').Result<number>>;
  companionRateMenu(): Promise<import('./types').Result<boolean>>;
  companionZoomMenu(): Promise<import('./types').Result<boolean>>;
  companionWebTop(value: number): void;
  companionMenu(): Promise<import('./types').Result<boolean>>;
  companionAddressMenu(): Promise<import('./types').Result<boolean>>;
  companionDownloadsMenu(): Promise<import('./types').Result<boolean>>;
  companionOpenSettings(): Promise<import('./types').Result<boolean>>;
  companionOpenSidebarPage(pageId: string): Promise<import('./types').Result<boolean>>;
  companionOpenObjectLink(uri: string): Promise<import('./types').Result<boolean>>;
  onCompanionObjectLink(cb: (uri: string) => void): () => void;
  companionFind(text: string, forward?: boolean): Promise<import('./types').Result<boolean>>;
  companionFindStop(): Promise<import('./types').Result<boolean>>;
  onCompanionFindOpen(cb: () => void): () => void;
  onCompanionChatPrefill(cb: (text: string) => void): () => void;
  onCompanionFindResult(cb: (result: { matches: number; active: number }) => void): () => void;
  onCompanionFocusAddress(cb: () => void): () => void;
  companionTabActivate(id: string): Promise<import('./types').Result<boolean>>;
  companionTabDeactivate(): Promise<import('./types').Result<boolean>>;
  companionTabNavigate(action: 'back' | 'forward' | 'reload'): Promise<import('./types').Result<boolean>>;
  companionTabRate(rate: number): Promise<import('./types').Result<number>>;
  companionTabZoom(action: 'in' | 'out' | 'reset'): Promise<import('./types').Result<number>>;
  companionTabVisible(visible: boolean): void;
  companionDockState(): Promise<
    import('./types').Result<{
      docked: boolean;
      hidden: boolean;
      edge: 'left' | 'right' | 'top' | 'bottom';
    }>
  >;
  onCompanionDockState(
    cb: (state: {
      docked: boolean;
      hidden: boolean;
      edge: 'left' | 'right' | 'top' | 'bottom';
    }) => void
  ): () => void;
  openInWindow(url: string): Promise<import('./types').Result<boolean>>;
  backupData(options?: { includeAssets?: boolean }): Promise<Result<{ canceled: boolean; path?: string }>>;
  restoreData(): Promise<Result<{ canceled: boolean; restored?: boolean }>>;
  changeDataDir(): Promise<
    Result<{ canceled: boolean; target?: string; failed?: number }>
  >;
  getBridgeStatus(): Promise<Result<BridgeStatus>>;
  installExtension(): Promise<Result<{ path: string; browser: string; opened: boolean }>>;
  writeClipboard(text: string): Promise<void>;
  writeClipboardImage(dataUrl: string): Promise<{ ok: boolean; error?: string }>;

  getUpdateStatus(): Promise<Result<UpdateStatus>>;
  checkForUpdates(): Promise<Result<UpdateStatus>>;
  downloadUpdate(): Promise<Result<UpdateStatus>>;
  installUpdate(): Promise<void>;
  skipUpdate(version: string): Promise<Result<UpdateStatus>>;
  openReleasesPage(): Promise<void>;
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void;

  summarize(payload: SummarizeRequest): Promise<Result<{ requestId: string }>>;
  cancelSummary(requestId: string): Promise<void>;
  getSummary(ref: SummaryRef): Promise<Result<StoredSummary | null>>;
  getSummaryVersions(videoId: number): Promise<Result<SummaryVersionMeta[]>>;
  getSummaryVersion(id: number): Promise<Result<SummaryVersion | null>>;
  restoreSummaryVersion(id: number): Promise<Result<StoredSummary>>;
  onAiDelta(cb: (event: AiDeltaEvent) => void): () => void;
  onAiDone(cb: (event: AiDoneEvent) => void): () => void;
  onAiError(cb: (event: AiErrorEvent) => void): () => void;
  onAiStatus(cb: (event: AiStatusEvent) => void): () => void;
  onAiReasoning(cb: (event: AiReasoningEvent) => void): () => void;

  chat(payload: ChatRequest): Promise<Result<{ requestId: string }>>;
  chatCompare(payload: {
    info: PageInfo;
    lines: SubtitleLine[];
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    platformIds?: string[];
    targets?: Array<{ platformId: string; model?: string }>;
    includePage?: boolean;
  }): Promise<Result<ChatCompareResult[]>>;
  cancelChat(requestId: string): Promise<void>;
  chatHistoryList(limit?: number): Promise<Result<ChatConversation[]>>;
  chatHistoryLatest(videoKey: string): Promise<Result<ChatConversation | null>>;
  chatHistorySetModel(id: number, platformId: string, model: string): Promise<Result<boolean>>;
  chatHistoryCreate(input: {
    title?: string;
    videoKey?: string;
    videoTitle?: string;
    profileId?: string;
    platformId?: string;
    model?: string;
  }): Promise<Result<ChatConversation>>;
  chatHistoryMessages(id: number): Promise<Result<StoredChatMessage[]>>;
  chatHistoryAppend(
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
      tools?: ChatToolRecord[];
      attachments?: ChatAttachment[];
      compare?: ChatCompareResult[];
      usage?: AiUsage;
    }
  ): Promise<Result<StoredChatMessage>>;
  chatHistoryRename(id: number, title: string): Promise<Result<boolean>>;
  chatHistoryProfile(conversationId: number, profileId: string): Promise<Result<boolean>>;
  chatHistoryBranch(
    conversationId: number,
    keep: number
  ): Promise<Result<ChatConversation | null>>;
  chatHistoryTruncate(conversationId: number, keep: number): Promise<Result<boolean>>;
  chatHistoryDelete(id: number): Promise<Result<boolean>>;
  chatHistoryClear(videoKey?: string): Promise<Result<number>>;
  chatHistoryExport(id: number): Promise<Result<{ canceled: boolean; path?: string }>>;
  chatMessageFavorite(messageId: number, favorite: boolean): Promise<Result<boolean>>;
  chatFavorites(limit?: number): Promise<Result<FavoriteChatMessage[]>>;
  chatMessageSearch(query: string, limit?: number): Promise<Result<ChatMessageSearchHit[]>>;
  chatUsageSummary(): Promise<Result<ConversationUsageSummary[]>>;
  chatCompressionSummary(
    conversationId: number
  ): Promise<Result<ChatCompressionSummary | null>>;
  clearChatCompression(conversationId: number): Promise<Result<boolean>>;
  onChatDelta(cb: (event: ChatDeltaEvent) => void): () => void;
  onChatDone(cb: (event: ChatDoneEvent) => void): () => void;
  onChatError(cb: (event: ChatErrorEvent) => void): () => void;
  onChatStatus(cb: (event: ChatStatusEvent) => void): () => void;
  onChatTool(cb: (event: ChatToolEvent) => void): () => void;
  onChatApproval(cb: (event: ChatApprovalEvent) => void): () => void;
  chatApprove(approvalId: string, allow: boolean): Promise<Result<boolean>>;

  transcribe(requestId: string): Promise<Result<{ requestId: string }>>;
  cancelTranscribe(requestId: string): Promise<void>;
  onAsrProgress(cb: (event: AsrProgressEvent) => void): () => void;
  onAsrDone(cb: (event: AsrDoneEvent) => void): () => void;
  onAsrError(cb: (event: AsrErrorEvent) => void): () => void;
  /** 本地 whisper.cpp：已下载的模型/可执行文件 */
  localAsrStatus?(): Promise<Result<AsrLocalStatus>>;
  downloadAsrModel?(
    id: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo'
  ): Promise<Result<{ path: string }>>;
  downloadAsrBinary?(variant?: 'cpu' | 'vulkan' | 'cuda118' | 'cuda124'): Promise<
    Result<{ path: string }>
  >;
  /** 读取本机显卡名称（用于选择 CUDA / Vulkan 构建） */
  detectGpu?(): Promise<Result<{ names: string[] }>>;
  cancelAsrDownload?(key: string): void;
  deleteAsrModel?(id: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo'): Promise<
    Result<{ removed: boolean; status: AsrLocalStatus }>
  >;
  deleteAsrBinary?(variant: 'cpu' | 'vulkan' | 'cuda118' | 'cuda124'): Promise<
    Result<{ removed: boolean; status: AsrLocalStatus }>
  >;
  onAsrDownloadProgress?(cb: (event: AsrDownloadProgress) => void): () => void;
  /** 验证本机 OpenAI 兼容服务的 embedding 模型（返回维度/耗时）。 */
  testLocalEmbedding?(payload: {
    baseUrl: string;
    model: string;
    apiKey?: string;
  }): Promise<Result<LocalEmbeddingTestResult>>;
  /** 通过本机 Ollama 拉取 embedding 模型（流式进度走 local:pull-progress）。 */
  pullOllamaEmbedding?(payload: {
    baseUrl: string;
    model: string;
  }): Promise<Result<{ model: string }>>;
  cancelOllamaPull?(model: string): void;
  onOllamaPullProgress?(cb: (event: OllamaPullProgress) => void): () => void;
  /** 内置本地向量模型（bge-small-zh-v1.5） */
  localEmbeddingStatus?(): Promise<Result<LocalEmbeddingStatus>>;
  downloadLocalEmbedding?(): Promise<Result<LocalEmbeddingStatus>>;
  cancelLocalEmbeddingDownload?(): void;
  removeLocalEmbedding?(): Promise<
    Result<{ removed: boolean; status: LocalEmbeddingStatus }>
  >;
  testLocalEmbeddingBuiltin?(): Promise<Result<{ dimensions: number; latencyMs: number }>>;
  onLocalEmbeddingProgress?(cb: (event: AsrDownloadProgress) => void): () => void;
  /** 选择一个本地 .srt/.vtt 字幕文件（返回文件名与文本） */
  pickSubtitleFile?(): Promise<Result<{ name: string; text: string } | null>>;
  /** 智能断句：只合并/拆分，不改写字幕文字 */
  resegmentSubtitles?(payload: {
    requestId?: string;
    lines: SubtitleLine[];
    options: { maxChars: number; minDuration: number; useAi: boolean };
  }): Promise<Result<{ lines: SubtitleLine[]; mode: string; note: string }>>;

  translate(payload: TranslateRequest): Promise<Result<{ requestId: string }>>;
  cancelTranslate(requestId: string): Promise<void>;
  onTranslateProgress(cb: (event: TranslateProgressEvent) => void): () => void;
  onTranslateDone(cb: (event: TranslateDoneEvent) => void): () => void;
  onTranslateError(cb: (event: TranslateErrorEvent) => void): () => void;

  optimize(payload: { requestId: string; lines: SubtitleLine[] }): Promise<Result<{ requestId: string }>>;
  cancelOptimize(requestId: string): Promise<void>;
  onOptimizeProgress(cb: (event: OptimizeProgressEvent) => void): () => void;
  onOptimizeDone(cb: (event: OptimizeDoneEvent) => void): () => void;
  onOptimizeError(cb: (event: OptimizeErrorEvent) => void): () => void;

  batchSummarize(
    videoIds: number[],
    concurrency?: number
  ): Promise<Result<{ requestId: string }>>;
  cancelBatch(requestId: string): Promise<void>;
  pauseBatch(requestId: string): Promise<void>;
  resumeBatch(requestId: string): Promise<void>;
  removeBatchItem(requestId: string, videoId: number): Promise<void>;
  onBatchProgress(cb: (event: BatchProgressEvent) => void): () => void;
  onBatchDone(cb: (event: BatchDoneEvent) => void): () => void;
  onBatchError(cb: (event: BatchErrorEvent) => void): () => void;

  batchUrls(urls: string[], summarize: boolean): Promise<Result<{ requestId: string }>>;
  cancelUrlBatch(requestId: string): Promise<void>;
  onUrlBatchProgress(cb: (event: UrlBatchProgressEvent) => void): () => void;
  onUrlBatchDone(cb: (event: UrlBatchDoneEvent) => void): () => void;
  onUrlBatchError(cb: (event: UrlBatchErrorEvent) => void): () => void;

  getHistory(): Promise<Result<LibraryHistoryItem[]>>;
  getTranscriptions(): Promise<Result<LibraryTranscriptionItem[]>>;
  deleteHistory(id: number): Promise<Result<{ removed: boolean }>>;
  clearHistory(): Promise<Result<{ removed: number }>>;
  listExports(): Promise<Result<ExportRecord[]>>;
  clearExports(): Promise<Result<{ removed: number }>>;
  deleteExport(id: number): Promise<Result<{ removed: boolean }>>;
  openExport(filePath: string): Promise<Result<boolean>>;
  revealExport(filePath: string): Promise<Result<boolean>>;

  listJobs(): Promise<Result<JobRecord[]>>;
  getJob(id: string): Promise<Result<JobRecord | null>>;
  cancelJob(id: string): Promise<void>;
  retryJob(id: string): Promise<Result<{ requestId: string }>>;
  clearFinishedJobs(): Promise<Result<{ removed: number }>>;
  onJobsChanged(cb: (jobs: JobRecord[]) => void): () => void;

  checkQuality(info: PageInfo, lines: SubtitleLine[]): Promise<Result<QualityReport>>;
  generateChapters(info: PageInfo, lines: SubtitleLine[]): Promise<Result<Chapter[]>>;

  mcpRestoreSubscriptions(servers: McpServer[]): Promise<Result<boolean>>;
  mcpWatchResource(server: McpServer, uri: string): Promise<Result<boolean>>;
  mcpUnwatchResource(server: McpServer, uri: string): Promise<Result<boolean>>;
  onMcpResourceUpdated(cb: (event: McpResourceUpdate) => void): () => void;
  onMcpServerChanged(cb: (event: McpServerChangedEvent) => void): () => void;
  onMcpElicitation(cb: (event: McpElicitationRequest) => void): () => void;
  replyMcpElicitation(
    requestId: string,
    action: McpElicitationAction,
    content?: Record<string, unknown>
  ): Promise<Result<boolean>>;
  mcpOAuth(server: McpServer): Promise<Result<McpOAuth>>;
  testMcp(server: McpServer): Promise<Result<McpTool[]>>;
  callMcp(server: McpServer, name: string, args: Record<string, unknown>): Promise<Result<string>>;
  mcpResources(server: McpServer): Promise<Result<McpResource[]>>;
  mcpReadResource(server: McpServer, uri: string): Promise<Result<string>>;
  mcpPrompts(server: McpServer): Promise<Result<McpPrompt[]>>;
  mcpAllTools(): Promise<Result<McpToolOption[]>>;
  mcpAllPrompts(): Promise<Result<McpPromptOption[]>>;
  mcpAllResources(): Promise<Result<McpResourceOption[]>>;
  mcpPrompt(
    server: McpServer,
    name: string,
    args: Record<string, string>
  ): Promise<Result<string>>;
  mcpRunPrompt(
    serverId: string,
    name: string,
    args: Record<string, string>
  ): Promise<Result<string>>;
  mcpResourceText(serverId: string, uri: string): Promise<Result<string>>;
  importSkill(): Promise<Result<SkillItem | null>>;
  fetchSkillIndex(url: string): Promise<Result<SkillIndexEntry[]>>;
  importSkillRepo(url: string): Promise<Result<SkillItem[]>>;
  importSkillUrl(url: string): Promise<Result<SkillItem>>;
  importSkillFolder(): Promise<Result<SkillItem[]>>;

  exportBatch(payload: { ids: number[]; kind: 'subtitles' | 'summary' }): Promise<
    Result<{ canceled: true } | { dir: string; exported: number; skipped: string[] }>
  >;
  exportVideo(payload: ExportPayload): Promise<Result<{ path: string } | { canceled: true }>>;
  synthesizeVideo(payload: SynthesizeRequest): Promise<
    Result<{ requestId: string; path: string } | { canceled: true }>
  >;
  cancelSynthesize?(requestId: string): void;
  batchSynthesize?(payload: {
    ids: number[];
    mode?: 'hard' | 'soft';
    style?: SubtitleStyle;
  }): Promise<Result<{ requestId: string; dir: string; total: number } | { canceled: true }>>;
  probeOnlineVideo?(url: string): Promise<Result<DownloadProbeResult>>;
  downloadOnlineVideo?(
    payload: string | { url: string; options?: OnlineDownloadOptions; title?: string }
  ): Promise<Result<{ requestId: string }>>;
  cancelOnlineDownload?(requestId: string): void;
  onDownloadProgress?(cb: (event: DownloadProgressEvent) => void): () => void;
  onDownloadDone?(cb: (event: { requestId: string; path: string }) => void): () => void;
  onDownloadError?(cb: (event: { requestId: string; error: string }) => void): () => void;
  listTtsVoices?(): Promise<Result<{ voices: string[] }>>;
  dubVideo?(payload: {
    videoPath: string;
    title: string;
    lines: SubtitleLine[];
    voice?: string;
    mode: 'audio' | 'video';
  }): Promise<Result<{ requestId: string; path: string } | { canceled: true }>>;
  cancelDub?(requestId: string): void;
  onDubDone?(cb: (event: { requestId: string; path: string }) => void): () => void;
  onDubError?(cb: (event: { requestId: string; error: string }) => void): () => void;
  pickLocalMedia?(): Promise<
    Result<{ path: string; name: string; duration: number } | { canceled: true }>
  >;
  transcribeLocalVideo?(path: string, language?: string): Promise<Result<{ requestId: string }>>;
  cancelLocalTranscribe?(requestId: string): void;
  onLocalTransProgress?(
    cb: (event: { requestId: string; percent: number; message: string }) => void
  ): () => void;
  onLocalTransDone?(
    cb: (event: {
      requestId: string;
      lines: SubtitleLine[];
      name: string;
      duration: number;
      path: string;
    }) => void
  ): () => void;
  onLocalTransError?(cb: (event: { requestId: string; error: string }) => void): () => void;
  saveLocalTranscript?(payload: {
    path: string;
    name: string;
    duration: number;
    lines: SubtitleLine[];
  }): Promise<Result<{ videoId: number }>>;
  onSynthesizeProgress?(cb: (event: SynthesizeProgressEvent) => void): () => void;
  onSynthesizeDone?(cb: (event: SynthesizeDoneEvent) => void): () => void;
  onSynthesizeError?(cb: (event: { requestId: string; error: string }) => void): () => void;
  saveTextFile(payload: SaveTextPayload): Promise<Result<SaveTextResult>>;

  /** 打开白板独立窗口（无限画布） */
  openWhiteboardWindow?(): Promise<Result<boolean>>;
  whiteboardList(): Promise<Result<WhiteboardMeta[]>>;
  whiteboardLoad(id: string): Promise<Result<WhiteboardRecord | null>>;
  whiteboardSave(record: Partial<WhiteboardRecord> & { data: string }): Promise<Result<WhiteboardMeta>>;
  whiteboardDelete(id: string): Promise<Result<boolean>>;
  whiteboardMinimize(): Promise<Result<boolean>>;
  whiteboardMaximizeToggle(): Promise<Result<boolean>>;
  whiteboardClose(): Promise<Result<boolean>>;

  /** 分类存储位置：媒体 / 中转站 / 运行时 / 下载 / 缓存 */
  storageCategories(): Promise<Result<StorageCategoryInfo[]>>;
  changeStorageCategory(id: StorageCategoryId): Promise<Result<StorageCategoryChangeResult>>;
  resetStorageCategory(id: StorageCategoryId): Promise<Result<StorageCategoryChangeResult>>;
  clearStorageCache(): Promise<Result<{ freed: number }>>;
  onWhiteboardMaximized(cb: (maximized: boolean) => void): () => void;

  zoomIn(): Promise<void>;
  zoomOut(): Promise<void>;
  zoomReset(): Promise<void>;
  setZoom(value: number): Promise<void>;
  /** 弹出原生缩放菜单（预设比例），不会遮挡网页。 */
  showZoomMenu(rect?: { x: number; y: number; width: number; height: number }): Promise<Result<boolean>>;
  showFindOverlay(): Promise<Result<boolean>>;
  setSiteDark(url: string, disabled: boolean): Promise<Result<{ host: string; disabled: boolean }>>;
  /** 当前缩放目标（主标签页或侧栏网页）与比例。 */
  getPageZoom(): Promise<Result<{ target: 'tab' | 'sidebar'; zoom: number }>>;
  onPageZoomChanged(cb: (event: { target: 'tab' | 'sidebar'; zoom: number }) => void): () => void;
  findInPage(query: string, options?: { forward?: boolean; findNext?: boolean }): Promise<void>;
  stopFind(): Promise<void>;
  /** 打印当前页（系统打印对话框） */
  printPage(): Promise<Result<boolean>>;
  /** 另存为 PDF；用户取消时 canceled=true */
  savePagePdf(): Promise<Result<{ canceled: boolean; path?: string }>>;
  onFindResult(cb: (result: FindResult) => void): () => void;
}
