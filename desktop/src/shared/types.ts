import type { SearchEngineId } from './searchEngines';

export type DownloadQuality = 'best' | '2160' | '1080' | '720' | '480';

export type WheelActionId =
  | 'summary'
  | 'chat'
  | 'newChat'
  | 'library'
  | 'settings'
  | 'start'
  | 'find'
  | 'reader'
  | 'reload'
  | 'none';

export interface RadialSettings {
  enabled: boolean;
  hotkey: string;
  /** 固定 8 个扇区，顺序从正上方开始顺时针 */
  sectors: WheelActionId[];
}

export interface DownloadSettings {
  quality: DownloadQuality;
  audioOnly: boolean;
  audioFormat: 'm4a' | 'mp3';
  cover: boolean;
  subtitles: boolean;
  metadata: boolean;
  /** 文件名模板：标题 / 标题+ID / UP+标题 */
  template: 'title' | 'title-id' | 'uploader-title';
  /** 合集、分P、播放列表下载时按列表名建子文件夹 */
  folderPerList: boolean;
  /** 自定义保存目录；空 = 系统下载目录/Shizi */
  dir: string;
}

export interface OnlineDownloadOptions {
  quality?: DownloadQuality;
  audioOnly?: boolean;
  audioFormat?: 'm4a' | 'mp3';
  cover?: boolean;
  subtitles?: boolean;
  metadata?: boolean;
  template?: DownloadSettings['template'];
  /** 保存目录；空则用默认下载目录 */
  dir?: string;
  folderPerList?: boolean;
  /** 只下载列表里的这些序号（从 1 开始）；为空表示单个视频 */
  playlistItems?: number[];
  /** 列表标题：用于子文件夹与提示 */
  listTitle?: string;
}

/** 解析结果：单个视频或列表（分P / 合集 / 番剧）。 */
export interface DownloadProbeEntry {
  index: number;
  id: string;
  title: string;
  duration: number;
  url: string;
  thumbnail?: string;
}

export interface DownloadProbeResult {
  kind: 'single' | 'playlist';
  id: string;
  title: string;
  uploader: string;
  duration: number;
  thumbnail: string;
  webpageUrl: string;
  entries: DownloadProbeEntry[];
}

export interface DownloadProgressEvent {
  requestId: string;
  percent: number;
  speed: string;
  eta: string;
  message: string;
}

export interface TabInfo {
  id: string;
  title: string;
  url: string;
  loading: boolean;
  active: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  favicon?: string;
  suspended: boolean;
  zoom: number;
  /** 该标签当前的播放倍速 */
  playbackRate?: number;
  /** 固定后排在普通标签之前 */
  pinned?: boolean;
  /** 正在出声 */
  audible?: boolean;
  /** 已静音 */
  muted?: boolean;
  /** 所属标签组 */
  groupId?: string;
  /** 当前页面检测到可播放的主视频（用于通用网页视频） */
  hasVideo?: boolean;
  /** 通用网页视频的指纹（标题/时长/视频地址），SPA 换片时用来刷新侧栏 */
  videoStamp?: string;
}

export interface TabGroup {
  id: string;
  name: string;
  color: 'blue' | 'green' | 'red' | 'yellow' | 'purple' | 'gray';
  collapsed: boolean;
}

export interface FindResult {
  tabId: string;
  activeMatchOrdinal: number;
  matches: number;
  finalUpdate: boolean;
}

export interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Section =
  | 'subtitles'
  | 'summary'
  | 'chat'
  | 'library'
  | `web:${string}`
  | `plugin:${string}`;

/** 侧栏里的自定义网页（如 DeepSeek、豆包）。 */
/** 侧栏面板顺序与显隐（内置 + 插件共用）。 */
export interface PanelLayout {
  order: string[];
  hidden: string[];
}

export interface SidebarPage {
  id: string;
  title: string;
  url: string;
}

/** 用户安装的 Chrome/Edge 扩展（解压目录形态）。 */
export interface BrowserExtensionItem {
  /** 流光生成的稳定 id，与 Chromium 扩展 id 无关。 */
  id: string;
  name: string;
  version: string;
  /** manifest_version：2 或 3 */
  manifestVersion: 2 | 3;
  /** 解压后的扩展目录绝对路径。 */
  path: string;
  enabled: boolean;
  addedAt: number;
}

/** 扩展列表 + 运行期状态（加载成功与否）。 */
export interface BrowserExtensionStatus extends BrowserExtensionItem {
  loaded: boolean;
  /** Chromium 分配的扩展 id；加载成功才有。 */
  chromeId: string;
  error: string;
}

/** 扩展管理页的一次读取结果。 */
export interface BrowserExtensionsState {
  enabled: boolean;
  items: BrowserExtensionStatus[];
}

export interface VideoPart {
  index: number;
  cid: number;
  title: string;
  duration: number;
}

export interface VideoPoint {
  title: string;
  start: number;
  end: number;
}

export interface PageInfo {
  ok?: boolean;
  kind: string;
  bvid: string | null;
  aid: number | null;
  cid: number | null;
  epId: number | null;
  seasonId: number | null;
  page: number;
  partTitle: string;
  parts: VideoPart[];
  title: string;
  owner: string;
  desc: string;
  duration: number;
  url: string;
  signature: string;
  cover?: string;
  stat?: { view: number; danmaku: number };
  pubdate?: number;
  /** 通用网页视频实际加载的媒体直链（优先音频），用于直接下载转写。 */
  mediaUrl?: string;
  /** B 站官方分段/章节（view_points）；有值时总结按它组织，不再让 AI 另造章节。 */
  viewPoints?: VideoPoint[];
}

export interface SubtitleTrack {
  lan: string;
  lanDoc: string;
  url: string;
  isAi: boolean;
  aiStatus: number | null;
  source: string;
}

export interface SubtitleDiagnostics {
  groups?: string[];
  sniffed?: unknown[];
  foreignTracks?: Array<{
    from?: string;
    cid?: string;
    lan?: string;
    source?: string;
    url?: string;
  }>;
  sniffCount?: number;
  staleSniffCount?: number;
  signatureChanged?: boolean;
  identityMismatch?: boolean;
  identityUnstable?: boolean;
  reason?: string;
  /** 官方 player/v2 返回的轨数（交叉核对） */
  apiTrackCount?: number;
  /** 因与官方接口不一致被丢弃的轨数 */
  apiFiltered?: number;
}

export interface SubtitleBundle {
  needLogin: boolean;
  tracks: SubtitleTrack[];
  sources: string[];
  errors: Array<{ source?: string; code?: number | string; message?: string }>;
  identity?: string;
  diagnostics?: SubtitleDiagnostics;
}

export interface SubtitleTrackCheck {
  url: string;
  lanDoc: string;
  source: string;
  isAi: boolean;
  lines: number;
  lastEnd: number;
  coverage: number;
  ok: boolean;
  reason: string;
}

export interface SubtitleLine {
  start: number;
  end: number;
  text: string;
}

export interface TrackBody {
  lines: SubtitleLine[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface LibraryVideo {
  id: number;
  bvid: string | null;
  cid: number | null;
  title: string;
  owner: string;
  duration: number;
  cover: string | null;
  url: string;
  /** video / youtube / page / podcast / local */
  kind: string;
  /** bilibili / youtube / web / podcast / local */
  source: string;
  createdAt: number;
  updatedAt: number;
  /** 最后一次保存总结的时间；null 表示尚未总结 */
  summaryUpdatedAt: number | null;
  summaryModel?: string;
  tags: string[];
  collections: string[];
  trackCount: number;
  lineCount: number;
  /** 当前条目全部字幕轨的字符数（用于批量成本预估） */
  chars: number;
}

export interface LibraryDuplicateGroup {
  key: string;
  reason: 'url' | 'title';
  videos: LibraryVideo[];
}

export interface LibraryTag {
  name: string;
  count: number;
}

export interface LibraryCollection {
  id: number;
  name: string;
  count: number;
}

export interface CollectionSummary {
  collectionId: number;
  content: string;
  model: string;
  itemCount: number;
  updatedAt: number;
}

export interface NoteVersionMeta {
  id: number;
  createdAt: number;
  chars: number;
}

export interface NoteVersion extends NoteVersionMeta {
  videoId: number;
  content: string;
}

export interface CollectionSummaryVersionMeta {
  id: number;
  model: string;
  itemCount: number;
  createdAt: number;
  chars: number;
}

export interface CollectionSummaryVersion extends CollectionSummaryVersionMeta {
  collectionId: number;
  content: string;
}

export interface ExportRecord {
  id: number;
  path: string;
  kind: string;
  title: string;
  createdAt: number;
}

export interface CollectionResolveItem {
  url: string;
  title: string;
  bvid: string;
  cid: number | null;
  page: number | null;
}

export interface CollectionResolveResult {
  kind: 'season' | 'pages' | 'single';
  title: string;
  total: number;
  items: CollectionResolveItem[];
  sourceUrl: string;
}

export interface LibraryStats {
  videos: number;
  tracks: number;
  segments: number;
  bytes: number;
}

export interface DiagnosticsLog {
  name: string;
  size: number;
  modified: number;
}

export type LocalUsageEvent =
  | 'app.launch'
  | 'main.open'
  | 'companion.open'
  | 'companion.dock'
  | 'companion.reveal'
  | 'companion.hide'
  | 'companion.send-page'
  | 'companion.send-chat'
  | 'icon.click'
  | 'profile.change';

export interface CompanionTabInfo {
  id: string;
  url: string;
  title: string;
  favicon: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  rate: number;
  zoom: number;
  audible: boolean;
  muted: boolean;
  suspended: boolean;
  error: string;
}

export type CompanionViewId = 'chat' | 'web' | 'tasks' | 'memo' | 'whiteboard' | 'transfer' | 'toolbox';

export type MemoColor = 'yellow' | 'pink' | 'blue' | 'green' | 'purple' | 'gray';

/** 随身窗口的笔记（沿用 memo 命名以兼容旧数据与 IPC）。 */
export interface MemoItem {
  id: number;
  title: string;
  content: string;
  color: MemoColor;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface MemoInput {
  title?: string;
  content?: string;
  color?: MemoColor;
  pinned?: boolean;
}

export interface MemoPatch {
  title?: string;
  content?: string;
  color?: MemoColor;
  pinned?: boolean;
}

/** 便签图片上传结果：主进程把图片落到 userData/memo-assets 后返回可渲染地址。 */
export interface MemoImageResult {
  /** shizi-memo://asset/<file>，可直接写进 Markdown 图片语法。 */
  url: string;
}

/** 笔记附件上传结果：文件落到 userData/memo-assets，Markdown 里用普通链接引用。 */
export interface MemoFileResult {
  url: string;
  name: string;
  size: number;
}

/** 笔记侧栏内嵌网页的状态；由主进程的 NoteWebManager 推送。 */
export interface NoteWebState {
  url: string;
  title: string;
  loading: boolean;
  canBack: boolean;
  canForward: boolean;
  error: string;
}

export interface CompanionTabsState {
  tabs: CompanionTabInfo[];
  activeId: string | null;
}

/** 随身窗口「任务 / 倒计时」条目：任务有开始与结束时间，倒计时只有目标时间。 */
export type AgendaKind = 'task' | 'countdown';

export type AgendaRepeat = 'daily' | 'weekly' | 'weekdays' | 'monthly' | 'interval';
export type AgendaRepeatUnit = 'day' | 'week' | 'month';

/** 完成后生成下一段，还是到点自动滚到下一段。 */
export type AgendaRepeatMode = 'complete' | 'schedule';

export interface AgendaSubtask {
  id: number;
  taskId: number;
  title: string;
  done: boolean;
  /** 父级子任务；根子任务为 null */
  parentId: number | null;
  /** 子任务的子任务 */
  children: AgendaSubtask[];
  createdAt: number;
  updatedAt: number;
}

export interface AgendaItem {
  id: number;
  kind: AgendaKind;
  title: string;
  /** 任务开始时间；倒计时为 null */
  startAt: number | null;
  /** 任务结束时间 / 倒计时目标时间 */
  endAt: number;
  done: boolean;
  /** 开始提醒是否已发（只对任务有意义） */
  startNotified: boolean;
  /** 结束 / 到点提醒是否已发 */
  endNotified: boolean;
  /** 提前多少分钟提醒：任务作用于开始，倒计时作用于目标时间 */
  leadMinutes: number;
  /** 任务重复规则；倒计时为 null */
  repeat: AgendaRepeat | null;
  /** interval 模式下每 N 个单位 */
  repeatInterval: number;
  repeatUnit: AgendaRepeatUnit;
  /** 重复任务的推进方式 */
  repeatMode: AgendaRepeatMode;
  /** 分组名，空串表示未分组 */
  group: string;
  tags: string[];
  /** 完成时间；未完成为 null，用于统计 */
  completedAt: number | null;
  subtasks: AgendaSubtask[];
  createdAt: number;
  updatedAt: number;
}

export interface AgendaInput {
  kind: AgendaKind;
  title: string;
  startAt?: number | null;
  endAt: number;
  leadMinutes?: number;
  repeat?: AgendaRepeat | null;
  repeatInterval?: number;
  repeatUnit?: AgendaRepeatUnit;
  repeatMode?: AgendaRepeatMode;
  group?: string;
  tags?: string[];
  /** 创建时抑制首次提醒（桌宠导入/存任务用） */
  silent?: boolean;
}

export interface AgendaPatch {
  title?: string;
  startAt?: number | null;
  endAt?: number;
  done?: boolean;
  leadMinutes?: number;
  repeat?: AgendaRepeat | null;
  repeatInterval?: number;
  repeatUnit?: AgendaRepeatUnit;
  repeatMode?: AgendaRepeatMode;
  group?: string;
  tags?: string[];
}

export type FocusMode = 'timer' | 'pomodoro';
export type FocusPhase = 'work' | 'short' | 'long';

export interface FocusState {
  mode: FocusMode;
  /** 计时器设定的分钟数 */
  timerMinutes: number;
  /** 番茄钟自定义时长（分钟） */
  workMinutes: number;
  shortMinutes: number;
  longMinutes: number;
  running: boolean;
  /** 番茄钟阶段；计时器固定 work */
  phase: FocusPhase;
  rounds: number;
  /** 暂停时剩余毫秒；运行时由主进程按 startedAt 换算 */
  remainingMs: number;
  startedAt: number | null;
  /** 今天 / 最近 7 天已完成的专注秒数 */
  todayFocusSeconds: number;
  weekFocusSeconds: number;
}

export interface AgendaDayStats {
  /** YYYY-MM-DD（本地日期） */
  date: string;
  tasksDone: number;
  countdownsDone: number;
  /** 当天完成的倒计时计划时长（秒） */
  countdownSeconds: number;
  focusSeconds: number;
}

export interface AgendaStats {
  days: AgendaDayStats[];
  openTasks: number;
  totalTasksDone: number;
  todayFocusSeconds: number;
  weekFocusSeconds: number;
  todayCountdownSeconds: number;
  weekCountdownSeconds: number;
  totalCountdownSeconds: number;
}

export interface LocalUsageStats {
  firstSeenAt: string;
  updatedAt: string;
  totals: Partial<Record<LocalUsageEvent, number>>;
  /** 最近 30 天，按日期倒序。 */
  days: Array<{ day: string; totals: Partial<Record<LocalUsageEvent, number>> }>;
  meta: { startSurface: 'main' | 'companion'; packaged: boolean };
}

export interface DiagnosticsInfo {
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  dataDir: string;
  settingsPath: string;
  dbPath: string;
  logs: DiagnosticsLog[];
  library: LibraryStats;
  localUsage?: LocalUsageStats;
}

export interface LibraryList {
  videos: LibraryVideo[];
  stats: LibraryStats;
  /** 库内视频总数（videos 可能因分页上限被截断） */
  total: number;
}

export interface LibraryNote {
  videoId: number;
  content: string;
  updatedAt: number;
}

export interface LibraryDetail {
  video: LibraryVideo;
  /** 没有入库字幕时（只存过总结）为 null */
  bundle: LibraryBundle | null;
  summary: StoredSummary | null;
  note: LibraryNote | null;
}

export type LibrarySort = 'updated' | 'created' | 'title' | 'duration';

export interface TrashItem {
  id: number;
  videoId: number;
  title: string;
  owner: string;
  trackCount: number;
  lineCount: number;
  hasSummary: boolean;
  hasNote: boolean;
  deletedAt: number;
}

export interface HistoryEntry {
  id: number;
  url: string;
  title: string;
  favicon: string | null;
  visitedAt: number;
}

export interface Bookmark {
  id: number;
  url: string;
  title: string;
  favicon: string | null;
  /** 所属文件夹；'' 表示书签栏 */
  folder: string;
  createdAt: number;
}

/** 稍后阅读（阅读清单）里的一条。 */
export interface ReadingItem {
  id: number;
  url: string;
  title: string;
  favicon: string | null;
  addedAt: number;
  /** 为空表示未读 */
  readAt: number | null;
}

export interface BookmarkFolder {
  name: string;
  createdAt: number;
  /** 文件夹内的书签数量 */
  count: number;
}

export type DownloadState = 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused';

export interface DownloadRecord {
  id: number;
  url: string;
  filename: string;
  path: string;
  state: DownloadState;
  total: number;
  received: number;
  startedAt: number;
  finishedAt: number | null;
}

export interface PodcastEpisode {
  id: string;
  title: string;
  audioUrl: string;
  pageUrl: string;
  duration: number;
  pubDate: number | null;
}

export interface PodcastFeed {
  title: string;
  description: string;
  episodes: PodcastEpisode[];
}

export type JobType =
  | 'summary'
  | 'asr'
  | 'translate'
  | 'optimize'
  | 'batch-summary'
  | 'url-batch'
  | 'collection-summary'
  | 'synthesize'
  | 'batch-synthesize'
  | 'online-download'
  | 'dub'
  | 'local-transcribe';

export type JobStatus = 'running' | 'paused' | 'done' | 'failed' | 'cancelled';

export type JobItemStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface JobItem {
  targetId: string;
  title: string;
  status: JobItemStatus;
  progress: number;
  message: string;
  error: string | null;
  updatedAt: number;
}

export interface JobRecord {
  id: string;
  type: JobType;
  title: string;
  status: JobStatus;
  progress: number;
  message: string;
  error: string | null;
  /** 任务参数（例如链接批量是否顺带总结），供“重试失败项”使用 */
  metaJson: string | null;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
  items: JobItem[];
}

export interface LibraryHistoryItem {
  id: number;
  videoId: number;
  bvid: string | null;
  cid: number | null;
  title: string;
  owner: string;
  url: string;
  model: string;
  content: string;
  updatedAt: number;
}

export interface LibraryTranscriptionItem {
  videoId: number;
  bvid: string | null;
  title: string;
  owner: string;
  url: string;
  trackCount: number;
  lineCount: number;
  updatedAt: number;
  lanDoc: string;
}

export interface LibraryBundle {
  info: PageInfo;
  track: SubtitleTrack;
  lines: SubtitleLine[];
}

export interface Chapter {
  start: number;
  end: number;
  title: string;
}

export interface QualityIssue {
  code: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  lineIndex?: number;
  start?: number;
  end?: number;
}

export interface QualityStats {
  lines: number;
  duration: number;
  coverage: number;
  charsPerSecond: number;
}

export interface QualityReport {
  issues: QualityIssue[];
  stats: QualityStats;
}

export interface BatchProgressEvent {
  requestId: string;
  percent: number;
  message: string;
}

export interface BatchDoneEvent {
  requestId: string;
  succeeded: number;
  failed: Array<{ videoId: number; title: string; error: string }>;
  /** 用户主动停止：已完成的条目仍然有效 */
  cancelled?: boolean;
}

export interface BatchErrorEvent {
  requestId: string;
  error: string;
}

export interface UrlBatchProgressEvent {
  requestId: string;
  index: number;
  total: number;
  url: string;
  title: string;
  stage: string;
  percent: number;
}

export interface UrlBatchDoneEvent {
  requestId: string;
  succeeded: number;
  failed: Array<{ url: string; title?: string; error: string }>;
  cancelled?: boolean;
}

export interface UrlBatchErrorEvent {
  requestId: string;
  error: string;
}

export interface LibraryIngestPayload {
  info: PageInfo;
  track: SubtitleTrack;
  lines: SubtitleLine[];
}

export interface LibraryIngestResult {
  videoId: number;
  trackId: number;
  lineCount: number;
  created: boolean;
}

export interface LibrarySearchMatch {
  videoId: number;
  bvid: string | null;
  title: string;
  owner: string;
  cover: string | null;
  url: string;
  start: number;
  end: number;
  text: string;
  lanDoc: string;
}

export interface LibrarySearchResult {
  query: string;
  /** 字幕正文命中的总条数 */
  total: number;
  matches: LibrarySearchMatch[];
  /** 标题 / UP 名命中的视频（字幕正文之外的第二类结果） */
  videos: LibraryVideo[];
  mode: 'fts' | 'like';
}

export interface SummarySearchHit {
  videoId: number;
  title: string;
  owner: string;
  url: string;
  bvid: string | null;
  cid: number | null;
  updatedAt: number;
  snippet: string;
}

export interface CollectionSearchHit {
  collectionId: number;
  name: string;
  snippet: string;
  updatedAt: number;
}

export interface GlobalSearchResult {
  query: string;
  items: LibraryVideo[];
  lines: LibrarySearchMatch[];
  summaries: SummarySearchHit[];
  collections: CollectionSearchHit[];
  total: number;
}

export interface AiPlatform {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  models?: string[];
  homepage?: string;
  keyUrl?: string;
  kind?: string;
  /** 额外 API Key：主 Key 触发限流/额度时按顺序轮换（可选） */
  extraKeys?: string[];
  /** Azure OpenAI 的 api-version（kind=azure 时使用） */
  apiVersion?: string;
  /** 是否在模型选择/对比里启用；默认 true，当前平台不可停用 */
  enabled?: boolean;
}

/** 可以单独指定模型的 AI 任务；没配置就跟随「当前平台」。 */
export type AiTask =
  | 'chat'
  | 'summary'
  | 'translate'
  | 'proofread'
  | 'chapters'
  | 'verify'
  | 'quick'
  | 'ocr'
  | 'tts'
  | 'image';

export interface AiTaskModel {
  /** 平台 id；空字符串表示沿用当前平台，只覆盖模型名 */
  platformId: string;
  model: string;
}

/** 助手档案：提示词 + 模型 + 技能 + 工具 + 联网，一次性套用到对话。 */
export interface AssistantProfile {
  id: string;
  name: string;
  icon: string;
  description: string;
  prompt: string;
  /** 空 = 跟随任务槽位/当前平台 */
  platformId: string;
  /** 空 = 用平台的默认模型 */
  model: string;
  skillIds: string[];
  toolMode: 'all' | 'none' | 'custom';
  toolIds: string[];
  web: boolean;
  temperature: number | null;
  maxTokens: number | null;
}

/** 一次 AI 请求的 token 用量（由服务端返回，缺失时不记录）。 */
export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  /** 命中缓存的输入 token（Anthropic cache_read_input_tokens 等） */
  cacheReadTokens?: number;
}

export interface UsageEvent {
  id: number;
  createdAt: number;
  task: AiTask;
  platformId: string;
  platformName: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

export interface UsageAggregate {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

export interface UsageSummary {
  totals: UsageAggregate;
  byModel: Array<UsageAggregate & { model: string }>;
  byPlatform: Array<UsageAggregate & { platformId: string; platformName: string }>;
  byTask: Array<UsageAggregate & { task: AiTask }>;
  byDay: Array<UsageAggregate & { day: string }>;
  /** 平台 × 模型：渲染层按价格表算平台成本用。 */
  byPlatformModel: Array<
    UsageAggregate & { platformId: string; platformName: string; model: string }
  >;
  /** 任务 × 模型：渲染层按价格表算任务成本用。 */
  byTaskModel: Array<UsageAggregate & { task: AiTask; model: string }>;
  /** 日期 × 模型：渲染层按价格表算每日成本（热力图）用。 */
  byDayModel: Array<UsageAggregate & { day: string; model: string }>;
}

export interface ModelPrice {
  /** 每 100 万输入 token 的价格（人民币） */
  input: number;
  /** 每 100 万输出 token 的价格（人民币） */
  output: number;
}

export interface ChatConversation {
  id: number;
  title: string;
  videoKey: string;
  videoTitle: string;
  profileId: string;
  /** 会话级模型覆盖；空 = 跟随默认 */
  platformId?: string;
  model?: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
}

export interface ChatAttachment {
  name: string;
  chars: number;
  text: string;
}

export interface StoredChatMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  reasoning: string;
  model: string;
  images: string[];
  sources: WebReference[];
  webEngine: string;
  webNotice: string;
  tools: ChatToolRecord[];
  attachments: ChatAttachment[];
  compare?: ChatCompareResult[];
  /** 该条回答的实际 token 用量（服务端返回时才有） */
  usage?: AiUsage;
  /** 是否收藏 */
  favorite?: boolean;
  createdAt: number;
}

export interface FavoriteChatMessage extends StoredChatMessage {
  conversationTitle: string;
}

export interface ChatMessageSearchHit {
  messageId: number;
  conversationId: number;
  conversationTitle: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
}

export interface ChatCompressionSummary {
  summary: string;
  covered: number;
}

export interface ConversationUsageSummary {
  conversationId: number;
  title: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

export type TtsEngine = 'edge' | 'sapi' | 'openai';

export interface ImageSettings {
  enabled: boolean;
  /** openai = OpenAI 兼容 /images/generations（OpenAI/硅基流动/LocalAI）；a1111 = SD WebUI；comfyui = 本地工作流 */
  provider: 'openai' | 'a1111' | 'comfyui';
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 例如 1024x1024 */
  size: string;
  steps: number;
  /** ComfyUI API 格式工作流（JSON） */
  workflow: string;
}

export interface TtsSettings {
  enabled: boolean;
  engine: TtsEngine;
  /** edge: zh-CN-XiaoxiaoNeural；sapi: 系统音色名；openai: alloy 等 */
  voice: string;
  /** 0.5–2.0 */
  rate: number;
  /** 0–100 */
  volume: number;
  /** 自动朗读哪些内容 */
  autoRead: {
    chat: boolean;
    summary: boolean;
    note: boolean;
  };
  /** OpenAI 兼容 /audio/speech */
  openai: {
    baseUrl: string;
    apiKey: string;
    model: string;
    voice: string;
  };
}

export interface McpServer {
  id: string;
  name: string;
  url: string;
  token: string;
  headers: Record<string, string>;
  enabled: boolean;
  transport: 'http' | 'sse' | 'stdio';
  /** stdio：可执行文件（例如 npx / uvx / node / python） */
  command?: string;
  /** stdio：参数列表 */
  args?: string[];
  /** stdio：工作目录 */
  cwd?: string;
  /** stdio：额外环境变量 */
  env?: Record<string, string>;
  /** 只允许这些工具；空数组 = 全部允许 */
  toolNames?: string[];
  /** OAuth 授权得到的 token（仅 HTTP/SSE） */
  oauth?: McpOAuth;
  /** 已订阅的资源 URI */
  subscriptions?: string[];
}

export interface McpOAuth {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  tokenEndpoint: string;
  clientId: string;
  scope?: string;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema?: unknown;
}

export interface McpResourceUpdate {
  serverId: string;
  uri: string;
  content: string;
  at: number;
}

export interface McpResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpPrompt {
  name: string;
  description: string;
  arguments: Array<{ name: string; description: string; required: boolean }>;
}

export interface SkillIndexEntry {
  id: string;
  name: string;
  description: string;
  icon?: string;
  category?: string;
  version?: string;
  author?: string;
  url: string;
}

export interface SkillItem {
  id: string;
  name: string;
  description: string;
  icon: string;
  body: string;
  enabled: boolean;
  source: 'builtin' | 'manual' | 'file';
  /** 从链接导入时的原始地址，用于检查更新 */
  sourceUrl?: string;
  /** 分类（内置技能库/手动） */
  category?: string;
}

export interface AsrPlatform {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  models?: string[];
  homepage?: string;
  keyUrl?: string;
  transport?: AsrTransport;
  paramStyle?: 'auto' | 'minimal' | 'full';
  audioFormat?: AsrFormat;
  keyField?: string;
  /** 默认走 HTTP 平台；local-whisper 表示调用本机 whisper.cpp */
  kind?: 'http' | 'local-whisper';
  /** 本地 whisper.cpp 可执行文件（whisper-cli.exe） */
  localExe?: string;
  /** 本地 ggml 模型文件 */
  localModel?: string;
}

export interface SearchPlatform {
  id: string;
  name: string;
  kind: string;
  baseUrl: string;
  apiKey: string;
  homepage?: string;
  keyUrl?: string;
  reuseAiKey?: string;
}

export interface SearchSettings {
  enabled: boolean;
  activeId: string;
  platforms: SearchPlatform[];
  /** URL 获取服务商：决定 web_fetch 用内置抓取还是 Jina/Tavily/Exa/Firecrawl */
  fetchPlatforms?: SearchPlatform[];
  fetchActiveId?: string;
  /** 优先使用模型内置 Web 工具（Gemini google_search / Claude web_search） */
  preferModelWeb?: boolean;
  maxResults: number;
  /** 单次总结最多允许几次 web_search（1-20） */
  toolSearchLimit?: number;
  /** 单次总结最多允许几次 web_fetch（1-10） */
  toolFetchLimit?: number;
  /** 工具循环最多轮次（1-20） */
  toolMaxRounds?: number;
  includeContent: boolean;
  timeRange: SearchTimeRange;
  verify: boolean;
  keylessFallback: boolean;
  /** 无 Key 兜底引擎顺序：exa / anysearch / searxng */
  keylessOrder: string[];
  cacheMinutes: number;
  autoSearchOnChat: boolean;
  /** 自动联网时用一次小 AI 调用判断要不要检索（默认只用规则） */
  autoSearchAi: boolean;
  /** 对话联网默认值迁移版本（内部字段） */
  chatWebDefaultVersion?: number;
  /** 对话检索证据量迁移版本（内部字段） */
  chatEvidenceVersion?: number;
  alwaysSearchOnChat: boolean;
  useVideoMeta: boolean;
  useComments: boolean;
  /** 抓取网页正文替换摘要（慢一些，但证据更完整） */
  fetchPages: boolean;
  /** 每条结果保留的字符数（截断，避免撑爆 token） */
  snippetChars: number;
  /** 搜索结果压缩方式：truncate = 截断；none = 不压缩、保留完整摘要 */
  snippetMode?: 'truncate' | 'none';
  /** 域名黑名单：每行一个，支持 * 通配与 /正则/ */
  blacklist: string[];
  /** 对话联网的检索计划条数（1-4，默认 3） */
  planQueries: number;
  /** 对话联网时读取几篇正文（1-10，默认 2） */
  chatReadPages?: number;
  /** 热门评论条数（1-30，默认 12） */
  hotCommentCount?: number;
}

export type AsrTransport = 'auto' | 'multipart' | 'base64-json' | 'chat-audio';
export type AsrFormat = 'auto' | 'm4a' | 'wav';

export interface AsrSettings {
  activeId: string;
  platforms: AsrPlatform[];
  language: string;
  chunkSeconds: number;
  transport: AsrTransport;
  audioFormat: AsrFormat;
  concurrency: number;
  timeoutSeconds: number;
  maxFileMb: number;
  overlapSeconds: number;
  /** 本地 whisper.cpp 线程数 */
  localThreads: number;
  autoOptimizeAfter: boolean;
  autoApplyAfter: boolean;
}

export interface PromptTemplate {
  id: string;
  name: string;
  text: string;
}

export type SearchTimeRange = 'any' | 'year' | 'month' | 'week';

export interface WebReference {
  title: string;
  url: string;
  snippet: string;
  /** 可注册域（如 example.com），由检索层补全 */
  site?: string;
  /** 发布时间（ISO 字符串或原始文本） */
  date?: string | null;
  /** 搜索接口给出的站点权威性（0-4，有就带） */
  authority?: number;
  /** 搜索接口给出的排序分（0-3，有就带） */
  rerank?: number;
  /** 正文实际读取方式（由 web 读取层补充） */
  via?: string;
  rendered?: boolean;
  /** 给模型读的长摘要，优先于 snippet */
  summary?: string;
  /** 抓取到的网页正文 */
  content?: string;
  /** 由域名推导的来源类型 */
  sourceType?: 'official' | 'paper' | 'repo' | 'news' | 'forum' | 'blog' | 'other';
  /** 本轮引用 id（[n] 映射用） */
  citeId?: string;
}

export type VerifyVerdict = 'support' | 'refute' | 'irrelevant';

export interface VerifiedReference extends WebReference {
  verdict?: VerifyVerdict;
  /** 可注册域，用于「多来源一致 / 冲突」统计 */
  site?: string;
  consistency?: 'multi' | 'single' | 'conflict';
}

export interface VerificationItem {
  label?: string;
  query: string;
  line: string;
  context?: string;
  references: VerifiedReference[];
}

export interface WebSearchMetric {
  at: number;
  queries: string[];
  engine: string;
  fallback: boolean;
  cached: boolean;
  raw: number;
  deduped: number;
  fetched: number;
  elapsedMs: number;
  failures: number;
}

export interface WebSearchStats {
  count: number;
  avgLatency: number;
  dedupeRate: number;
  failureRate: number;
  fetched: number;
  lastAt: number | null;
}

export interface WebSearchDiagnostics {
  stats: WebSearchStats;
  recent: WebSearchMetric[];
  cacheSize: number;
}

export interface VerificationSummary {
  items: VerificationItem[];
  /** 本次实际检索到的外部资料（总结侧「外部资料」面板） */
  sources?: WebReference[];
  references: VerifiedReference[];
  supplements: string[];
  attempted: number;
  failed: number;
  judged: boolean;
  dropped: number;
  error?: string;
  /** 非致命提示（例如语义判定返回格式异常，证据已保留） */
  note?: string;
  /** 本次使用的检索平台名 */
  engine?: string;
}

export interface CorrectionRule {
  id: string;
  pattern: string;
  replacement: string;
  regex: boolean;
  caseSensitive: boolean;
}

export interface CorrectionRuleGroup {
  id: string;
  name: string;
  enabled: boolean;
  rules: CorrectionRule[];
}

export interface GlossaryTerm {
  id: string;
  from: string;
  to: string;
  note: string;
}

export type ThemeMode = 'system' | 'light' | 'dark';
export interface SiteMeta {
  url: string;
  title: string;
  description: string;
  icon: string;
}

export interface StartFolder {
  /** 所属分组；空字符串表示未分组 */
  group?: string;
  name: string;
}

export interface StartShortcut {
  id: string;
  label: string;
  url: string;
  /** 分组名，例如 常用 / 学习 / 工具 */
  group?: string;
  /** 一句话说明，显示在详情与悬停提示里 */
  desc?: string;
  /** 标签，用于筛选（最多 6 个） */
  tags?: string[];
  /** 所属文件夹；同一分组内同名文件夹会合并 */
  folder?: string;
}

/** 起始页自定义壁纸来源：file 存 IndexedDB，url 走远程直链。 */
export interface StartWallpaperMedia {
  kind: 'image' | 'gif' | 'video';
  source: 'file' | 'url';
  url?: string;
}

export interface PetTodo {
  id: number;
  text: string;
  done: boolean;
  /** 提醒时间（毫秒时间戳） */
  dueAt?: number;
  /** 是否已经提醒过 */
  notified?: boolean;
}

export type PetTheme = 'sakura' | 'mint' | 'sunset' | 'midnight' | 'graphite';
export type PetClickAction = 'chat' | 'screenshot' | 'none';
export type PetDoubleClickAction = 'main' | 'screenshot' | 'none';
export type PetStartCorner =
  | 'remember'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-right'
  | 'top-left';

export type BrowserToolbarItemId =
  | 'speed'
  | 'bookmark'
  | 'startFavorite'
  | 'downloads'
  | 'library'
  | 'home'
  | 'zoom'
  | 'dark'
  | 'settings';

export interface BrowserToolbarSettings {
  back: boolean;
  forward: boolean;
  reload: boolean;
  engine: boolean;
  speed: boolean;
  /** 地址栏缩放百分比按钮 */
  zoom: boolean;
  bookmark: boolean;
  /** 一键收藏当前网页为起始页快捷方式 */
  startFavorite: boolean;
  library: boolean;
  home: boolean;
  /** 下载按钮（带进行中数量角标） */
  downloads: boolean;
  /** 网页深色模式按钮 */
  dark: boolean;
  settings: boolean;
  menu: boolean;
  /** 右侧工具栏按钮顺序（拖动排序） */
  order: BrowserToolbarItemId[];
  /** 被隐藏的按钮；隐藏后进入「更多」菜单 */
  hidden: BrowserToolbarItemId[];
}

export interface AppSettings {
  general: {
    theme: ThemeMode;
    /** 主窗口始终置顶，方便同时操作其他软件 */
    alwaysOnTop: boolean;
    /** 紧凑布局迁移版本（内部字段）：把旧默认宽度收窄一次 */
    compactLayoutVersion?: number;

    closeToTray: boolean;
    /** 用户在关闭确认框里勾选“记住我的选择”后为 true；之后按 closeToTray 直接执行，不再弹窗 */
    closeRemembered: boolean;
    suspendMinutes: number;
    cacheSubtitles: boolean;
    /** 字幕正文缓存天数（0 = 不缓存） */
    subtitleCacheDays: number;
    fontScale: number;
    sidebarWidth: number;
    /** 侧栏内容字号倍率（只影响侧栏，不影响主界面） */
    sidebarFontScale: number;
    sidebarPosition: 'left' | 'right';
    /** 标签栏放左侧（纵向） */
    verticalTabs: boolean;
    verticalTabsWidth: number;
    verticalTabsCollapsed: boolean;
    /** 顶部地址栏按钮显示配置 */
    browserToolbar: BrowserToolbarSettings;
    /** 地址栏下方的书签栏 */
    bookmarkBar: boolean;
    /** 侧栏面板顺序与显隐 */
    panelLayout: PanelLayout;
    sidebarCollapsed: boolean;
    /** 侧栏网页：预置 + 用户自定义 */
    sidebarPages: SidebarPage[];
    /** 预置站点版本；升级时只补新增站点，不复活用户删掉的 */
    sidebarPresetRev: number;
    autoFollow: boolean;
    /** 默认播放倍速（没有站点规则时使用） */
    mediaRate: number;
    /** 按站点记住倍速 */
    mediaRememberSite: boolean;
    /** 已记住的站点倍速：hostname -> rate */
    mediaSiteRates: Record<string, number>;
    /** 变速不变调（preservesPitch） */
    mediaPreservePitch: boolean;
    /** 单键调速 A / S / D（默认关闭，避免和 B 站 D 键冲突） */
    mediaSingleKey: boolean;
    /** 网页内显示悬浮倍速角标 */
    mediaWidget: boolean;
    /** 首次使用向导是否已完成 */
    wizardDone: boolean;
    /** 退出时记住标签页，下次启动恢复（由 startupMode 派生，保留给旧代码） */
    restoreSession: boolean;
    /** 启动行为：起始页 / 恢复上次会话 / 打开指定网页 */
    startupMode: 'start' | 'restore' | 'url';
    /** startupMode = 'url' 时启动打开的网址 */
    startupUrl: string;
    /** 主页按钮网址；留空表示起始页 */
    homeUrl: string;
    /** 浏览器下载完成后弹系统通知 */
    downloadNotify: boolean;
    /** 下载完成后自动复制到中转站，方便挑选和分享 */
    downloadToTransfer: boolean;
    /** 任务 / 倒计时 / 专注到点时播放提示音 */
    reminderSound: boolean;
    /** 拦截常见统计/广告跟踪域名（默认关闭，可随时关掉） */
    blockTrackers: boolean;
    /** 关闭 GPU 合成（播放视频卡顿时使用，重启生效） */
    disableGpuCompositing?: boolean;
    /** 让网页优先使用 H.264，避开 AV1/HEVC 软解（重开标签生效） */
    forceAvc?: boolean;
    /** B 站兼容模式：播放时隐藏控制条，缓解该页的点击延迟（默认关） */
    bilibiliCompat?: boolean;
    /** 随身窗口最后一次位置与大小（贴边收起时记的是呼出位置） */
    companionBounds?: { x: number; y: number; width: number; height: number };
    /** 启动后先打开哪个窗口：主窗口 / 随身窗口 */
    startSurface: 'main' | 'companion';
    /** 随身窗口贴边收起为一条细边，悬停呼出 */
    companionEdgeDock: boolean;
    /** 随身窗口记住的停靠边 */
    companionDockEdge: 'left' | 'right' | 'top' | 'bottom';
    /** 启动/打开随身窗口时恢复上次的标签页 */
    companionRestoreTabs?: boolean;
    /** 随身窗口按站点记住的缩放：origin -> zoom */
    companionSiteZoom?: Record<string, number>;
    /** 随身窗口顶部三个视图的显示顺序 */
    companionViewOrder?: CompanionViewId[];
    /** 随身窗口里被用户关掉的视图 */
    companionHiddenViews?: CompanionViewId[];
    /** 网页内选中文字时显示解释/翻译/总结工具条 */
    selectionToolbar: boolean;
    /** 桌面宠物悬浮窗 */
    petEnabled: boolean;
    /** 宠物窗口位置（0 表示自动放在右下角） */
    petX: number;
    /** 桌宠大小（px） */
    petSize: number;
    /** 桌宠不透明度 0.4–1 */
    petOpacity: number;
    /** 点击音效 */
    petSound: boolean;
    /** 空闲自言自语 */
    petIdleTalk: boolean;
    /** 窗口置顶 */
    petAlwaysOnTop: boolean;
    /** 桌宠配色主题 */
    petTheme: PetTheme;
    /** 呼吸/眨眼/浮动等动效 */
    petMotion: boolean;
    /** 拖拽松手吸附屏幕边缘 */
    petSnap: boolean;
    /** 单击本体 */
    petClickAction: PetClickAction;
    /** 双击本体 */
    petDoubleClickAction: PetDoubleClickAction;
    /** 空闲自言自语间隔（分钟，0 = 关闭） */
    petIdleTalkMinutes: number;
    /** 无操作后睡觉（分钟，0 = 不睡） */
    petSleepMinutes: number;
    /** 点击音效音量 0–100 */
    petSoundVolume: number;
    /** 朗读语速 0.6–2 */
    petSpeechRate: number;
    /** 启动时的位置 */
    petStartCorner: PetStartCorner;
    /** 全局截图快捷键 Ctrl+Alt+S */
    petShortcut: boolean;
    /** 气泡里显示的名字 */
    petName: string;
    /** 对话气泡宽度（px） */
    petBubbleWidth: number;
    /** 对话气泡高度（px） */
    petBubbleHeight: number;
    /** 拖动松手后带惯性（甩出去会滑一段） */
    petThrow: boolean;
    /** 气泡里显示哪些按钮（见 PET_BUTTONS） */
    petButtons: string[];
    /** 贴边停靠：none / 左 / 右 */
    petDock: 'none' | 'left' | 'right';
    /** 停靠后自动藏到屏幕边缘，悬停探出 */
    petPeek: boolean;
    /** 全屏时自动隐藏桌宠 */
    petHideFullscreen: boolean;
    /** 截图压缩档位 */
    petShotQuality: 'clear' | 'small';
    /** 语音提问快捷键 */
    petVoiceShortcut: boolean;
    /** 打开对话快捷键 */
    petChatShortcut: boolean;
    /** 应用内快捷键覆盖：动作 id → 存储格式（例如 Ctrl+Shift+Digit3） */
    shortcuts: Record<string, string>;
    /** 翻译：批间带前后文 */
    translateContext: boolean;
    /** 翻译：译完后让 AI 对照原文反思一次 */
    translateReflect: boolean;
    /** 翻译并发批数（1-3） */
    translateConcurrency: number;
    /** 翻译：LLM 不可用/失败时用免费 MyMemory 翻译兜底 */
    translateFreeFallback: boolean;
    /** 成片默认样式 */
    subtitleStyle: SubtitleStyle;
    /** 成片样式预设（最多 12 个） */
    subtitlePresets: Array<{ name: string; style: SubtitleStyle }>;
    /** 字幕面板工具栏显示的按钮 id */
    subtitleToolbar: string[];
    /** 桌宠待办（挂件里的小清单，存设置里避免清缓存丢失） */
    petTodos: PetTodo[];
    petY: number;
    /** 地址栏/起始页搜索用哪个引擎（默认必应，浏览器式） */
    searchEngine: SearchEngineId;
    /** 老配置的搜索引擎默认值迁移标记 */
    searchEngineMigrated: boolean;
    /** 起始页自定义快捷方式 */
    startShortcuts: StartShortcut[];
    /** 起始页壁纸主题 */
    startWallpaper: 'aurora' | 'midnight' | 'paper' | 'mint' | 'peach' | 'bing';
    /** 自定义壁纸（压缩后的 dataURL；旧字段，GIF/视频改用 startWallpaperMedia） */
    startWallpaperImage: string;
    /** 自定义壁纸的文件/直链来源 */
    startWallpaperMedia?: StartWallpaperMedia;
    /** 从必应图库选中的图片（为空时用当天每日一图） */
    startBingImage?: string;
    startBingCopyright?: string;
    /** 起始页天气小组件 */
    startWeather: boolean;
    /** 天气城市 */
    startCity: string;
    /** 每个站点记住的网页缩放（hostname -> 0.5–3，1 = 100%） */
    siteZoom?: Record<string, number>;
    /** 不启用网页深色的站点（hostname） */
    siteDarkDisabled?: string[];
    /** 显式创建的起始页文件夹（允许空文件夹） */
    startFolders?: StartFolder[];
    /** 分组显示顺序 */
    startGroupOrder?: string[];
    /** 文件夹显示顺序（group\u0000name） */
    startFolderOrder?: string[];
    /** 起始页热搜小组件 */
    startHotSearch: boolean;
    /** 云同步文件夹（OneDrive/坚果云等本地同步目录） */
    syncFolder: string;
    /** 开机自启动 */
    autoStart: boolean;
    /** searchEngine=custom 时的 URL 模板，必须包含 {q} */
    searchEngineCustom: string;
    /** 应用级代理：影响内置浏览器与 AI/搜索请求 */
    proxy: {
      mode: 'system' | 'custom' | 'none';
      /** custom 时的代理规则，例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:1080 */
      url: string;
      /** 绕过代理的地址，逗号分隔 */
      bypass: string;
    };
    /** 全局语音听写：热键说话，识别后粘贴到前台应用 */
    dictation: {
      enabled: boolean;
      accelerator: string;
      /** 识别后自动模拟 Ctrl+V */
      autoPaste: boolean;
    };
    /** 主题强调色（#rrggbb），colorScheme=custom 时生效 */
    accentColor: string;
    /** 预设配色 id（见 shared/colorSchemes.ts）；custom 使用 accentColor */
    colorScheme: string;
    /** 界面密度 */
    density: 'comfortable' | 'compact';
    /** 自定义 CSS（追加到界面） */
    customCss: string;
    /** 界面圆角（px） */
    uiRadius: number;
    /** 毛玻璃面板（默认关闭：实色更干净，也不吃 GPU） */
    uiGlass: boolean;
    /** 一次性迁移：默认关闭毛玻璃，老配置第一次启动时重置一次 */
    uiGlassDefaultOffRev?: number;
    /** 界面动效 */
    uiMotion: boolean;
    /** 在线视频下载默认选项 */
    download: DownloadSettings;
    /** 鼠标轮盘 */
    radial: RadialSettings;
  };
  ai: {
    activeId: string;
    /** 对话/总结默认模型；可来自任意已启用服务商 */
    defaultModel?: AiTaskModel;
    platforms: AiPlatform[];
    /** 非对话任务（总结/抽取等）的温度 */
    temperature: number;
    /** 对话温度；默认更高，回答更自然 */
    chatTemperature: number;
    maxTokens: number;
    /** 当前对话累计 token 预算（0 = 不限） */
    chatBudgetTokens: number;
    /** 输出上限默认值的迁移版本（内部字段） */
    maxTokensVersion?: number;
    /** 对话过长时自动把较早消息压缩成摘要 */
    contextAutoCompress: boolean;
    /** 压缩时保留最近多少条消息 */
    contextKeepRecent: number;
    /** 超过多少估算 token 触发压缩 */
    contextCompressTokens: number;
    /** 对话输入框 / 命令面板里的常用指令 */
    chatPrompts: PromptTemplate[];
    stream: boolean;
    preProofread: boolean;
    sendOnEnter: boolean;
    expandReasoning: boolean;
    presetVersion: number;
    /** 允许模型调用本地只读工具（搜库/读条目） */
    appTools: boolean;
    /** 按任务覆盖平台/模型（在对应功能的设置里配置）；缺省跟随当前平台 */
    taskModels: Partial<Record<AiTask, AiTaskModel>>;
    /** 助手档案 */
    profiles: AssistantProfile[];
    /** 按「平台/模型」覆盖自动识别的能力（图片/音频） */
    capabilities: Record<string, {
      vision?: boolean;
      audio?: boolean;
      /** 是否支持模型内置联网 */
      web?: boolean;
      /** 手动覆盖上下文窗口（token） */
      contextWindow?: number;
    }>;
  };
  usage: {
    /** 记录 token 用量（关闭后不再写库） */
    enabled: boolean;
    /** 用户覆盖的模型价格（每 100 万 token，人民币） */
    prices: Record<string, ModelPrice>;
  };
  tts: TtsSettings;
  image: ImageSettings;
  ocr: {
    /** system = Windows 自带 OCR；paddle = 自建 PaddleOCR；ai = 视觉大模型（使用当前 AI 平台与模型） */
    engine: 'system' | 'paddle' | 'ai';
    /** Windows OCR 语言标签（auto 用系统默认） */
    lang: string;
    /** PaddleOCR 服务地址（POST { image: base64 } → { text } 或 Paddle 常见结构） */
    paddleUrl: string;
  };
  knowledge: {
    enabled: boolean;
    /** platform = 走 AI 平台的 /embeddings；local = 内置本地向量模型（离线） */
    provider: 'platform' | 'local';
    /** 空 = 使用当前 AI 平台（必须支持 OpenAI 兼容 /embeddings） */
    platformId: string;
    model: string;
  };
  asr: AsrSettings;
  prompt: {
    activeId: string;
    templates: PromptTemplate[];
    chat: string;
    translate: string;
    optimize: string;
    chapters: string;
    /** 总结格式规则；留空使用内置 DEFAULT_SUMMARY_FORMAT_RULES */
    summaryFormatRules?: string;
  };
  mcp: {
    enabled: boolean;
    servers: McpServer[];
    callTimeoutMs: number;
    maxToolRounds: number;
    /** 危险工具审批：off=不询问，write=写入类工具询问，all=全部询问 */
    approvalMode: McpApprovalMode;
  };
  skills: {
    enabled: boolean;
    builtinVersion: number;
    items: SkillItem[];
    /** 远程技能索引 JSON 地址（可选） */
    indexUrl?: string;
  };
  search: SearchSettings;
  correction: {
    enabled: boolean;
    groups: CorrectionRuleGroup[];
    glossary: {
      enabled: boolean;
      terms: GlossaryTerm[];
    };
  };
  export: {
    format: ExportFormat;
    includeTimestamps: boolean;
    filenamePattern: string;
    template: ExportTemplate;
    assFontSize: number;
    estimateTimestamps: boolean;
  };
  bridge: {
    enabled: boolean;
    port: number;
    token: string;
  };
  /** 插件市场与插件相关设置。 */
  plugins: {
    /** 市场索引 JSON 的 http(s) 地址；空表示不启用市场。 */
    marketUrl: string;
  };
  /** 本地 Agent 网关（HTTP + MCP）；默认关闭。 */
  agent: {
    enabled: boolean;
    port: number;
    token: string;
    /** 信任后写操作不再逐次确认；关闭时每次写操作都会弹确认。 */
    trusted: boolean;
  };
  /** 内置浏览器加载的 Chrome 扩展（解压目录）。 */
  extensions: {
    /** 总开关；关闭时全部卸载，配置保留。 */
    enabled: boolean;
    items: BrowserExtensionItem[];
  };
  update: {
    autoCheck: boolean;
    autoDownload: boolean;
    feedUrl: string;
    skippedVersion: string;
  };
  dataDir: string;
}

export type UpdateState =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateStatus {
  state: UpdateState;
  currentVersion: string;
  version?: string;
  progress?: number;
  error?: string;
  notes?: string;
  manual?: boolean;
  checkedAt?: number;
}

/** 本地 Agent 网关状态。 */
export interface AgentStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  token: string;
  trusted: boolean;
  error?: string;
}

export interface BridgeStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  token: string;
  error?: string;
}

/** 系统默认浏览器状态（Windows 读 UserChoice，其它平台走 Electron）。 */
export interface DefaultBrowserStatus {
  platform: string;
  /** 流光当前是不是系统默认浏览器 */
  isDefault: boolean;
  /** 是否已登记进系统「默认应用」列表；没登记时用户在列表里选不到流光 */
  registered: boolean;
  /** 系统当前默认浏览器的显示名；读不到时为空串 */
  currentDefault: string;
  /** 系统当前默认浏览器的 ProgId，便于排查 */
  currentProgId: string;
  /** 程序能否直接把自己设为默认（Windows 恒为 false，必须用户点选） */
  canAutoSet: boolean;
}

export interface SettingsSnapshot {
  settings: AppSettings;
  dataDir: string;
  version: string;
}

export type ExportFormat = 'md' | 'srt' | 'vtt' | 'ass' | 'txt' | 'json';
export type ExportTemplate = 'plain' | 'timestamped' | 'notes' | 'meeting';

export interface ExportPayload {
  format: ExportFormat;
  info: PageInfo;
  track: SubtitleTrack | null;
  lines: SubtitleLine[];
  summary?: string;
  savePath?: string;
  includeTimestamps?: boolean;
  filenamePattern?: string;
  translatedLines?: SubtitleLine[];
  translationLanguage?: string;
  template?: ExportTemplate;
  assFontSize?: number;
  estimateTimestamps?: boolean;
}

export type StorageCategoryId = 'media' | 'transfer' | 'runtime' | 'downloads' | 'cache';

export interface StorageCategoryInfo {
  id: StorageCategoryId;
  label: string;
  description: string;
  /** 当前生效目录 */
  path: string;
  /** 数据目录下的默认目录 */
  defaultPath: string;
  custom: boolean;
  exists: boolean;
  size: number;
}

export interface StorageCategoryChangeResult {
  canceled: boolean;
  path?: string;
  moved?: boolean;
}

export interface WhiteboardMeta {
  id: string;
  name: string;
  updatedAt: number;
}

export interface WhiteboardRecord extends WhiteboardMeta {
  /** JSON 序列化后的白板元素与视图信息 */
  data: string;
}

export interface SaveTextPayload {
  content: string;
  filename?: string;
  /** 指定路径时跳过保存对话框（测试/自动化用） */
  savePath?: string;
  /** base64 用于导出 PNG 等二进制内容；默认按 UTF-8 文本写入 */
  encoding?: 'utf8' | 'base64';
  /** 保存对话框里的文件类型过滤，未传时使用 Markdown/文本/所有文件 */
  filters?: Array<{ name: string; extensions: string[] }>;
  title?: string;
}

export type SaveTextResult = { path: string } | { canceled: true };

export interface AiDeltaEvent {
  requestId: string;
  delta: string;
}

export interface AiStatusEvent {
  requestId: string;
  status: string;
}

export interface AiReasoningEvent {
  requestId: string;
  delta: string;
}

export interface ChatToolRecord {
  name: string;
  ok: boolean;
  detail: string;
  /** 毫秒时间戳 */
  at: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: string[];
  reasoning?: string;
  /** 助手消息引用的联网资料（持久化时只保留标题/链接/短摘要） */
  sources?: WebReference[];
  /** 本次来源实际使用的检索引擎（用于来源列表标题） */
  webEngine?: string;
  /** 联网失败/未启用的提示，回答本身仍然有效 */
  webNotice?: string;
  /** 这一轮调用过的工具（持久化到对话库） */
  tools?: ChatToolRecord[];
  /** 用户上传的文本附件（只保存截断后的文本） */
  attachments?: ChatAttachment[];
  /** 多模型并行回答（一条消息内多列） */
  compare?: ChatCompareResult[];
  /** 该条回答的实际 token 用量（服务端返回时才有） */
  usage?: AiUsage;
  /** 实际使用的模型 */
  model?: string;
  /** 本次请求耗时（毫秒，仅当前会话内存中保留） */
  elapsedMs?: number;
  /** 消息 id（从历史加载或写入后才有，用于收藏） */
  id?: number;
  favorite?: boolean;
}

export interface ChatRequest {
  requestId: string;
  info: PageInfo;
  /** 本轮临时模型覆盖（仅本对话，不改全局默认） */
  platformId?: string;
  model?: string;
  lines: SubtitleLine[];
  messages: ChatMessage[];
  skillIds?: string[];
  /** 助手档案 id：套用提示词/模型/技能/工具/联网 */
  profileId?: string;
  /** 本次对话允许使用的 MCP 工具（`serverId__toolName`）；不传 = 全部，空数组 = 不用 MCP */
  mcpToolIds?: string[];
  /** 是否把当前网页正文/选中内容带给模型（默认 true） */
  includePage?: boolean;
  /** 是否把当前视频字幕带给模型（默认 true）；关掉后可只做联网问答 */
  includeTranscript?: boolean;
  /** 本次对话强制联网检索（旧字段；新代码用 webMode） */
  web?: boolean;
  /** 本轮联网模式：off / auto / force；优先于 web */
  webMode?: 'off' | 'auto' | 'force';
  /** 深度思考：DeepSeek 平台切到 reasoner，其它平台追加思考要求 */
  deepThink?: boolean;
  /** 桌宠等场景附带的上下文（前台窗口、来源说明） */
  context?: string;
  /** 调用来源：main = 主窗口对话；pet = 桌面即时助手（用独立系统提示词） */
  surface?: 'main' | 'pet';
  /** 当前对话 id：自动压缩按会话缓存摘要 */
  conversationId?: number;
  /** 本轮临时指定搜索服务商（仅对话，不改全局） */
  searchPlatformId?: string;
  /** 任务槽位：OCR 等场景可用单独的视觉模型 */
  task?: AiTask;
  /** 笔记助手等场景的专用系统提示词；提供后替代主窗口默认系统提示词。 */
  systemPrompt?: string;
}

export interface ChatToolEvent {
  requestId: string;
  phase: 'start' | 'progress' | 'done';
  /** 展示名（已去掉 serverId 前缀） */
  name: string;
  /** 启动时是参数摘要，进度时是进度说明，完成时是结果摘要 */
  detail?: string;
  ok?: boolean;
  /** MCP 工具返回的图片（data URL），只在当前轮展示，不写入历史。 */
  images?: string[];
  /** MCP 工具的结构化结果（structuredContent），只在当前轮展示。 */
  structured?: unknown;
}

/** 主窗口里可勾选的 MCP 工具（已按服务器展开）。 */
export type McpApprovalMode = 'off' | 'write' | 'all';

export interface McpToolOption {
  id: string;
  serverId: string;
  serverName: string;
  name: string;
  description: string;
  /** 工具参数的 JSON Schema，对话面板用来展开参数树。 */
  inputSchema?: unknown;
}

/** MCP 服务端主动通知：工具/提示词列表变化等。 */
export interface McpServerChangedEvent {
  serverId: string;
  kind: 'tools' | 'prompts' | 'resources';
}

/** MCP 服务端发起的 elicitation 请求（向用户收集结构化输入）。 */
export interface McpElicitationRequest {
  requestId: string;
  serverId: string;
  serverName: string;
  message: string;
  requestedSchema: unknown;
}

export type McpElicitationAction = 'accept' | 'decline' | 'cancel';

export interface McpPromptOption {
  id: string;
  serverId: string;
  serverName: string;
  name: string;
  description: string;
  arguments: McpPrompt['arguments'];
}

export interface McpResourceOption {
  id: string;
  serverId: string;
  serverName: string;
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface ChatApprovalEvent {
  requestId: string;
  approvalId: string;
  name: string;
  detail: string;
}

export interface ChatCompareResult {
  platformId: string;
  platformName: string;
  model: string;
  text: string;
  error: string;
}

export interface ConvertTargetResult {
  source: string;
  output: string;
}

export interface KbStatus {
  chunks: number;
  videos: number;
  model: string;
  /** 展示用名称（本地模型比 model key 好读）。 */
  modelLabel?: string;
  ready: boolean;
}

export type KbLearningStatus = 'new' | 'learning' | 'review' | 'mastered';

export interface KbDocument {
  videoId: number;
  title: string;
  owner: string;
  chunks: number;
  subtitle: number;
  summary: number;
  note: number;
  indexed: number;
  updatedAt: number;
  /** 视频标签（来自资料库） */
  tags: string[];
  /** 学习状态 */
  status: KbLearningStatus;
}

export interface KbChunk {
  kind: string;
  startMs: number;
  endMs: number;
  text: string;
}

export interface KbQaEntry {
  id: number;
  question: string;
  answer: string;
  mode: 'ask' | 'search';
  scopeLabel: string;
  hits: KbHit[];
  createdAt: number;
}

export interface KbCard {
  id: number;
  videoId: number | null;
  front: string;
  back: string;
  dueAt: number;
  intervalDays: number;
  streak: number;
  createdAt: number;
  updatedAt: number;
}

export interface KbHit {
  videoId: number;
  title: string;
  kind: string;
  startMs: number;
  endMs: number;
  text: string;
  score: number;
}

export interface KbProgress {
  phase: 'collect' | 'embed' | 'done' | 'error';
  done: number;
  total: number;
  message: string;
}

export interface PageContextSummary {
  title: string;
  url: string;
  chars: number;
  selectionChars: number;
}

export interface PageDocument {
  title: string;
  url: string;
  text: string;
}

export interface ChatDeltaEvent {
  requestId: string;
  delta: string;
  reasoning?: string;
}

export interface ChatStatusEvent {
  requestId: string;
  status: string;
}

export interface ChatDoneEvent {
  requestId: string;
  text: string;
  model: string;
  reasoning?: string;
  /** 本次联网检索实际采用的参考资料 */
  references?: WebReference[];
  /** 参考资料实际使用的检索引擎 */
  webEngine?: string;
  /** 联网失败/未启用时的提示（回答仍会继续） */
  webError?: string;
  /** 本轮实际 token 用量 */
  usage?: AiUsage;
}

export interface ChatErrorEvent {
  requestId: string;
  error: string;
}

export type AsrStage = 'prepare' | 'download' | 'convert' | 'transcribe' | 'merge';

export interface AsrProgressEvent {
  requestId: string;
  stage: AsrStage;
  percent: number;
  message: string;
}

/** 本地 whisper.cpp 模型/可执行文件下载进度 */
export interface LocalEmbeddingTestResult {
  /** 向量维度，用来确认模型确实是 embedding 模型。 */
  dimensions: number;
  latencyMs: number;
  model: string;
}

/** Ollama 拉取本地 embedding 模型的流式进度。 */
/** 内置本地向量模型（bge-small-zh-v1.5）的安装状态。 */
export interface LocalEmbeddingStatus {
  id: string;
  label: string;
  installed: boolean;
  bytes: number;
  dir: string;
  modelPath: string;
  dimensions: number;
}

export interface OllamaPullProgress {
  model: string;
  percent: number;
  status: string;
  total?: number;
  completed?: number;
}

export interface AsrDownloadProgress {
  key: string;
  percent: number;
  received: number;
  total: number;
  message: string;
}

export interface LocalWhisperModelEntry {
  id: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo';
  label: string;
  /** 下载体积（字节），用于未下载时的占用预估。 */
  size: number;
  downloaded: boolean;
  /** 未完成的 .download 文件大小（字节），用于「继续下载 / 清理」。 */
  partialBytes: number;
}

export interface LocalWhisperBinaryEntry {
  variant: 'cpu' | 'vulkan' | 'cuda118' | 'cuda124';
  label: string;
  note: string;
  /** 压缩包体积（字节）。 */
  size: number;
  downloaded: boolean;
  /** 未完成的 zip.download 大小（字节）。 */
  partialBytes: number;
}

export interface AsrLocalStatus {
  dir: string;
  models: Partial<
    Record<'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo', string>
  >;
  binaries: Partial<Record<'cpu' | 'vulkan' | 'cuda118' | 'cuda124', string>>;
  binary: string | null;
  note: string;
  /** 目录里的完整清单（含未下载项），设置页「本地模型」直接用。 */
  modelCatalog: LocalWhisperModelEntry[];
  binaryCatalog: LocalWhisperBinaryEntry[];
  /** 已下载模型 + 运行组件的实际占用（字节）。 */
  totalBytes: number;
}

export interface AsrDoneEvent {
  requestId: string;
  lines: SubtitleLine[];
  model: string;
  duration: number;
  /** 是否已写入资料库；false 时重启后会丢失，需要提示用户 */
  saved?: boolean;
  saveError?: string;
}

export interface AsrErrorEvent {
  requestId: string;
  error: string;
}

export interface SubtitleStyle {
  fontName: string;
  fontSize: number;
  primaryColor: string;
  outlineColor: string;
  outline: number;
  shadow: number;
  marginV: number;
  bilingual: boolean;
  alignment: number;
}

export interface SynthesizeRequest {
  requestId: string;
  videoPath: string;
  title: string;
  lines: SubtitleLine[];
  translatedLines?: SubtitleLine[];
  mode: 'hard' | 'soft';
  style: SubtitleStyle;
  /** 软字幕轨道语言标签（mkv），默认 chi */
  softLanguage?: string;
}

export interface SynthesizeProgressEvent {
  requestId: string;
  percent: number;
  message: string;
}

export interface SynthesizeDoneEvent {
  requestId: string;
  path: string;
  canceled?: boolean;
}

export interface TranslateRequest {
  requestId: string;
  lines: SubtitleLine[];
  target: string;
  options?: {
    useContext?: boolean;
    reflect?: boolean;
    concurrency?: number;
    freeFallback?: boolean;
  };
}

export interface TranslateProgressEvent {
  requestId: string;
  percent: number;
  message: string;
}

export interface TranslateDoneEvent {
  requestId: string;
  lines: SubtitleLine[];
  language: string;
}

export interface TranslateErrorEvent {
  requestId: string;
  error: string;
}

export interface OptimizeSuggestion {
  index: number;
  original: string;
  suggestion: string;
  verdict?: 'support' | 'refute' | 'unknown';
  evidence?: string;
  sources?: number;
  supportCount?: number;
  refuteCount?: number;
  consistency?: 'multi' | 'single' | 'conflict';
}

export interface OptimizeProgressEvent {
  requestId: string;
  percent: number;
  message: string;
}

export interface OptimizeDoneEvent {
  requestId: string;
  suggestions: OptimizeSuggestion[];
}

export interface OptimizeErrorEvent {
  requestId: string;
  error: string;
}

export interface SummarizeRequest {
  requestId?: string;
  info: PageInfo;
  lines: SubtitleLine[];
  /** 跳过「先校对字幕」直接生成（快速总结） */
  skipProofread?: boolean;
  /** 跳过联网核对/参考资料（快速总结） */
  skipVerify?: boolean;
  /** 实验：用侧边栏对话的联网工具循环来生成总结 */
  experimentalChatWeb?: boolean;
}

export interface AiDoneEvent {
  requestId: string;
  text: string;
  model: string;
  verification?: VerificationSummary;
  /** 总结生成阶段的 token 用量（不含校对与核对调用） */
  usage?: AiUsage;
}

export interface AiErrorEvent {
  requestId: string;
  error: string;
}

export interface SummaryRef {
  bvid: string | null;
  cid: number | null;
  epId: number | null;
}

export interface StoredSummary {
  content: string;
  model: string;
  updatedAt: number;
  /** 保存总结时的联网核对结果（旧数据没有该字段） */
  verification?: VerificationSummary | null;
}

export interface SummaryVersionMeta {
  id: number;
  model: string;
  createdAt: number;
  chars: number;
}

export interface SummaryVersion extends SummaryVersionMeta {
  videoId: number;
  content: string;
}
