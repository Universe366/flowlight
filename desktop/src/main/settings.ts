import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { COMPANION_VIEW_DEFS, DEFAULT_COMPANION_VIEW_ORDER } from '../shared/companionViews';
import type {
  AiPlatform,
  AiTask,
  AiTaskModel,
  AsrPlatform,
  AppSettings,
  ExportFormat,
  PromptTemplate,
  SearchPlatform,
  SettingsSnapshot,
  SubtitleStyle,
  ThemeMode,
  WheelActionId
} from '../shared/types';
import { AI_PRESETS, AI_PRESET_VERSION, ASR_PRESETS, SEARCH_PRESETS } from '../shared/presets';
import { clampMediaRate, sanitizeMediaSiteRates } from '../shared/media';
import { DEFAULT_BROWSER_TOOLBAR, normalizeBrowserToolbar } from '../shared/browserToolbar';
import { AI_TASKS } from '../shared/aiTasks';
import { DEFAULT_SUMMARY_PROMPT, DEFAULT_SUMMARY_TEMPLATES } from '../shared/prompts';
import {
  SIDEBAR_PAGE_PRESETS,
  SIDEBAR_PRESET_REV,
  applySidebarPresetUpgrade,
  normalizeSidebarPages
} from '../shared/sidebarPages';
import { DEFAULT_SUMMARY_FORMAT_RULES } from '../shared/summaryFormat';
import { isSearchEngineId } from '../shared/searchEngines';
import { isColorSchemeId } from '../shared/colorSchemes';import { parseShortcut } from '../shared/shortcutKeys';
import { shortcutAction } from '../shared/shortcuts';
import { DEFAULT_SUBTITLE_STYLE } from '../shared/ass';
import { DEFAULT_SUBTITLE_TOOLBAR } from '../shared/subtitleToolbar';
import { normalizeBrowserExtensions } from '../shared/extensions';
import { normalizePanelLayout } from '../shared/panels';
import { testAiConnection } from './aiClient';
import { isSealedSecret, openSecret, sealSecret, canEncrypt } from './secrets';
import { setUsageEnabled } from './usage';

/**
 * 0.162.22 / 0.162.23 会把内置默认格式规则整段写进 settings.json。
 * 这些历史默认文本统一当作「没改过」，升级成当前默认；用户真正改过的规则保持原样。
 */
export function isBuiltinSummaryFormatRules(value: string): boolean {
  const text = String(value || '').trim();
  if (!text) return false;
  if (text === DEFAULT_SUMMARY_FORMAT_RULES) return true;
  return (
    text.startsWith('【输出风格：做成一份信息密度高的图文笔记') &&
    /按内容自然分节|按时间线自然分节/.test(text) &&
    text.includes('不要为了凑长度而复述同一件事')
  );
}

function sanitizeSubtitleStyle(value: unknown): SubtitleStyle {
  const raw = (value || {}) as Partial<SubtitleStyle>;
  const number = (input: unknown, fallback: number, min: number, max: number) => {
    const parsed = Number(input);
    return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : fallback;
  };
  return {
    ...DEFAULT_SUBTITLE_STYLE,
    fontName: String(raw.fontName || DEFAULT_SUBTITLE_STYLE.fontName).slice(0, 60),
    fontSize: number(raw.fontSize, DEFAULT_SUBTITLE_STYLE.fontSize, 20, 120),
    primaryColor: /^#[0-9a-f]{6}$/i.test(String(raw.primaryColor || ''))
      ? String(raw.primaryColor)
      : DEFAULT_SUBTITLE_STYLE.primaryColor,
    outlineColor: /^#[0-9a-f]{6}$/i.test(String(raw.outlineColor || ''))
      ? String(raw.outlineColor)
      : DEFAULT_SUBTITLE_STYLE.outlineColor,
    outline: number(raw.outline, DEFAULT_SUBTITLE_STYLE.outline, 0, 10),
    shadow: number(raw.shadow, DEFAULT_SUBTITLE_STYLE.shadow, 0, 10),
    marginV: number(raw.marginV, DEFAULT_SUBTITLE_STYLE.marginV, 0, 300),
    bilingual: raw.bilingual === true,
    alignment: number(raw.alignment, DEFAULT_SUBTITLE_STYLE.alignment, 1, 9)
  };
}

export const DEFAULT_PROMPT = DEFAULT_SUMMARY_PROMPT;

/** 0.162.25 及更早版本的默认模板；升级时自动换成新默认，用户改过的保持不动。 */
export const LEGACY_DEFAULT_PROMPT =
  '整理这期视频的内容（可以用表格、代码块、高亮块、引用、超链接、公式、图片等飞书支持的格式输出，可以加上一些图标增加可读性）';

/** 0.162.26–0.162.35 的默认模板；同样自动升级。 */
export const PREVIOUS_DEFAULT_PROMPT =
  '按照字幕顺序整理这期视频的内容形成详实的笔记（可以用表格、代码块、高亮块、引用、超链接、公式、图片等飞书支持的格式输出，可以加上一些图标增加可读性）';

const DEFAULT_CHAT_PROMPT = `你是「流光」里的通用 AI 助手，回答风格自然、清晰、直接，接近 DeepSeek 网页端。
- 先正面回答用户的问题，再补充必要的解释；不要复述问题，不要写「作为一个 AI」这类套话。
- 简单问题用几句话回答；需要展开时再用 Markdown（小标题、列表、表格、代码块）。
- 不确定或不知道就直说，不要编造事实、数据、链接或来源。
- 只有用户明确问到视频/字幕，或消息里提供了 <video_transcript> 时，才引用字幕内容，并用 [mm:ss] 标注时间。
- 使用联网资料时在句末用 [n] 标注来源，不要编造编号；来源列表由界面展示，不要在正文末尾再罗列「参考：」。
- 用户要求写作、翻译、代码等任务时，直接给出成品，不要先讲方法。`;

/** 0.163.1 及更早版本的默认对话提示词；升级时自动换成通用助手，用户改过的保持不动。 */
const LEGACY_CHAT_PROMPT = `你是一个严谨的中文视频助手。请只依据提供的字幕回答用户的问题。
- 字幕里没有的信息，明确说「字幕里没有提到」，不要编造。
- 回答用 Markdown，先给结论，再给依据。
- 引用字幕时尽量带上 [mm:ss]。`;

const DEFAULT_TRANSLATE_PROMPT = `你是专业字幕翻译。把用户给出的每条字幕翻译成指定目标语言。
要求：
- 保持原意，口语自然，不增删信息。
- 人名、产品名、专有名词保留原文或通用译名。
- 每条译文单独一行，顺序和条数必须与输入完全一致。
- 只输出 JSON：{"lines":["第1条译文","第2条译文"]}，不要 Markdown 代码块，不要解释。`;

const DEFAULT_OPTIMIZE_PROMPT = `你是严谨的字幕校对员。只修正错别字、同音字、标点、明显的 ASR 识别错误和专有名词写法。
要求：
- 不改变原意，不润色风格，不合并或拆分条目。
- 没有把握的地方保持原样。
- 输出 JSON：{"lines":["第1条修正后文本","第2条修正后文本"]}
- 条数必须与输入完全一致；不需要修改的行原样返回。
- 不要输出 Markdown 代码块，不要解释。`;

const DEFAULT_CHAPTERS_PROMPT = `你是视频章节编辑。根据字幕把视频划分为 3 到 12 个章节，覆盖开头到结尾。
要求：
- 每个章节标题简洁（不超过 20 字），能概括该时间段内容。
- 时间点尽量落在话题切换处。
- 只输出 JSON 数组：[{"start":0,"end":120,"title":"开场"}, ...]
- start/end 使用秒数，不要输出 Markdown 代码块或解释。`;


const AI_PRESET_ALIASES: Record<string, string> = {
  siliconflow: 'siliconflow-ai',
  custom: 'custom-ai'
};

function aiPresetFor(id: string): (typeof AI_PRESETS)[number] | undefined {
  const target = AI_PRESET_ALIASES[id] || id;
  return AI_PRESETS.find((preset) => preset.id === target);
}

const EXPORT_FORMATS: ExportFormat[] = ['md', 'srt', 'vtt', 'ass', 'txt', 'json'];
const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];

export const DEFAULT_SETTINGS: AppSettings = {
  general: {
    theme: 'system',
    alwaysOnTop: false,
    closeToTray: true,
    suspendMinutes: 5,
    cacheSubtitles: true,
    subtitleCacheDays: 30,
    fontScale: 1,
    sidebarWidth: 300,
    sidebarFontScale: 1,
    sidebarPosition: 'left',
    verticalTabs: true,
    verticalTabsWidth: 180,
    verticalTabsCollapsed: false,
    browserToolbar: { ...DEFAULT_BROWSER_TOOLBAR },
    bookmarkBar: true,
    panelLayout: { order: [], hidden: [] },
    sidebarCollapsed: false,
    sidebarPages: SIDEBAR_PAGE_PRESETS.map((page) => ({ ...page })),
    sidebarPresetRev: SIDEBAR_PRESET_REV,
    autoFollow: true,
    mediaRate: 1,
    mediaRememberSite: true,
    mediaSiteRates: {},
    mediaPreservePitch: true,
    mediaSingleKey: false,
    mediaWidget: true,
    wizardDone: false,
    restoreSession: true,
    startupMode: 'restore',
    startupUrl: '',
    homeUrl: '',
    downloadNotify: true,
    reminderSound: true,
    blockTrackers: false,
    disableGpuCompositing: false,
    forceAvc: false,
    bilibiliCompat: false,
    edgeDock: true,
    edgeDockIconVisible: true,
    edgeDockIconOpacity: 0.55,
    edgeDockIconPeek: true,
    edgeDockDoubleClick: true,
    startSurface: 'companion',
    companionEdgeDock: true,
    companionDockEdge: 'right',
    companionRestoreTabs: true,
    companionSiteZoom: {},
    companionViewOrder: [...DEFAULT_COMPANION_VIEW_ORDER],
    companionHiddenViews: [],
    selectionToolbar: true,
    petEnabled: false,
    petX: 0,
    petY: 0,
    petSize: 96,
    petOpacity: 1,
    petSound: true,
    petIdleTalk: true,
    petAlwaysOnTop: true,
    petTheme: 'sakura',
    petMotion: true,
    petSnap: true,
    petClickAction: 'chat',
    petDoubleClickAction: 'main',
    petIdleTalkMinutes: 3,
    petSleepMinutes: 5,
    petSoundVolume: 60,
    petSpeechRate: 1,
    petStartCorner: 'remember',
    petShortcut: true,
    petName: '即时助手',
    petBubbleWidth: 440,
    petBubbleHeight: 480,
    petThrow: true,
    petButtons: ['web', 'read', 'widget', 'screenshot', 'explain', 'translate', 'copy', 'newChat', 'voice', 'clipboard', 'handoff', 'save', 'note'],
    petDock: 'none',
    petPeek: true,
    petHideFullscreen: true,
    petShotQuality: 'clear',
    petVoiceShortcut: true,
    petChatShortcut: true,
    shortcuts: {},
    translateContext: true,
    translateReflect: false,
    translateConcurrency: 2,
    translateFreeFallback: false,
    subtitleStyle: { ...DEFAULT_SUBTITLE_STYLE },
    subtitlePresets: [],
    subtitleToolbar: [...DEFAULT_SUBTITLE_TOOLBAR],
    petTodos: [],
    searchEngine: 'bing',
    searchEngineMigrated: false,
    startShortcuts: [
      { id: 'bilibili', label: '哔哩哔哩', url: 'https://www.bilibili.com' },
      { id: 'bing', label: '必应', url: 'https://www.bing.com' }
    ],
    startWallpaper: 'aurora',
    startWallpaperImage: '',
    startWeather: true,
    startCity: '上海',
    startHotSearch: false,
    siteZoom: {},
    siteDarkDisabled: [],
    startFolders: [],
    startGroupOrder: [],
    startFolderOrder: [],
    syncFolder: '',
    autoStart: false,
    searchEngineCustom: '',
    proxy: {
      mode: 'system',
      url: '',
      bypass: 'localhost,127.0.0.1,::1'
    },
    dictation: {
      enabled: false,
      accelerator: 'Control+Alt+V',
      autoPaste: true
    },
    accentColor: '#4f5bff',
    colorScheme: 'custom',
    density: 'comfortable',
    customCss: '',
    uiRadius: 14,
    uiGlass: false,
    uiGlassDefaultOffRev: 1,
    uiMotion: true,
    download: {
      quality: 'best',
      audioOnly: false,
      audioFormat: 'm4a',
      cover: false,
      subtitles: false,
      metadata: false,
      template: 'title-id',
      folderPerList: true,
      dir: ''
    },
    radial: {
      enabled: false,
      hotkey: 'Control+Alt+R',
      sectors: ['summary', 'chat', 'newChat', 'library', 'settings', 'start', 'find', 'reader']
    }
  },
  ai: {
    activeId: 'deepseek',
    defaultModel: { platformId: 'deepseek', model: 'deepseek-chat' },
    temperature: 0.3,
    chatTemperature: 1,
    maxTokens: 128000,
    chatBudgetTokens: 0,
    maxTokensVersion: 1,
    contextAutoCompress: true,
    contextKeepRecent: 10,
    contextCompressTokens: 24000,
    chatPrompts: [
      {
        id: 'chat-summary',
        name: '总结页面',
        text: '用 5 条要点总结当前页面，先给结论，再列依据。'
      },
      {
        id: 'chat-translate',
        name: '翻译成中文',
        text: '把下面的内容翻译成中文，保留原意，不要解释：\n\n'
      },
      {
        id: 'chat-outline',
        name: '生成大纲',
        text: '为当前内容生成层级大纲，最多三级，每级用短句。'
      },
      {
        id: 'chat-explain',
        name: '解释概念',
        text: '解释下面这个概念：先给一句话定义，再给例子和常见误区。\n\n'
      }
    ],
    stream: true,
    preProofread: false,
    sendOnEnter: true,
    expandReasoning: false,
    appTools: true,
    taskModels: {},
    profiles: [],
    capabilities: {},
    presetVersion: AI_PRESET_VERSION,
    platforms: AI_PRESETS.map((platform) => ({
      ...platform,
      models: [...(platform.models || [])]
    }))
  },
  usage: {
    enabled: true,
    prices: {}
  },
  tts: {
    enabled: true,
    engine: 'edge',
    voice: 'zh-CN-XiaoxiaoNeural',
    rate: 1,
    volume: 100,
    autoRead: { chat: false, summary: false, note: false },
    openai: {
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gpt-4o-mini-tts',
      voice: 'alloy'
    }
  },
  image: {
    enabled: false,
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-image-1',
    size: '1024x1024',
    steps: 20,
    workflow: ''
  },
  ocr: {
    engine: 'system',
    lang: 'auto',
    paddleUrl: ''
  },
  knowledge: {
    enabled: false,
    provider: 'platform',
    platformId: '',
    model: 'text-embedding-3-small'
  },
  asr: {
    activeId: 'siliconflow',
    platforms: ASR_PRESETS.map((platform) => ({
      ...platform,
      models: [...(platform.models || [])]
    })),
    language: 'auto',
    // 与插件对齐：分片越少越好（每多一片就多一次请求与失败机会），
    // 415s 这类常见时长在 600s 下只需 1 片；并发 4 路。
    chunkSeconds: 600,
    transport: 'auto',
    audioFormat: 'auto',
    concurrency: 4,
    timeoutSeconds: 180,
    maxFileMb: 50,
    overlapSeconds: 4,
    localThreads: 4,
    autoOptimizeAfter: false,
    autoApplyAfter: false
  },
  mcp: {
    enabled: false,
    servers: [],
    callTimeoutMs: 60000,
    maxToolRounds: 6,
    approvalMode: 'write'
  },
  skills: {
    enabled: true,
    builtinVersion: 2,
    indexUrl: '',
    items: [
      {
        id: 'skill_deep_summary',
        name: '深度总结',
        description: '按主题分节，给出要点、结论与时间轴',
        icon: '📝',
        body:
          '请对本期视频做一份深度总结：\n' +
          '1. 先用一句话概括主题；\n' +
          '2. 再按内容分成 3~6 个主题小节，每节给 2~4 条要点；\n' +
          '3. 最后列出结论与「值得回看的片段」（用 mm:ss 标注时间）。',
        enabled: true,
        source: 'builtin'
      },
      {
        id: 'skill_qa_extract',
        name: '提取问答',
        description: '把视频里的问题与回答整理成问答对',
        icon: '💬',
        body:
          '把视频内容整理成问答对：\n' +
          '- 只保留视频中明确提出的问题；\n' +
          '- 每个问题给出简洁回答，并标注对应时间点（mm:ss）；\n' +
          '- 没有明确答案的问题标注「视频未回答」。',
        enabled: false,
        source: 'builtin'
      },
      {
        id: 'skill_glossary',
        name: '术语表',
        description: '抽取专有名词并给出一句话解释',
        icon: '📚',
        body:
          '从本期视频中抽取所有专有名词、缩写与产品名，输出 Markdown 表格：' +
          '| 术语 | 一句话解释 | 首次出现(mm:ss) |',
        enabled: true,
        source: 'builtin'
      },
      {
        id: 'skill_timeline',
        name: '时间轴',
        description: '生成章节化的时间轴目录',
        icon: '🧭',
        body:
          '为本期视频生成章节时间轴，输出 Markdown 列表，每行形如 ' +
          '`mm:ss 章节标题 — 一句话说明`，章节数量控制在 6~12 个。',
        enabled: true,
        source: 'builtin'
      }
    ]
  },
  prompt: {
    activeId: 'default',
    templates: DEFAULT_SUMMARY_TEMPLATES.map((template) => ({ ...template })),
    chat: DEFAULT_CHAT_PROMPT,
    translate: DEFAULT_TRANSLATE_PROMPT,
    optimize: DEFAULT_OPTIMIZE_PROMPT,
    chapters: DEFAULT_CHAPTERS_PROMPT,
    summaryFormatRules: DEFAULT_SUMMARY_FORMAT_RULES
  },
  search: {
    enabled: true,
    activeId: 'exa',
    platforms: SEARCH_PRESETS.map((platform) => ({ ...platform })),
    fetchPlatforms: [
      { id: 'jina', name: 'Jina Reader（免 Key）', kind: 'jina', baseUrl: 'https://r.jina.ai', apiKey: '' },
      { id: 'direct', name: '内置抓取（免 Key）', kind: 'direct', baseUrl: '', apiKey: '' }
    ],
    fetchActiveId: 'jina',
    preferModelWeb: false,
    maxResults: 8,
    toolSearchLimit: 5,
    toolFetchLimit: 3,
    toolMaxRounds: 10,
    includeContent: true,
    timeRange: 'any',
    verify: false,
    keylessFallback: true,
    keylessOrder: ['exa', 'anysearch'],
    cacheMinutes: 5,
    autoSearchOnChat: true,
    autoSearchAi: true,
    chatWebDefaultVersion: 1,
    alwaysSearchOnChat: false,
    useVideoMeta: true,
    useComments: true,
    hotCommentCount: 12,
    fetchPages: false,
    snippetChars: 3000,
    snippetMode: 'truncate',
    blacklist: [],
    planQueries: 3,
    chatReadPages: 3,
    chatEvidenceVersion: 1
  },
  correction: {
    enabled: true,
    groups: [],
    glossary: {
      enabled: true,
      terms: []
    }
  },
  export: {
    format: 'md',
    includeTimestamps: true,
    filenamePattern: '{title}',
    template: 'timestamped',
    assFontSize: 28,
    estimateTimestamps: true
  },
  bridge: { enabled: true, port: 47821, token: '' },
  plugins: { marketUrl: '' },
  agent: { enabled: false, port: 47830, token: '', trusted: false },
  extensions: { enabled: true, items: [] },
  update: { autoCheck: true, autoDownload: false, feedUrl: '', skippedVersion: '' },
  dataDir: ''
};

function settingsFile(): string {
  return path.join(app.getPath('userData'), 'settings.json');
}

type SettingsWithLegacyFields = AppSettings & {
  prompt: AppSettings['prompt'] & { summary?: string };
  search: AppSettings['search'] & { provider?: string; apiKey?: string };
};

function normalize(input: unknown): AppSettings {
  const raw = (input || {}) as SettingsWithLegacyFields;
  const base: AppSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  base.dataDir = app.getPath('userData');

  if (raw && typeof raw === 'object') {
    if (raw.general && typeof raw.general === 'object') {
      const theme = raw.general.theme;
      base.general.theme = THEME_MODES.includes(theme) ? theme : 'system';
      base.general.alwaysOnTop = raw.general.alwaysOnTop === true;
      base.general.closeToTray = raw.general.closeToTray !== false;
      base.general.cacheSubtitles = raw.general.cacheSubtitles !== false;
      const cacheDays = Number(raw.general.subtitleCacheDays);
      if (Number.isFinite(cacheDays)) {
        base.general.subtitleCacheDays = Math.min(365, Math.max(0, Math.round(cacheDays)));
      }
      const fontScale = Number(raw.general.fontScale);
      if (Number.isFinite(fontScale)) {
        base.general.fontScale = Math.min(1.6, Math.max(0.8, Math.round(fontScale * 100) / 100));
      }
      const sidebarWidth = Number(raw.general.sidebarWidth);
      if (Number.isFinite(sidebarWidth)) {
        base.general.sidebarWidth = Math.min(2000, Math.max(240, Math.round(sidebarWidth)));
      }
      const sidebarFontScale = Number(raw.general.sidebarFontScale);
      if (Number.isFinite(sidebarFontScale)) {
        base.general.sidebarFontScale = Math.min(
          1.3,
          Math.max(0.85, Math.round(sidebarFontScale * 100) / 100)
        );
      }
      base.general.sidebarPosition = raw.general.sidebarPosition === 'right' ? 'right' : 'left';
      base.general.sidebarCollapsed = raw.general.sidebarCollapsed === true;
      if (raw.general.sidebarPages === undefined) {
        base.general.sidebarPages = SIDEBAR_PAGE_PRESETS.map((page) => ({ ...page }));
      } else {
        const pages = normalizeSidebarPages(raw.general.sidebarPages);
        const rev = Number(raw.general.sidebarPresetRev) || 1;
        base.general.sidebarPages = applySidebarPresetUpgrade(pages, rev);
      }
      base.general.sidebarPresetRev = SIDEBAR_PRESET_REV;
      base.general.verticalTabs = raw.general.verticalTabs !== false;
      const paneWidth = Number(raw.general.verticalTabsWidth);
      base.general.verticalTabsWidth = Number.isFinite(paneWidth)
        ? Math.min(320, Math.max(140, Math.round(paneWidth)))
        : 180;
      // 0.164 起收窄旧默认宽度，给中间网页让位；用户自己拖过的不动。
      if ((Number(raw.general.compactLayoutVersion) || 0) < 1) {
        if (base.general.sidebarWidth === 320) base.general.sidebarWidth = 300;
        if (base.general.verticalTabsWidth === 220) base.general.verticalTabsWidth = 180;
      }
      base.general.compactLayoutVersion = 1;
      base.general.verticalTabsCollapsed = raw.general.verticalTabsCollapsed === true;
      base.general.browserToolbar = normalizeBrowserToolbar(raw.general.browserToolbar);
      base.general.panelLayout = normalizePanelLayout(raw.general.panelLayout);
      base.general.petEnabled = raw.general.petEnabled === true;
      base.general.petX = Number(raw.general.petX) || 0;
      const petSize = Number(raw.general.petSize);
      base.general.petSize = Number.isFinite(petSize)
        ? Math.min(180, Math.max(64, Math.round(petSize)))
        : 96;
      const petOpacity = Number(raw.general.petOpacity);
      base.general.petOpacity = Number.isFinite(petOpacity)
        ? Math.min(1, Math.max(0.4, Math.round(petOpacity * 100) / 100))
        : 1;
        base.general.reminderSound = raw.general.reminderSound !== false;
        base.general.petSound = raw.general.petSound !== false;
      base.general.petIdleTalk = raw.general.petIdleTalk !== false;
      base.general.petAlwaysOnTop = raw.general.petAlwaysOnTop !== false;
      const petThemes = ['sakura', 'mint', 'sunset', 'midnight', 'graphite'] as const;
      base.general.petTheme = petThemes.includes(raw.general.petTheme as never)
        ? (raw.general.petTheme as (typeof petThemes)[number])
        : 'sakura';
      base.general.petMotion = raw.general.petMotion !== false;
      base.general.petSnap = raw.general.petSnap !== false;
      base.general.petClickAction = ['chat', 'screenshot', 'none'].includes(
        raw.general.petClickAction as string
      )
        ? (raw.general.petClickAction as 'chat' | 'screenshot' | 'none')
        : 'chat';
      base.general.petDoubleClickAction = ['main', 'screenshot', 'none'].includes(
        raw.general.petDoubleClickAction as string
      )
        ? (raw.general.petDoubleClickAction as 'main' | 'screenshot' | 'none')
        : 'main';
      base.general.petIdleTalkMinutes = [0, 1, 3, 5, 10, 30].includes(
        Number(raw.general.petIdleTalkMinutes)
      )
        ? Number(raw.general.petIdleTalkMinutes)
        : 3;
      base.general.petSleepMinutes = [0, 5, 10, 15, 30, 60].includes(
        Number(raw.general.petSleepMinutes)
      )
        ? Number(raw.general.petSleepMinutes)
        : 5;
      const volume = Number(raw.general.petSoundVolume);
      base.general.petSoundVolume = Number.isFinite(volume)
        ? Math.min(100, Math.max(0, Math.round(volume)))
        : 60;
      const rate = Number(raw.general.petSpeechRate);
      base.general.petSpeechRate = Number.isFinite(rate)
        ? Math.min(2, Math.max(0.6, Math.round(rate * 10) / 10))
        : 1;
      const corners = ['remember', 'bottom-right', 'bottom-left', 'top-right', 'top-left'];
      base.general.petStartCorner = corners.includes(raw.general.petStartCorner as string)
        ? (raw.general.petStartCorner as (typeof base.general.petStartCorner))
        : 'remember';
      base.general.petShortcut = raw.general.petShortcut !== false;
      base.general.petName =
        typeof raw.general.petName === 'string' && raw.general.petName.trim()
          ? raw.general.petName.trim().slice(0, 12)
          : '即时助手';
      const bubbleWidth = Number(raw.general.petBubbleWidth);
      base.general.petBubbleWidth = Number.isFinite(bubbleWidth)
        ? Math.min(760, Math.max(320, Math.round(bubbleWidth)))
        : 440;
      const bubbleHeight = Number(raw.general.petBubbleHeight);
      base.general.petBubbleHeight = Number.isFinite(bubbleHeight)
        ? Math.min(820, Math.max(260, Math.round(bubbleHeight)))
        : 480;
      base.general.petThrow = raw.general.petThrow !== false;
      const allowedButtons = [
        'web',
        'read',
        'widget',
        'screenshot',
        'explain',
        'translate',
        'copy',
        'newChat',
        'voice',
        'clipboard',
        'handoff',
        'save',
        'note'
      ];
      const dock = raw.general.petDock;
      base.general.petDock = dock === 'left' || dock === 'right' ? dock : 'none';
      base.general.petPeek = raw.general.petPeek !== false;
      base.general.petHideFullscreen = raw.general.petHideFullscreen !== false;
      base.general.petShotQuality = raw.general.petShotQuality === 'small' ? 'small' : 'clear';
      base.general.petVoiceShortcut = raw.general.petVoiceShortcut !== false;
      base.general.petChatShortcut = raw.general.petChatShortcut !== false;
      // 只保留已知动作 + 合法组合；坏值回退默认，避免旧配置把界面锁死。
      const rawShortcuts = raw.general.shortcuts;
      if (rawShortcuts && typeof rawShortcuts === 'object') {
        for (const [id, value] of Object.entries(rawShortcuts as Record<string, unknown>)) {
          if (!shortcutAction(id)) continue;
          const text = String(value || '').trim();
          if (text && parseShortcut(text)) base.general.shortcuts[id] = text;
        }
      }
      base.general.translateContext = raw.general.translateContext !== false;
      base.general.translateReflect = raw.general.translateReflect === true;
      const translateConcurrency = Number(raw.general.translateConcurrency);
      base.general.translateConcurrency = Number.isFinite(translateConcurrency)
        ? Math.min(3, Math.max(1, Math.round(translateConcurrency)))
        : 2;
      base.general.translateFreeFallback = raw.general.translateFreeFallback === true;
      base.general.subtitleStyle = sanitizeSubtitleStyle(raw.general.subtitleStyle);
      const rawPresets = Array.isArray(raw.general.subtitlePresets)
        ? raw.general.subtitlePresets
        : [];
      base.general.subtitlePresets = rawPresets
        .filter(
          (item): item is { name: string; style: SubtitleStyle } =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as { name?: unknown }).name === 'string'
        )
        .slice(0, 12)
        .map((item) => ({
          name: String(item.name).slice(0, 40) || '未命名',
          style: sanitizeSubtitleStyle(item.style)
        }));
      base.general.subtitleToolbar = Array.isArray(raw.general.subtitleToolbar)
        ? (raw.general.subtitleToolbar as unknown[])
            .map((item) => String(item))
            .filter((item) => DEFAULT_SUBTITLE_TOOLBAR.includes(item as never))
        : [...DEFAULT_SUBTITLE_TOOLBAR];
      base.general.petButtons = Array.isArray(raw.general.petButtons)
        ? (raw.general.petButtons as unknown[])
            .map((item) => String(item))
            .filter((item, index, list) => allowedButtons.includes(item) && list.indexOf(item) === index)
        : allowedButtons;
      base.general.petTodos = Array.isArray(raw.general.petTodos)
        ? (raw.general.petTodos as unknown[])
            .filter(
              (item): item is { id: number; text: string; done: boolean } =>
                Boolean(item) &&
                typeof item === 'object' &&
                typeof (item as { text?: unknown }).text === 'string'
            )
            .slice(0, 200)
            .map((item) => ({
              id: Number(item.id) || Date.now(),
              text: String(item.text).slice(0, 200),
              done: item.done === true
            }))
        : [];
      base.general.petY = Number(raw.general.petY) || 0;
      const engine = raw.general.searchEngine;
      let nextEngine = isSearchEngineId(engine) ? engine : 'bing';
      // 老版本默认是 B 站站内搜索；没迁移过的配置统一换成浏览器式默认（必应），
      // 之后用户显式选的引擎不再被覆盖。
      if (raw.general.searchEngineMigrated !== true) {
        if (nextEngine === 'bilibili') nextEngine = 'bing';
        base.general.searchEngineMigrated = true;
      }
      base.general.searchEngine = nextEngine;
      base.general.searchEngineCustom =
        typeof raw.general.searchEngineCustom === 'string'
          ? raw.general.searchEngineCustom.slice(0, 300)
          : '';
      const proxy = raw.general.proxy;
      if (proxy && typeof proxy === 'object') {
        base.general.proxy.mode = ['system', 'custom', 'none'].includes(proxy.mode as string)
          ? (proxy.mode as 'system' | 'custom' | 'none')
          : 'system';
        base.general.proxy.url =
          typeof proxy.url === 'string' ? proxy.url.trim().slice(0, 300) : '';
        base.general.proxy.bypass =
          typeof proxy.bypass === 'string'
            ? proxy.bypass.trim().slice(0, 500)
            : 'localhost,127.0.0.1,::1';
      }
      const dictation = raw.general.dictation;
      if (dictation && typeof dictation === 'object') {
        base.general.dictation.enabled = dictation.enabled === true;
        const accelerator = String(dictation.accelerator || '').trim().slice(0, 60);
        base.general.dictation.accelerator = accelerator || 'Control+Alt+V';
        base.general.dictation.autoPaste = dictation.autoPaste !== false;
      }
      const accent = String(raw.general.accentColor || '').trim();
      const colorScheme = isColorSchemeId(raw.general.colorScheme)
        ? raw.general.colorScheme
        : 'custom';
      // 旧默认海盐蓝/暖纸青绿按新默认迁移；用户显式选的其他颜色不动。
      const oldDefault = accent.toLowerCase() === '#22637a' || accent.toLowerCase() === '#4f6f8f';
      const legacyAccent = colorScheme === 'custom' && oldDefault;
      base.general.accentColor =
        /^#[0-9a-f]{6}$/i.test(accent) && !legacyAccent ? accent : '#4f5bff';
      base.general.colorScheme = colorScheme;
      base.general.density = raw.general.density === 'compact' ? 'compact' : 'comfortable';
      if (typeof raw.general.customCss === 'string') {
        base.general.customCss = raw.general.customCss.slice(0, 20000);
      }
      const uiRadius = Number(raw.general.uiRadius);
      base.general.uiRadius = Number.isFinite(uiRadius)
        ? Math.min(24, Math.max(6, Math.round(uiRadius)))
        : 14;
      if (raw.general.uiGlassDefaultOffRev !== 1) {
        // 老配置第一次升级：把默认的毛玻璃收掉一次，之后尊重用户自己的选择。
        base.general.uiGlass = false;
        base.general.uiGlassDefaultOffRev = 1;
      } else {
        base.general.uiGlass = raw.general.uiGlass === true;
      }
      base.general.uiMotion = raw.general.uiMotion !== false;
      if (raw.general.download && typeof raw.general.download === 'object') {
        const download = raw.general.download as unknown as Record<string, unknown>;
        base.general.download = {
          quality: (['best', '2160', '1080', '720', '480'] as string[]).includes(
            String(download.quality)
          )
            ? (download.quality as 'best' | '2160' | '1080' | '720' | '480')
            : 'best',
          audioOnly: download.audioOnly === true,
          audioFormat: download.audioFormat === 'mp3' ? 'mp3' : 'm4a',
          cover: download.cover === true,
          subtitles: download.subtitles === true,
          metadata: download.metadata === true,
          template: (['title', 'title-id', 'uploader-title'] as string[]).includes(
            String(download.template)
          )
            ? (download.template as 'title' | 'title-id' | 'uploader-title')
            : 'title-id',
          folderPerList: download.folderPerList !== false,
          dir: String(download.dir || '').trim().slice(0, 500)
        };
      }
      if (raw.general.radial && typeof raw.general.radial === 'object') {
        const radial = raw.general.radial as {
          enabled?: unknown;
          hotkey?: unknown;
          sectors?: unknown;
        };
        const allowed: WheelActionId[] = [
          'summary',
          'chat',
          'newChat',
          'library',
          'settings',
          'start',
          'find',
          'reader',
          'reload',
          'none'
        ];
        const sectors = Array.isArray(radial.sectors)
          ? radial.sectors
              .map(String)
              .filter((id): id is WheelActionId => allowed.includes(id as WheelActionId))
          : [];
        base.general.radial = {
          enabled: radial.enabled === true,
          hotkey: String(radial.hotkey || 'Control+Alt+R').trim().slice(0, 60) || 'Control+Alt+R',
          sectors: [...sectors, ...Array(8).fill('none')].slice(0, 8) as WheelActionId[]
        };
      }
      base.general.startShortcuts = Array.isArray(raw.general.startShortcuts)
        ? (raw.general.startShortcuts as unknown[])
            .filter(
              (item): item is {
                id?: unknown;
                label?: unknown;
                url?: unknown;
                group?: unknown;
                desc?: unknown;
                tags?: unknown;
              } => Boolean(item) && typeof item === 'object'
            )
            .map((item) => {
              const tags = Array.isArray(item.tags)
                ? [...new Set((item.tags as unknown[]).map((tag) => String(tag || '').trim().slice(0, 12)))]
                    .filter(Boolean)
                    .slice(0, 6)
                : [];
              return {
                id: String(item.id || `s-${Math.random().toString(36).slice(2, 8)}`).slice(0, 40),
                label: String(item.label || '').trim().slice(0, 20),
                url: /^https?:\/\//i.test(String(item.url || '').trim())
                  ? String(item.url).trim().slice(0, 500)
                  : `https://${String(item.url || '').trim()}`.slice(0, 500),
                group: String(item.group || '常用').trim().slice(0, 12) || '常用',
                ...(String(item.desc || '').trim()
                  ? { desc: String(item.desc || '').trim().slice(0, 120) }
                  : {}),
                ...(tags.length ? { tags } : {})
              };
            })
            .filter((item) => item.label && /^https?:\/\/[^\s]+$/i.test(item.url))
            .slice(0, 200)
        : base.general.startShortcuts;
      const wallpapers = ['aurora', 'midnight', 'paper', 'mint', 'peach', 'bing'] as const;
      base.general.startWallpaper = wallpapers.includes(raw.general.startWallpaper as never)
        ? (raw.general.startWallpaper as (typeof wallpapers)[number])
        : 'aurora';
      base.general.startWallpaperImage =
        typeof raw.general.startWallpaperImage === 'string'
          ? raw.general.startWallpaperImage.slice(0, 2_500_000)
          : '';
      const mediaRaw = raw.general.startWallpaperMedia;
      const mediaKind = mediaRaw?.kind;
      const mediaSource = mediaRaw?.source;
      const mediaUrl =
        mediaSource === 'url' && typeof mediaRaw?.url === 'string'
          ? mediaRaw.url.trim().slice(0, 2000)
          : '';
      if (
        (mediaKind === 'image' || mediaKind === 'gif' || mediaKind === 'video') &&
        (mediaSource === 'file' || mediaSource === 'url') &&
        (mediaSource === 'file' || /^https?:\/\//i.test(mediaUrl))
      ) {
        base.general.startWallpaperMedia = {
          kind: mediaKind,
          source: mediaSource,
          ...(mediaSource === 'url' ? { url: mediaUrl } : {})
        };
      } else {
        delete base.general.startWallpaperMedia;
      }
      base.general.startBingImage =
        typeof raw.general.startBingImage === 'string' &&
        (/^https?:\/\//i.test(raw.general.startBingImage) ||
          /^data:image\//i.test(raw.general.startBingImage))
          ? raw.general.startBingImage.slice(0, 4000)
          : '';
      base.general.startBingCopyright =
        typeof raw.general.startBingCopyright === 'string'
          ? raw.general.startBingCopyright.slice(0, 200)
          : '';
      base.general.startWeather = raw.general.startWeather !== false;
      const siteZoom: Record<string, number> = {};
      if (raw.general.siteZoom && typeof raw.general.siteZoom === 'object') {
        for (const [key, value] of Object.entries(
          raw.general.siteZoom as Record<string, unknown>
        ).slice(0, 300)) {
          const zoom = Number(value);
          const host = String(key).trim().slice(0, 200);
          if (host && Number.isFinite(zoom) && zoom >= 0.5 && zoom <= 3) {
            siteZoom[host] = Math.round(zoom * 100) / 100;
          }
        }
      }
      base.general.siteZoom = siteZoom;
      base.general.siteDarkDisabled = Array.isArray(raw.general.siteDarkDisabled)
        ? Array.from(
            new Set(
              (raw.general.siteDarkDisabled as unknown[])
                .map((value) => String(value || '').trim().toLowerCase().replace(/^www\./, ''))
                .filter(Boolean)
            )
          ).slice(0, 300)
        : [];
      const startFolders: Array<{ group: string; name: string }> = [];
      const seenFolders = new Set<string>();
      if (Array.isArray(raw.general.startFolders)) {
        for (const entry of raw.general.startFolders.slice(0, 200)) {
          if (!entry || typeof entry !== 'object') continue;
          const group = String((entry as { group?: unknown }).group || '').trim().slice(0, 24);
          const name = String((entry as { name?: unknown }).name || '').trim().slice(0, 40);
          const key = `${group}\u0000${name}`;
          if (!name || seenFolders.has(key)) continue;
          seenFolders.add(key);
          startFolders.push({ group, name });
        }
      }
      base.general.startFolders = startFolders;
      const orderList = (value: unknown, max: number): string[] =>
        Array.isArray(value)
          ? Array.from(
              new Set(
                value
                  .map((entry) => String(entry || '').trim().slice(0, 200))
                  .filter(Boolean)
              )
            ).slice(0, max)
          : [];
      base.general.startGroupOrder = orderList(raw.general.startGroupOrder, 100);
      base.general.startFolderOrder = orderList(raw.general.startFolderOrder, 300);
      base.general.startCity =
        typeof raw.general.startCity === 'string' && raw.general.startCity.trim()
          ? raw.general.startCity.trim().slice(0, 20)
          : '上海';
      base.general.startHotSearch = raw.general.startHotSearch === true;
      base.general.syncFolder =
        typeof raw.general.syncFolder === 'string' ? raw.general.syncFolder.slice(0, 500) : '';
      base.general.autoStart = raw.general.autoStart === true;
      base.general.autoFollow = raw.general.autoFollow !== false;
      base.general.wizardDone = raw.general.wizardDone === true;
      // 启动行为：老配置只有 restoreSession，按它推断；新配置以 startupMode 为准。
    const startupMode = raw.general.startupMode;
    base.general.startupMode =
      startupMode === 'start' || startupMode === 'url'
        ? startupMode
        : startupMode === 'restore'
          ? 'restore'
          : raw.general.restoreSession === false
            ? 'start'
            : 'restore';
    base.general.restoreSession = base.general.startupMode === 'restore';
    base.general.startupUrl = String(raw.general.startupUrl || '').trim().slice(0, 2000);
    base.general.homeUrl = String(raw.general.homeUrl || '').trim().slice(0, 2000);
    base.general.downloadNotify = raw.general.downloadNotify !== false;
    base.general.blockTrackers = raw.general.blockTrackers === true;
    base.general.disableGpuCompositing = raw.general.disableGpuCompositing === true;
    base.general.forceAvc = raw.general.forceAvc === true;
    base.general.bilibiliCompat = raw.general.bilibiliCompat === true;
    base.general.edgeDock = raw.general.edgeDock !== false;
    base.general.edgeDockIconVisible = raw.general.edgeDockIconVisible !== false;
    const opacity = Number(raw.general.edgeDockIconOpacity);
    base.general.edgeDockIconOpacity = Number.isFinite(opacity)
      ? Math.min(1, Math.max(0.3, Math.round(opacity * 100) / 100))
      : 0.55;
    base.general.edgeDockIconPeek = raw.general.edgeDockIconPeek !== false;
    base.general.edgeDockDoubleClick = raw.general.edgeDockDoubleClick !== false;
    base.general.startSurface = raw.general.startSurface === 'main' ? 'main' : 'companion';
    base.general.companionEdgeDock = raw.general.companionEdgeDock !== false;
    const dockEdge = raw.general.companionDockEdge;
    base.general.companionDockEdge =
      dockEdge === 'left' || dockEdge === 'top' || dockEdge === 'bottom' ? dockEdge : 'right';
    base.general.companionRestoreTabs = raw.general.companionRestoreTabs !== false;
    const allViews = COMPANION_VIEW_DEFS.map((item) => item.id);
    const rawOrder = Array.isArray(raw.general.companionViewOrder)
      ? raw.general.companionViewOrder
      : [];
    const order: Array<(typeof allViews)[number]> = [];
    for (const id of [...rawOrder, ...allViews]) {
      if (allViews.includes(id) && !order.includes(id)) order.push(id);
    }
    base.general.companionViewOrder = order;
    const rawHidden = Array.isArray(raw.general.companionHiddenViews)
      ? raw.general.companionHiddenViews
      : [];
    const hidden = allViews.filter((id) => rawHidden.includes(id));
    // 至少保留一个视图，避免用户把随身窗口关成空白。
    base.general.companionHiddenViews = hidden.length >= allViews.length ? [] : hidden;
    const companionZoomMap = raw.general.companionSiteZoom;
    if (companionZoomMap && typeof companionZoomMap === 'object') {
      const next: Record<string, number> = {};
      for (const [key, value] of Object.entries(companionZoomMap)) {
        const zoom = Number(value);
        if (!key || !Number.isFinite(zoom)) continue;
        next[key.slice(0, 200)] = Math.min(2, Math.max(0.5, Math.round(zoom * 10) / 10));
      }
      base.general.companionSiteZoom = next;
    }
    const companionBounds = raw.general.companionBounds;
    if (
      companionBounds &&
      Number.isFinite(companionBounds.x) &&
      Number.isFinite(companionBounds.y) &&
      Number.isFinite(companionBounds.width) &&
      Number.isFinite(companionBounds.height)
    ) {
      base.general.companionBounds = {
        x: Math.round(companionBounds.x),
        y: Math.round(companionBounds.y),
        width: Math.round(companionBounds.width),
        height: Math.round(companionBounds.height)
      };
    }
    const dockIcon = raw.general.edgeDockIcon;
    if (dockIcon && Number.isFinite(dockIcon.x) && Number.isFinite(dockIcon.y)) {
      base.general.edgeDockIcon = { x: Math.round(dockIcon.x), y: Math.round(dockIcon.y) };
    }
    // 书签栏默认开：老配置没这个字段也按开处理。
    base.general.bookmarkBar = raw.general.bookmarkBar !== false;
      base.general.selectionToolbar = raw.general.selectionToolbar !== false;
      base.general.mediaRate = clampMediaRate(raw.general.mediaRate, 1);
      base.general.mediaRememberSite = raw.general.mediaRememberSite !== false;
      base.general.mediaSiteRates = sanitizeMediaSiteRates(raw.general.mediaSiteRates);
      base.general.mediaPreservePitch = raw.general.mediaPreservePitch !== false;
      base.general.mediaSingleKey = raw.general.mediaSingleKey === true;
      base.general.mediaWidget = raw.general.mediaWidget !== false;
      const minutes = Number(raw.general.suspendMinutes);
      if (Number.isFinite(minutes)) {
        base.general.suspendMinutes = Math.min(120, Math.max(1, Math.round(minutes)));
      }
    }

    const incoming = Array.isArray(raw.ai?.platforms) ? raw.ai.platforms : [];
    if (incoming.length) {
      // 有配置就按配置走：删除内置平台后不能又被默认值加回来。
      const platforms: AiPlatform[] = [];
      const seen = new Set<string>();
      for (const item of incoming) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.id || '').trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const preset = aiPresetFor(id);
        platforms.push({
          id,
          name: String(item.name || preset?.name || id),
          baseUrl: String(item.baseUrl || preset?.baseUrl || ''),
          apiKey: String(item.apiKey || ''),
          model: String(item.model || preset?.model || ''),
          models:
            Array.isArray(item.models) && item.models.length
              ? item.models.map(String)
              : [...(preset?.models || [])],
          homepage: String(item.homepage || preset?.homepage || ''),
          keyUrl: String(item.keyUrl || preset?.keyUrl || ''),
          kind: String(item.kind || preset?.kind || ''),
          apiVersion: String(item.apiVersion || preset?.apiVersion || ''),
          enabled: item.enabled !== false,
          extraKeys: Array.isArray(item.extraKeys)
            ? item.extraKeys
                .map((key) => String(key || '').trim())
                .filter(Boolean)
                .slice(0, 5)
            : []
        });
      }
      if (platforms.length) base.ai.platforms = platforms;
    }
    const active = String(raw.ai?.activeId || '');
    base.ai.activeId = base.ai.platforms.some((platform) => platform.id === active)
      ? active
      : base.ai.platforms[0].id;
    const activePlatform = base.ai.platforms.find((platform) => platform.id === base.ai.activeId);
    if (activePlatform) activePlatform.enabled = true;

    const rawDefault = raw.ai?.defaultModel as { platformId?: unknown; model?: unknown } | undefined;
    const defaultTarget =
      (rawDefault?.platformId
        ? base.ai.platforms.find(
            (platform) =>
              platform.id === String(rawDefault.platformId) &&
              (platform.enabled !== false || platform.id === base.ai.activeId)
          )
        : undefined) || activePlatform;
    base.ai.defaultModel = {
      platformId: defaultTarget?.id || base.ai.platforms[0].id,
      model:
        String(rawDefault?.model || '').trim() ||
        defaultTarget?.model ||
        base.ai.platforms[0].model
    };

    const presetVersion = Number(raw.ai?.presetVersion) || 0;
    if (presetVersion < AI_PRESET_VERSION) {
      for (const preset of AI_PRESETS) {
        const exists = base.ai.platforms.some(
          (item) => item.id === preset.id || AI_PRESET_ALIASES[item.id] === preset.id
        );
        if (!exists) {
          base.ai.platforms.push({
            ...preset,
            models: [...(preset.models || [])]
          });
        }
      }
    }
    base.ai.presetVersion = AI_PRESET_VERSION;

    const temperature = Number(raw.ai?.temperature);
    if (Number.isFinite(temperature)) {
      base.ai.temperature = Math.min(2, Math.max(0, Math.round(temperature * 100) / 100));
    }
    const chatTemperature = Number(raw.ai?.chatTemperature);
    if (Number.isFinite(chatTemperature)) {
      base.ai.chatTemperature = Math.min(
        2,
        Math.max(0, Math.round(chatTemperature * 100) / 100)
      );
    }
    const maxTokensVersion = Number(raw.ai?.maxTokensVersion) || 0;
    const maxTokens = Number(raw.ai?.maxTokens);
    if (Number.isFinite(maxTokens)) {
      base.ai.maxTokens = Math.min(128000, Math.max(256, Math.round(maxTokens)));
      // 旧版本默认 64000：没带版本号的老配置迁移到 128000；用户后来手动设 64000 会保留。
      if (maxTokensVersion < 1 && base.ai.maxTokens === 64000) {
        base.ai.maxTokens = 128000;
      }
    }
    base.ai.chatBudgetTokens = Math.min(
      10_000_000,
      Math.max(0, Math.round(Number(raw.ai?.chatBudgetTokens) || 0))
    );
    base.ai.maxTokensVersion = 1;
    base.ai.contextAutoCompress = raw.ai?.contextAutoCompress !== false;
    const keepRecent = Number(raw.ai?.contextKeepRecent);
    if (Number.isFinite(keepRecent)) {
      base.ai.contextKeepRecent = Math.min(50, Math.max(2, Math.round(keepRecent)));
    }
    const compressTokens = Number(raw.ai?.contextCompressTokens);
    if (Number.isFinite(compressTokens)) {
      base.ai.contextCompressTokens = Math.min(
        200000,
        Math.max(2000, Math.round(compressTokens))
      );
    }
    if (Array.isArray(raw.ai?.chatPrompts)) {
      base.ai.chatPrompts = raw.ai.chatPrompts
        .filter(
          (item): item is PromptTemplate =>
            Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
        )
        .map((item, index) => ({
          id: String(item.id || `chat-prompt-${index}`),
          name: String(item.name || '').slice(0, 40),
          text: String(item.text || '').slice(0, 4000)
        }))
        .filter((item) => item.name.trim());
    }
    base.ai.stream = raw.ai?.stream !== false;
    base.ai.preProofread = raw.ai?.preProofread === true;
    base.ai.sendOnEnter = raw.ai?.sendOnEnter !== false;
    base.ai.appTools = raw.ai?.appTools !== false;
    base.ai.expandReasoning = raw.ai?.expandReasoning === true;

    const rawTasks = raw.ai?.taskModels;
    if (rawTasks && typeof rawTasks === 'object') {
      const taskModels: Partial<Record<AiTask, AiTaskModel>> = {};
      const table = rawTasks as Record<string, { platformId?: unknown; model?: unknown }>;
      for (const task of AI_TASKS) {
        const item = table[task.id];
        if (!item || typeof item !== 'object') continue;
        const platformId = String(item.platformId || '').trim();
        const model = String(item.model || '').trim().slice(0, 120);
        if (!platformId && !model) continue;
        if (platformId && !base.ai.platforms.some((platform) => platform.id === platformId)) {
          continue;
        }
        taskModels[task.id] = { platformId, model };
      }
      base.ai.taskModels = taskModels;
    }

    if (raw.ai?.capabilities && typeof raw.ai.capabilities === 'object') {
      const capabilities: Record<
        string,
        { vision?: boolean; audio?: boolean; web?: boolean; contextWindow?: number }
      > = {};
      for (const [key, value] of Object.entries(
        raw.ai.capabilities as Record<string, unknown>
      ).slice(0, 500)) {
        if (!key || typeof value !== 'object' || !value) continue;
        const row = value as {
          vision?: unknown;
          audio?: unknown;
          web?: unknown;
          contextWindow?: unknown;
        };
        const entry: {
          vision?: boolean;
          audio?: boolean;
          web?: boolean;
          contextWindow?: number;
        } = {};
        if (typeof row.vision === 'boolean') entry.vision = row.vision;
        if (typeof row.audio === 'boolean') entry.audio = row.audio;
        if (typeof row.web === 'boolean') entry.web = row.web;
        if (Number.isFinite(Number(row.contextWindow)) && Number(row.contextWindow) > 0) {
          entry.contextWindow = Math.min(10_000_000, Math.round(Number(row.contextWindow)));
        }
        if (Object.keys(entry).length) capabilities[String(key).slice(0, 200)] = entry;
      }
      base.ai.capabilities = capabilities;
    }

    if (Array.isArray(raw.ai?.profiles)) {      base.ai.profiles = raw.ai.profiles
        .filter(
          (profile) => profile && typeof profile === 'object' && String(profile.id || '').trim()
        )
        .slice(0, 30)
        .map((profile) => {
          const toolModes = ['all', 'none', 'custom'];
          const temperature = Number(profile.temperature);
          const maxTokens = Number(profile.maxTokens);
          return {
            id: String(profile.id).slice(0, 60),
            name: String(profile.name || '助手').trim().slice(0, 40) || '助手',
            icon: String(profile.icon || '🤖').trim().slice(0, 8) || '🤖',
            description: String(profile.description || '').trim().slice(0, 200),
            prompt: String(profile.prompt || '').slice(0, 20000),
            platformId: String(profile.platformId || '').trim().slice(0, 60),
            model: String(profile.model || '').trim().slice(0, 120),
            skillIds: Array.isArray(profile.skillIds)
              ? profile.skillIds.map(String).filter(Boolean).slice(0, 30)
              : [],
            toolMode: toolModes.includes(String(profile.toolMode))
              ? (profile.toolMode as 'all' | 'none' | 'custom')
              : 'all',
            toolIds: Array.isArray(profile.toolIds)
              ? profile.toolIds.map(String).filter(Boolean).slice(0, 100)
              : [],
            web: profile.web === true,
            temperature: Number.isFinite(temperature)
              ? Math.min(2, Math.max(0, Math.round(temperature * 100) / 100))
              : null,
            maxTokens: Number.isFinite(maxTokens)
              ? Math.min(128000, Math.max(256, Math.round(maxTokens)))
              : null
          };
        });
    }

    if (raw.usage && typeof raw.usage === 'object') {
      base.usage.enabled = raw.usage.enabled !== false;
      const rawPrices = raw.usage.prices;
      if (rawPrices && typeof rawPrices === 'object') {
        for (const [model, price] of Object.entries(rawPrices)) {
          const id = String(model || '').trim().slice(0, 80);
          const input = (price as { input?: unknown })?.input;
          const output = (price as { output?: unknown })?.output;
          if (!id || typeof input !== 'number' || typeof output !== 'number') continue;
          if (!Number.isFinite(input) || !Number.isFinite(output)) continue;
          base.usage.prices[id] = {
            input: Math.min(100000, Math.max(0, input)),
            output: Math.min(100000, Math.max(0, output))
          };
        }
      }
    }

    if (raw.tts && typeof raw.tts === 'object') {
      base.tts.enabled = raw.tts.enabled !== false;
      const engines = ['edge', 'sapi', 'openai'];
      base.tts.engine = engines.includes(raw.tts.engine as string)
        ? (raw.tts.engine as (typeof engines)[number] as AppSettings['tts']['engine'])
        : 'edge';
      base.tts.voice = String(raw.tts.voice || base.tts.voice).slice(0, 120);
      const rate = Number(raw.tts.rate);
      if (Number.isFinite(rate)) base.tts.rate = Math.min(2, Math.max(0.5, Math.round(rate * 10) / 10));
      const volume = Number(raw.tts.volume);
      if (Number.isFinite(volume)) base.tts.volume = Math.min(100, Math.max(0, Math.round(volume)));
      const auto = raw.tts.autoRead;
      if (auto && typeof auto === 'object') {
        base.tts.autoRead.chat = auto.chat === true;
        base.tts.autoRead.summary = auto.summary === true;
        base.tts.autoRead.note = auto.note === true;
      }
      const openai = raw.tts.openai;
      if (openai && typeof openai === 'object') {
        base.tts.openai.baseUrl = String(openai.baseUrl || '').trim().slice(0, 300);
        base.tts.openai.apiKey = String(openai.apiKey || '');
        base.tts.openai.model = String(openai.model || '').trim().slice(0, 120);
        base.tts.openai.voice = String(openai.voice || '').trim().slice(0, 60);
      }
    }

    if (raw.image && typeof raw.image === 'object') {
      base.image.enabled = raw.image.enabled === true;
      base.image.provider = ['openai', 'a1111', 'comfyui'].includes(String(raw.image.provider))
        ? (raw.image.provider as AppSettings['image']['provider'])
        : 'openai';
      base.image.baseUrl = String(raw.image.baseUrl || base.image.baseUrl).trim().slice(0, 300);
      base.image.apiKey = String(raw.image.apiKey || '');
      base.image.model = String(raw.image.model || base.image.model).trim().slice(0, 120);
      base.image.size = String(raw.image.size || base.image.size).trim().slice(0, 40);
      const steps = Number(raw.image.steps);
      if (Number.isFinite(steps)) base.image.steps = Math.min(80, Math.max(1, Math.round(steps)));
      base.image.workflow = String(raw.image.workflow || '').slice(0, 200000);
    }
    if (raw.ocr && typeof raw.ocr === 'object') {
      base.ocr.engine = ['system', 'paddle', 'ai'].includes(String(raw.ocr.engine))
        ? (raw.ocr.engine as AppSettings['ocr']['engine'])
        : 'system';
      base.ocr.lang = String(raw.ocr.lang || 'auto').trim().slice(0, 40) || 'auto';
      base.ocr.paddleUrl = String(raw.ocr.paddleUrl || '').trim().slice(0, 300);
    }

    if (raw.knowledge && typeof raw.knowledge === 'object') {
      base.knowledge.enabled = raw.knowledge.enabled === true;
      base.knowledge.provider = raw.knowledge.provider === 'local' ? 'local' : 'platform';
      base.knowledge.platformId = String(raw.knowledge.platformId || '').trim().slice(0, 60);
      base.knowledge.model =
        String(raw.knowledge.model || '').trim().slice(0, 120) ||
        'text-embedding-3-small';
    }

    if (raw.asr && typeof raw.asr === 'object') {
      // 旧默认值（120s / 1 并发 / 20MB / 120s 超时）是历史遗留：
      // 与插件对齐后应迁移到 600s / 4 并发 / 50MB / 180s。
      // 只有四项都仍是旧默认值时才迁移，用户手动改过的配置不动。
      const legacyAsrDefaults =
        Number(raw.asr.chunkSeconds) === 120 &&
        Number(raw.asr.concurrency) === 1 &&
        Number(raw.asr.maxFileMb) === 20 &&
        Number(raw.asr.timeoutSeconds) === 120;
      const asrIncoming = Array.isArray(raw.asr.platforms) ? raw.asr.platforms : [];
      if (asrIncoming.length) {
        const platforms: AsrPlatform[] = [];
        const seenAsr = new Set<string>();
        for (const item of asrIncoming) {
          if (!item || typeof item !== 'object') continue;
          const id = String(item.id || '').trim();
          if (!id || seenAsr.has(id)) continue;
          seenAsr.add(id);
          const preset = ASR_PRESETS.find((candidate) => candidate.id === id);
          platforms.push({
            id,
            name: String(item.name || id),
            baseUrl: String(item.baseUrl || preset?.baseUrl || ''),
            apiKey: String(item.apiKey || ''),
            model: String(item.model || preset?.model || ''),
            models: Array.isArray(item.models)
              ? item.models.map(String)
              : [...(preset?.models || [])],
            homepage: String(item.homepage || preset?.homepage || ''),
            keyUrl: String(item.keyUrl || preset?.keyUrl || ''),
            transport: item.transport || preset?.transport || 'multipart',
            paramStyle: item.paramStyle || preset?.paramStyle || 'auto',
            audioFormat: item.audioFormat || preset?.audioFormat || 'auto',
            keyField: String(item.keyField || preset?.keyField || 'file'),
            kind:
              item.kind === 'local-whisper' || preset?.kind === 'local-whisper'
                ? 'local-whisper'
                : undefined,
            localExe: String(item.localExe || ''),
            localModel: String(item.localModel || '')
          });
        }
        if (platforms.length) base.asr.platforms = platforms;
      }
      const asrActive = String(raw.asr.activeId || '');
      base.asr.activeId = base.asr.platforms.some((platform) => platform.id === asrActive)
        ? asrActive
        : base.asr.platforms[0].id;
      if (typeof raw.asr.language === 'string')
        base.asr.language = raw.asr.language.trim() || 'auto';
      const chunk = Number(raw.asr.chunkSeconds);
      if (Number.isFinite(chunk))
        base.asr.chunkSeconds = Math.min(600, Math.max(45, Math.round(chunk)));
      const transports = ['auto', 'multipart', 'base64-json', 'chat-audio'];
      base.asr.transport = transports.includes(raw.asr.transport) ? raw.asr.transport : 'auto';
      const formats = ['auto', 'm4a', 'wav'];
      base.asr.audioFormat = formats.includes(raw.asr.audioFormat) ? raw.asr.audioFormat : 'auto';
      const concurrency = Number(raw.asr.concurrency);
      if (Number.isFinite(concurrency)) {
        base.asr.concurrency = Math.min(8, Math.max(1, Math.round(concurrency)));
      }
      const timeout = Number(raw.asr.timeoutSeconds);
      if (Number.isFinite(timeout)) {
        base.asr.timeoutSeconds = Math.min(1800, Math.max(30, Math.round(timeout)));
      }
      const maxFileMb = Number(raw.asr.maxFileMb);
      if (Number.isFinite(maxFileMb)) {
        base.asr.maxFileMb = Math.min(100, Math.max(1, Math.round(maxFileMb)));
      }
      const overlap = Number(raw.asr.overlapSeconds);
      if (Number.isFinite(overlap)) {
        base.asr.overlapSeconds = Math.min(30, Math.max(0, Math.round(overlap)));
      }
      const localThreads = Number(raw.asr.localThreads);
      if (Number.isFinite(localThreads)) {
        base.asr.localThreads = Math.min(32, Math.max(1, Math.round(localThreads)));
      }
      base.asr.autoOptimizeAfter = raw.asr.autoOptimizeAfter === true;
      base.asr.autoApplyAfter = raw.asr.autoApplyAfter === true;
      if (legacyAsrDefaults) {
        base.asr.chunkSeconds = 600;
        base.asr.concurrency = 4;
        base.asr.maxFileMb = 50;
        base.asr.timeoutSeconds = 180;
      }
    }

    const templates: PromptTemplate[] = [];
    const rawTemplates = Array.isArray(raw.prompt?.templates) ? raw.prompt.templates : [];
    for (const item of rawTemplates) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      if (!id) continue;
      templates.push({
        id,
        name: String(item.name || id),
        text: String(item.text || '')
      });
    }
    if (templates.length) {
      const defaultTemplate = templates.find((template) => template.id === 'default');
      if (
        defaultTemplate &&
        (defaultTemplate.text.trim() === LEGACY_DEFAULT_PROMPT ||
          defaultTemplate.text.trim() === PREVIOUS_DEFAULT_PROMPT)
      ) {
        defaultTemplate.text = DEFAULT_PROMPT;
      }
      if (defaultTemplate && /^你是一个严谨的中文视频笔记助手/.test(defaultTemplate.text.trim())) {
        defaultTemplate.text = DEFAULT_PROMPT;
        defaultTemplate.name = '默认（视频整理）';
      }
      // 旧版「精简」模板写死了 300 字上限，导致总结被截短；未自定义过的模板直接升级。
      const brief = templates.find((template) => template.id === 'brief');
      if (brief && brief.text.includes('总字数控制在 300 字以内')) {
        brief.text =
          '用 Markdown 输出简洁总结，先给结论再列要点；保留关键数字、结论与步骤，不要为了短而删信息，也不要重复灌水。只依据字幕，不要编造；不确定的地方标注「不确定」。';
      }
      base.prompt.templates = templates;
      const promptActive = String(raw.prompt?.activeId || '');
      base.prompt.activeId = templates.some((template) => template.id === promptActive)
        ? promptActive
        : templates[0].id;
    } else if (typeof raw.prompt?.summary === 'string' && raw.prompt.summary.trim()) {
      // 旧版本只有单条 prompt.summary，迁移成默认模板。
      base.prompt.templates = [{ id: 'default', name: '默认', text: raw.prompt.summary.trim() }];
      base.prompt.activeId = 'default';
    }

    if (typeof raw.prompt?.chat === 'string' && raw.prompt.chat.trim()) {
      const text = raw.prompt.chat.trim();
      // 旧默认提示词是“只依据字幕”，升级后统一换成通用助手；自定义过的保持原样。
      base.prompt.chat = text === LEGACY_CHAT_PROMPT.trim() ? DEFAULT_CHAT_PROMPT : text;
    }
    // 「总结格式规则」不再单独暴露：旧版本存过的自定义规则并入当前模板，
    // 保证设置里只有一个输入框，同时不丢用户写过的东西；内置默认大段规则直接丢弃。
    const storedRules =
      typeof raw.prompt?.summaryFormatRules === 'string'
        ? raw.prompt.summaryFormatRules.trim()
        : '';
    base.prompt.summaryFormatRules = '';
    if (storedRules && !isBuiltinSummaryFormatRules(storedRules)) {
      const activeTemplate =
        base.prompt.templates.find((template) => template.id === base.prompt.activeId) ||
        base.prompt.templates[0];
      if (activeTemplate && !activeTemplate.text.includes(storedRules)) {
        activeTemplate.text = `${activeTemplate.text.trim()}\n\n${storedRules.slice(0, 30000)}`.trim();
      }
    }
    if (typeof raw.prompt?.translate === 'string' && raw.prompt.translate.trim()) {
      base.prompt.translate = raw.prompt.translate.trim();
    }
    if (typeof raw.prompt?.optimize === 'string' && raw.prompt.optimize.trim()) {
      base.prompt.optimize = raw.prompt.optimize.trim();
    }
    if (typeof raw.prompt?.chapters === 'string' && raw.prompt.chapters.trim()) {
      base.prompt.chapters = raw.prompt.chapters.trim();
    }

    if (raw.export && typeof raw.export === 'object') {
      base.export.format = EXPORT_FORMATS.includes(raw.export.format) ? raw.export.format : 'md';
      base.export.includeTimestamps = raw.export.includeTimestamps !== false;
      const pattern = String(raw.export.filenamePattern || '').trim();
      base.export.filenamePattern = pattern || '{title}';
      const templates = ['plain', 'timestamped', 'notes', 'meeting'];
      base.export.template = templates.includes(raw.export.template)
        ? raw.export.template
        : 'timestamped';
      const fontSize = Number(raw.export.assFontSize);
      if (Number.isFinite(fontSize)) {
        base.export.assFontSize = Math.min(96, Math.max(12, Math.round(fontSize)));
      }
      base.export.estimateTimestamps = raw.export.estimateTimestamps !== false;
    }

    if (raw.mcp && typeof raw.mcp === 'object') {
      base.mcp.enabled = raw.mcp.enabled === true;
      const callTimeout = Number(raw.mcp.callTimeoutMs);
      if (Number.isFinite(callTimeout)) {
        base.mcp.callTimeoutMs = Math.min(300000, Math.max(5000, Math.round(callTimeout)));
      }
      const maxRounds = Number(raw.mcp.maxToolRounds);
      if (Number.isFinite(maxRounds)) {
        base.mcp.maxToolRounds = Math.min(12, Math.max(1, Math.round(maxRounds)));
      }
      base.mcp.approvalMode = ['off', 'write', 'all'].includes(String(raw.mcp.approvalMode))
        ? (raw.mcp.approvalMode as 'off' | 'write' | 'all')
        : 'write';
      if (Array.isArray(raw.mcp.servers)) {
        base.mcp.servers = raw.mcp.servers
          .filter(
            (server) => server && typeof server === 'object' && String(server.id || '').trim()
          )
          .map((server) => ({
            id: String(server.id),
            name: String(server.name || 'MCP 服务'),
            url: String(server.url || ''),
            token: String(server.token || ''),
            headers:
              server.headers && typeof server.headers === 'object'
                ? Object.fromEntries(
                    Object.entries(server.headers)
                      .filter(([key, value]) => key && value)
                      .map(([key, value]) => [String(key), String(value)])
                  )
                : {},
            enabled: server.enabled !== false,
            transport:
              server.transport === 'sse'
                ? 'sse'
                : server.transport === 'stdio'
                  ? 'stdio'
                  : 'http',
            command: String(server.command || '').trim(),
            args: Array.isArray(server.args)
              ? server.args.map((arg) => String(arg)).filter((arg) => arg.trim())
              : [],
            cwd: String(server.cwd || '').trim(),
            env:
              server.env && typeof server.env === 'object'
                ? Object.fromEntries(
                    Object.entries(server.env)
                      .filter(([key, value]) => key && value)
                      .map(([key, value]) => [String(key), String(value)])
                  )
                : {},
            toolNames: Array.isArray(server.toolNames)
              ? server.toolNames.map((name) => String(name)).filter(Boolean)
              : [],
            subscriptions: Array.isArray(server.subscriptions)
              ? server.subscriptions.map((uri) => String(uri)).filter(Boolean).slice(0, 50)
              : [],
            ...(server.oauth && typeof server.oauth === 'object' && server.oauth.accessToken
              ? {
                  oauth: {
                    accessToken: String(server.oauth.accessToken),
                    refreshToken: server.oauth.refreshToken
                      ? String(server.oauth.refreshToken)
                      : undefined,
                    expiresAt: Number(server.oauth.expiresAt) || undefined,
                    tokenEndpoint: String(server.oauth.tokenEndpoint || ''),
                    clientId: String(server.oauth.clientId || ''),
                    scope: server.oauth.scope ? String(server.oauth.scope) : undefined
                  }
                }
              : {})
          }));
      }
    }

    if (raw.skills && typeof raw.skills === 'object') {
      base.skills.enabled = raw.skills.enabled !== false;
      if (Array.isArray(raw.skills.items)) {
        base.skills.items = raw.skills.items
          .filter((item) => item && typeof item === 'object' && String(item.id || '').trim())
          .map((item) => ({
            id: String(item.id),
            name: String(item.name || '未命名技能'),
            description: String(item.description || ''),
            body: String(item.body || ''),
            icon: String(item.icon || '✨'),
            enabled: item.enabled !== false,
            source: ['builtin', 'manual', 'file'].includes(item.source) ? item.source : 'manual',
            ...(item.sourceUrl ? { sourceUrl: String(item.sourceUrl).slice(0, 2000) } : {}),
            ...(item.category ? { category: String(item.category).slice(0, 40) } : {})
          }));
      }
      // 新增内置技能时补进老配置；版本号避免用户删掉后又被加回来。
      const skillsVersion = Number(raw.skills.builtinVersion) || 0;
      if (skillsVersion < 2) {
        for (const builtin of DEFAULT_SETTINGS.skills.items) {
          if (!base.skills.items.some((item) => item.id === builtin.id)) {
            base.skills.items.push({ ...builtin });
          }
        }
      }
      base.skills.builtinVersion = 2;
      base.skills.indexUrl =
        typeof raw.skills.indexUrl === 'string' ? raw.skills.indexUrl.slice(0, 2000) : '';
    }

    if (raw.search && typeof raw.search === 'object') {
      base.search.enabled = raw.search.enabled === undefined ? true : raw.search.enabled === true;

      let platforms: SearchPlatform[] = [];
      if (Array.isArray(raw.search.platforms)) {
        const seen = new Set<string>();
        for (const item of raw.search.platforms) {
          if (!item || typeof item !== 'object') continue;
          const id = String(item.id || '').trim();
          if (!id || seen.has(id)) continue;
          seen.add(id);
          platforms.push({
            id,
            name: String(item.name || id),
            kind: String(item.kind || 'custom'),
            baseUrl: String(item.baseUrl || ''),
            apiKey: String(item.apiKey || ''),
            homepage: String(item.homepage || ''),
            keyUrl: String(item.keyUrl || ''),
            reuseAiKey: String(item.reuseAiKey || '')
          });
        }
      }

      if (!platforms.length) {
        platforms = SEARCH_PRESETS.map((platform) => ({ ...platform }));
        const legacyId = String(raw.search.provider || '').trim();
        const hit = platforms.find(
          (platform) => platform.id === legacyId || platform.kind === legacyId
        );
        if (hit) {
          if (raw.search.apiKey) hit.apiKey = String(raw.search.apiKey || '').trim();
          base.search.activeId = hit.id;
        }
      }
      if (platforms.length) base.search.platforms = platforms;

      // 旧版 Exa 预设名/地址升级到免 Key 的 MCP 端点；用户自定义过的地址保留。
      const exaPlatform = base.search.platforms.find(
        (platform) => platform.id === 'exa' && platform.kind === 'exa'
      );
      if (exaPlatform) {
        if (exaPlatform.name === 'Exa（语义搜索）') {
          exaPlatform.name = 'Exa MCP（免 Key，推荐）';
        }
        if (!exaPlatform.baseUrl || exaPlatform.baseUrl === 'https://api.exa.ai/search') {
          exaPlatform.baseUrl = 'https://mcp.exa.ai/mcp';
        }
      }
      // 新增的 Exa API / Firecrawl 搜索预设补进老配置，已有同名项不覆盖。
      for (const preset of SEARCH_PRESETS) {
        if (
          !['exa-api', 'firecrawl-search', 'querit', 'deepseek-search', 'tencent-wsa'].includes(
            preset.id
          )
        )
          continue;
        if (!base.search.platforms.some((platform) => platform.id === preset.id)) {
          base.search.platforms.push({ ...preset });
        }
      }

      const activeId = String(raw.search.activeId || '');
      base.search.activeId = base.search.platforms.some((platform) => platform.id === activeId)
        ? activeId
        : base.search.platforms[0].id;

      const fetchKinds = ['direct', 'jina', 'tavily', 'exa', 'firecrawl', 'deepseek-fetch', 'custom'];
      let fetchPlatforms: SearchPlatform[] = [];
      if (Array.isArray(raw.search.fetchPlatforms)) {
        const seen = new Set<string>();
        for (const item of raw.search.fetchPlatforms) {
          if (!item || typeof item !== 'object') continue;
          const id = String(item.id || '').trim();
          if (!id || seen.has(id)) continue;
          seen.add(id);
          fetchPlatforms.push({
            id,
            name: String(item.name || id),
            kind: fetchKinds.includes(String(item.kind)) ? String(item.kind) : 'custom',
            baseUrl: String(item.baseUrl || ''),
            apiKey: String(item.apiKey || '')
          });
          if (fetchPlatforms.length >= 12) break;
        }
      }
      if (!fetchPlatforms.length) {
        fetchPlatforms = [
          {
            id: 'jina',
            name: 'Jina Reader（免 Key）',
            kind: 'jina',
            baseUrl: 'https://r.jina.ai',
            apiKey: ''
          },
          { id: 'direct', name: '内置抓取（免 Key）', kind: 'direct', baseUrl: '', apiKey: '' }
        ];
      } else if (!fetchPlatforms.some((platform) => platform.id === 'jina')) {
        // 老配置只有内置抓取时补上 Jina 选项；是否切换仍由用户决定。
        fetchPlatforms.push({
          id: 'jina',
          name: 'Jina Reader（免 Key）',
          kind: 'jina',
          baseUrl: 'https://r.jina.ai',
          apiKey: ''
        });
      }
      base.search.fetchPlatforms = fetchPlatforms;
      const fetchActiveId = String(raw.search.fetchActiveId || '');
      base.search.fetchActiveId = fetchPlatforms.some((platform) => platform.id === fetchActiveId)
        ? fetchActiveId
        : fetchPlatforms[0].id;
      base.search.preferModelWeb = raw.search.preferModelWeb === true;

      const maxResults = Number(raw.search.maxResults);
      if (Number.isFinite(maxResults)) {
        base.search.maxResults = Math.min(100, Math.max(1, Math.round(maxResults)));
      }
      base.search.toolSearchLimit = Math.max(
        1,
        Math.min(20, Number(raw.search.toolSearchLimit) || 5)
      );
      base.search.toolFetchLimit = Math.max(
        1,
        Math.min(10, Number(raw.search.toolFetchLimit) || 3)
      );
      base.search.toolMaxRounds = Math.max(
        1,
        Math.min(20, Number(raw.search.toolMaxRounds) || 10)
      );
      base.search.includeContent = raw.search.includeContent !== false;
      const ranges = ['any', 'year', 'month', 'week'];
      base.search.timeRange = ranges.includes(raw.search.timeRange) ? raw.search.timeRange : 'any';
      base.search.verify = raw.search.verify === true;
      base.search.planQueries = Math.max(1, Math.min(4, Number(raw.search.planQueries) || 3));
      base.search.chatReadPages = Math.max(
        1,
        Math.min(10, Number(raw.search.chatReadPages) || 2)
      );
      base.search.keylessFallback = raw.search.keylessFallback !== false;
      const keylessOrder = Array.isArray(raw.search.keylessOrder)
        ? raw.search.keylessOrder
            .map((item) =>
              String(item || '')
                .trim()
                .toLowerCase()
            )
            .filter((item) => ['exa', 'anysearch', 'searxng'].includes(item))
        : [];
      base.search.keylessOrder = keylessOrder.length
        ? [...new Set<string>(keylessOrder)]
        : ['exa', 'anysearch'];
      const cacheMinutes = Number(raw.search.cacheMinutes);
      if (Number.isFinite(cacheMinutes)) {
        base.search.cacheMinutes = Math.min(60, Math.max(0, Math.round(cacheMinutes)));
      }
      base.search.autoSearchOnChat = raw.search.autoSearchOnChat === true;
      base.search.autoSearchAi = raw.search.autoSearchAi === true;
      // 0.164 起默认联网改为“自动”；老配置一次性升级，之后不再覆盖用户选择。
      if ((Number(raw.search.chatWebDefaultVersion) || 0) < 1) {
        base.search.autoSearchOnChat = true;
        base.search.autoSearchAi = true;
      }
      base.search.chatWebDefaultVersion = 1;
      base.search.alwaysSearchOnChat = raw.search.alwaysSearchOnChat === true;
      base.search.useVideoMeta = raw.search.useVideoMeta !== false;
      base.search.useComments =
        raw.search.useComments === undefined ? true : raw.search.useComments === true;
      base.search.hotCommentCount = Math.max(
        1,
        Math.min(30, Number(raw.search.hotCommentCount) || 12)
      );
      base.search.fetchPages = raw.search.fetchPages === true;
      const snippetChars = Number(raw.search.snippetChars);
      if (Number.isFinite(snippetChars)) {
        base.search.snippetChars = Math.min(20000, Math.max(200, Math.round(snippetChars)));
      }
      // 0.164 起对话检索默认多读一点：老配置一次性升级，之后尊重用户的值。
      if ((Number(raw.search.chatEvidenceVersion) || 0) < 1) {
        if (base.search.maxResults === 5) base.search.maxResults = 8;
        if ((base.search.chatReadPages || 2) === 2) base.search.chatReadPages = 3;
        if (base.search.snippetChars === 2000) base.search.snippetChars = 3000;
      }
      base.search.chatEvidenceVersion = 1;
      base.search.snippetMode = raw.search.snippetMode === 'none' ? 'none' : 'truncate';
      if (Array.isArray(raw.search.blacklist)) {
        base.search.blacklist = raw.search.blacklist
          .map((item) => String(item || '').trim())
          .filter(Boolean)
          .slice(0, 5000);
      }
    }

    if (raw.correction && typeof raw.correction === 'object') {
      base.correction.enabled = raw.correction.enabled !== false;
      const groups = Array.isArray(raw.correction.groups) ? raw.correction.groups : [];
      base.correction.groups = groups
        .filter((group) => group && typeof group === 'object' && String(group.id || '').trim())
        .map((group) => ({
          id: String(group.id),
          name: String(group.name || '规则组'),
          enabled: group.enabled !== false,
          rules: (Array.isArray(group.rules) ? group.rules : [])
            .filter((rule) => rule && typeof rule === 'object' && String(rule.id || '').trim())
            .map((rule) => ({
              id: String(rule.id),
              pattern: String(rule.pattern || ''),
              replacement: String(rule.replacement || ''),
              regex: rule.regex === true,
              caseSensitive: rule.caseSensitive === true
            }))
        }));

      const glossary = raw.correction.glossary;
      if (glossary && typeof glossary === 'object') {
        base.correction.glossary.enabled = glossary.enabled !== false;
        base.correction.glossary.terms = (Array.isArray(glossary.terms) ? glossary.terms : [])
          .filter((term) => term && typeof term === 'object' && String(term.id || '').trim())
          .map((term) => ({
            id: String(term.id),
            from: String(term.from || ''),
            to: String(term.to || ''),
            note: String(term.note || '')
          }));
      }
    }

    if (raw.plugins && typeof raw.plugins === 'object') {
      const marketUrl = String(raw.plugins.marketUrl || '').trim().slice(0, 500);
      base.plugins.marketUrl = /^https?:\/\//i.test(marketUrl) ? marketUrl : '';
    }

    if (raw.agent && typeof raw.agent === 'object') {
      base.agent.enabled = raw.agent.enabled === true;
      const agentPort = Number(raw.agent.port);
      if (Number.isFinite(agentPort) && agentPort >= 1024 && agentPort <= 65535) {
        base.agent.port = Math.floor(agentPort);
      }
      base.agent.token = typeof raw.agent.token === 'string' ? raw.agent.token : '';
      base.agent.trusted = raw.agent.trusted === true;
    }

    if (raw.extensions && typeof raw.extensions === 'object') {
      const extensions = raw.extensions as { enabled?: unknown; items?: unknown };
      base.extensions.enabled = extensions.enabled !== false;
      base.extensions.items = normalizeBrowserExtensions(extensions.items);
    }

    if (raw.bridge && typeof raw.bridge === 'object') {
      base.bridge.enabled = raw.bridge.enabled !== false;
      const port = Number(raw.bridge.port);
      if (Number.isFinite(port) && port >= 1024 && port <= 65535)
        base.bridge.port = Math.floor(port);
      base.bridge.token = typeof raw.bridge.token === 'string' ? raw.bridge.token : '';
    }

    if (raw.update && typeof raw.update === 'object') {
      base.update.autoCheck = raw.update.autoCheck !== false;
      base.update.autoDownload = raw.update.autoDownload === true;
      base.update.skippedVersion = String(raw.update.skippedVersion || '').trim();
      base.update.feedUrl = typeof raw.update.feedUrl === 'string' ? raw.update.feedUrl.trim() : '';
    }
  }

  return base;
}

function eachPlatform(
  settings: AppSettings,
  visit: (platform: { apiKey: string }, group: 'ai' | 'asr' | 'search') => void
): void {
  for (const platform of settings.ai.platforms) visit(platform, 'ai');
  for (const platform of settings.asr.platforms) visit(platform, 'asr');
  for (const platform of settings.search.platforms) visit(platform, 'search');
}

/** 磁盘 → 内存：DPAPI 密文解成明文；老版本明文原样返回。 */
function openSecrets(settings: AppSettings): AppSettings {
  eachPlatform(settings, (platform) => {
    platform.apiKey = openSecret(platform.apiKey);
  });
  for (const platform of settings.ai.platforms) {
    platform.extraKeys = (platform.extraKeys || []).map((key) => openSecret(key));
  }
  settings.tts.openai.apiKey = openSecret(settings.tts.openai.apiKey);
  settings.image.apiKey = openSecret(settings.image.apiKey);
  return settings;
}

/** 内存 → 磁盘：只加密非空 Key；已经封装的不要重复加密。 */
function sealSecrets(settings: AppSettings): AppSettings {
  const clone: AppSettings = JSON.parse(JSON.stringify(settings));
  eachPlatform(clone, (platform) => {
    platform.apiKey = sealSecret(platform.apiKey);
  });
  for (const platform of clone.ai.platforms) {
    platform.extraKeys = (platform.extraKeys || []).map((key) => sealSecret(key));
  }
  clone.tts.openai.apiKey = sealSecret(clone.tts.openai.apiKey);
  clone.image.apiKey = sealSecret(clone.image.apiKey);
  return clone;
}

/** 导出/诊断/备份用：Key 与桥 Token 一律置空，导入时保留本机原值。 */
export function stripSecrets(settings: AppSettings): AppSettings {
  const clone: AppSettings = JSON.parse(JSON.stringify(settings));
  eachPlatform(clone, (platform) => {
    platform.apiKey = '';
  });
  for (const platform of clone.ai.platforms) platform.extraKeys = [];
  clone.bridge.token = '';
  clone.tts.openai.apiKey = '';
  clone.image.apiKey = '';
  return clone;
}

export function settingsForExport(): AppSettings {
  return stripSecrets(loadSettings());
}

/**
 * 启动时把老版本的明文 Key 原地加密。
 * 只在确实存在明文 Key 时写盘，避免每次启动都重写 settings.json。
 */
export function migrateSettingsSecrets(): number {
  try {
    // 系统没有可用 keyring 时保持明文，不要每次启动都重写文件。
    if (!canEncrypt()) return 0;
    // 首次启动还没有 settings.json，属于正常情况，不要打错误日志。
    if (!fs.existsSync(settingsFile())) return 0;
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    const groups = [raw?.ai?.platforms, raw?.asr?.platforms, raw?.search?.platforms];
    let plaintext = 0;
    for (const group of groups) {
      if (!Array.isArray(group)) continue;
      for (const platform of group) {
        const key = String(platform?.apiKey || '');
        if (key && !isSealedSecret(key)) plaintext += 1;
        for (const extra of platform?.extraKeys || []) {
          const value = String(extra || '');
          if (value && !isSealedSecret(value)) plaintext += 1;
        }
      }
    }
    if (!plaintext) return 0;
    saveSettings(loadSettings());
    console.log(`[settings] 已加密 ${plaintext} 个 API Key`);
    return plaintext;
  } catch (error) {
    console.warn('[settings] Key 加密迁移失败:', (error as Error).message);
    return 0;
  }
}

/**
 * 从备份恢复设置：备份里的 Key 是空的，合并时保留本机现有 Key，
 * 避免「恢复一份备份把 API Key 清空」。
 */
export function restoreSettingsFromBackup(raw: unknown): AppSettings {
  const current = loadSettings();
  const incoming = normalize(raw);
  return saveSettings(mergeSecrets(incoming, current));
}

export function loadSettings(): AppSettings {
  let settings: AppSettings;
  try {
    const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    settings = openSecrets(normalize(raw));
  } catch {
    // 主文件损坏/被清空时尝试上一份备份，避免用户保存的网址、提示词直接消失。
    try {
      const raw = JSON.parse(fs.readFileSync(`${settingsFile()}.bak`, 'utf8'));
      settings = openSecrets(normalize(raw));
    } catch {
      settings = openSecrets(normalize(null));
    }
  }
  setUsageEnabled(settings.usage.enabled !== false);
  return settings;
}

function maskSecret(value: string): string {
  const text = String(value || '');
  if (!text) return '';
  if (text.length <= 6) return '••••';
  return `••••${text.slice(-4)}`;
}

export function isMaskedSecret(value: string): boolean {
  return /^••••/.test(String(value || ''));
}

function maskSettings(settings: AppSettings): AppSettings {
  const clone: AppSettings = JSON.parse(JSON.stringify(settings));
  for (const platform of clone.ai.platforms) {
    platform.apiKey = maskSecret(platform.apiKey);
    platform.extraKeys = (platform.extraKeys || []).map((key) => maskSecret(key));
  }
  for (const platform of clone.asr.platforms) platform.apiKey = maskSecret(platform.apiKey);
  for (const platform of clone.search.platforms) platform.apiKey = maskSecret(platform.apiKey);
  clone.tts.openai.apiKey = maskSecret(clone.tts.openai.apiKey);
  clone.image.apiKey = maskSecret(clone.image.apiKey);
  return clone;
}

const CLEAR_SECRET = '__CLEAR__';

function resolveSecret(incoming: string, current: string): string {
  if (incoming === CLEAR_SECRET) return '';
  if (!incoming || isMaskedSecret(incoming)) return current || '';
  return incoming;
}

function resolveExtraKeys(incoming: string[], current: string[]): string[] {
  const used = new Set<number>();
  const result: string[] = [];
  incoming.forEach((key, index) => {
    const text = String(key || '');
    if (!text || text === CLEAR_SECRET) return;
    if (!isMaskedSecret(text)) {
      result.push(text);
      return;
    }
    // 遮罩值按后缀匹配原 Key：删除中间某个 Key 后不会串位。
    const suffix = text.replace(/^•+/, '');
    let matchIndex = suffix
      ? current.findIndex((candidate, candidateIndex) => {
          return !used.has(candidateIndex) && candidate.endsWith(suffix);
        })
      : -1;
    if (matchIndex < 0 && index < current.length && !used.has(index)) matchIndex = index;
    if (matchIndex >= 0 && current[matchIndex]) {
      used.add(matchIndex);
      result.push(current[matchIndex]);
    }
  });
  return result;
}

function mergeSecrets(next: AppSettings, current: AppSettings): AppSettings {
  const merged: AppSettings = JSON.parse(JSON.stringify(next));
  for (const platform of merged.ai.platforms) {
    platform.apiKey = resolveSecret(
      platform.apiKey,
      current.ai.platforms.find((item) => item.id === platform.id)?.apiKey || ''
    );
    const existing =
      current.ai.platforms.find((item) => item.id === platform.id)?.extraKeys || [];
    platform.extraKeys = resolveExtraKeys(platform.extraKeys || [], existing);
  }
  for (const platform of merged.asr.platforms) {
    platform.apiKey = resolveSecret(
      platform.apiKey,
      current.asr.platforms.find((item) => item.id === platform.id)?.apiKey || ''
    );
  }
  for (const platform of merged.search.platforms) {
    platform.apiKey = resolveSecret(
      platform.apiKey,
      current.search.platforms.find((item) => item.id === platform.id)?.apiKey || ''
    );
  }
  merged.tts.openai.apiKey = resolveSecret(
    merged.tts.openai.apiKey,
    current.tts.openai.apiKey || ''
  );
  merged.image.apiKey = resolveSecret(merged.image.apiKey, current.image.apiKey || '');
  return merged;
}

export function setSidebarWidth(width: number): AppSettings {
  return setSidebarLayout({ width });
}

/** 垂直标签栏的宽度/折叠状态：高频写入，不重启插件桥。 */
export function setTabsLayout(patch: { width?: number; collapsed?: boolean }): AppSettings {
  const settings = loadSettings();
  const width = Number(patch.width);
  if (Number.isFinite(width)) {
    settings.general.verticalTabsWidth = Math.min(320, Math.max(140, Math.round(width)));
  }
  if (typeof patch.collapsed === 'boolean') {
    settings.general.verticalTabsCollapsed = patch.collapsed;
  }
  return saveSettings(settings);
}

export function setSidebarLayout(patch: {
  width?: number;
  position?: 'left' | 'right';
  collapsed?: boolean;
}): AppSettings {
  const settings = loadSettings();
  if (Number.isFinite(Number(patch.width))) {
    settings.general.sidebarWidth = Math.min(900, Math.max(240, Math.round(Number(patch.width))));
  }
  if (patch.position === 'left' || patch.position === 'right') {
    settings.general.sidebarPosition = patch.position;
  }
  if (typeof patch.collapsed === 'boolean') {
    settings.general.sidebarCollapsed = patch.collapsed;
  }
  return saveSettings(settings);
}

export function saveSettings(next: AppSettings): AppSettings {
  const normalized = normalize(mergeSecrets(next, loadSettings()));
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  try {
    if (fs.existsSync(settingsFile())) {
      fs.copyFileSync(settingsFile(), `${settingsFile()}.bak`);
    }
  } catch {
    // 备份失败不阻塞保存
  }
  fs.writeFileSync(settingsFile(), JSON.stringify(sealSecrets(normalized), null, 2), 'utf8');
  setUsageEnabled(normalized.usage.enabled !== false);
  return normalized;
}

export function activePlatform(settings: AppSettings = loadSettings()): AiPlatform {
  return (
    settings.ai.platforms.find((platform) => platform.id === settings.ai.activeId) ||
    settings.ai.platforms[0]
  );
}

/**
 * 取任务使用的平台。
 *
 * 默认跟随「AI 与模型」当前选中的平台；对应功能的设置里单独指定了平台/模型时，
 * 只覆盖这一项任务，不影响其他任务。
 */
export function platformForTask(task: AiTask, settings: AppSettings = loadSettings()): AiPlatform {
  const base = activePlatform(settings);
  const override = settings.ai.taskModels?.[task];
  if (!override) return base;
  const platform = override.platformId
    ? settings.ai.platforms.find(
        (item) => item.id === override.platformId && item.enabled !== false
      )
    : undefined;
  const target = platform || base;
  const model = (override.model || '').trim() || (platform ? platform.model : base.model);
  return { ...target, model };
}

export function activePrompt(settings: AppSettings = loadSettings()): PromptTemplate {
  return (
    settings.prompt.templates.find((template) => template.id === settings.prompt.activeId) ||
    settings.prompt.templates[0] || { id: 'default', name: '默认', text: DEFAULT_PROMPT }
  );
}

export function settingsSnapshot(): SettingsSnapshot {
  return {
    settings: maskSettings(loadSettings()),
    dataDir: app.getPath('userData'),
    version: app.getVersion()
  };
}

export async function testPlatform(
  platform: AiPlatform
): Promise<{ latencyMs: number; message: string }> {
  return testAiConnection(platform);
}
