import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatHistoryPanel } from './ChatHistoryPanel';
import { ChatAuxPanels } from './ChatAuxPanels';
import { ChatToolbar } from './ChatToolbar';
import { ChatMessageList } from './ChatMessageList';
import { ChatComparePanel } from './ChatComparePanel';
import { ChatApprovals } from './ChatApprovals';
import { ChatComposerMenuGrid } from './ChatComposerMenuGrid';
import { SettingsDialog } from './SettingsDialog';
import { AssistantSection } from './settings/AssistantSection';
import { ChatPromptsSection } from './settings/ChatPromptsSection';
import { ChatComposerRight } from './ChatComposerRight';
import { ChatComposerChips } from './ChatComposerChips';
import { ChatModelPicker } from './ChatModelPicker';
import { ChatComposerQueue } from './ChatComposerQueue';
import { ChatComposerAttachments } from './ChatComposerAttachments';
import { ChatComposerTextarea } from './ChatComposerTextarea';
import { ChatMcpToolPanel } from './ChatMcpToolPanel';
import { EmptyState } from './ui/EmptyState';
import { AlertTriangle, Loader2, Plus, X } from 'lucide-react';
import {
  chatWebModeHint,
  nextChatWebMode,
  normalizeChatWebMode,
  type ChatWebMode
} from '../../../shared/chatModes';
import {
  capabilityKey,
  effectiveModelCapabilities
} from '../../../shared/modelCapabilities';
import { describeMcpParameters } from '../../../shared/mcpSchema';
import {
  contextMessages,
  formatConversationReference
} from '../../../shared/chatContext';
import { estimateMessagesTokens, estimateTextTokens } from '../../../shared/chatTokens';
import { invalidCitationNumbers } from '../../../shared/chatCitations';
import type {
  AiPlatform,
  AssistantProfile,
  ChatApprovalEvent,
  ChatAttachment,
  ChatCompareResult,
  ChatConversation,
  ChatMessage,
  ChatMessageSearchHit,
  FavoriteChatMessage,
  PromptTemplate,
  SearchPlatform,
  ChatToolEvent,
  ChatToolRecord,
  McpElicitationAction,
  McpElicitationRequest,
  McpPromptOption,
  McpResourceOption,
  McpToolOption,
  PageContextSummary,
  PageInfo,
  SkillItem,
  StoredChatMessage,
  SubtitleLine,
  TabInfo,
} from '../../../shared/types';
import { Markdown } from './Markdown';
import { pickTrack, isVideoKey, videoKeyOf } from '../lib/video';
import { getAsrResult } from '../lib/asrStore';
import { speakText } from '../lib/speech';

const SUGGESTIONS = [
  '帮我解释一个概念',
  '写一段处理 CSV 的 Python 脚本',
  '总结一下今天有哪些科技新闻',
  '把这句话翻译成英文'
];

function isConfiguredPlatform(platform: AiPlatform): boolean {
  if (platform.enabled === false) return false;
  if (platform.kind === 'ollama') return true;
  if (platform.apiKey?.trim()) return true;
  return /localhost|127\.0\.0\.1/.test(platform.baseUrl || '');
}

function chatStorageKey(videoKey: string): string {
  return videoKey ? `bsub-chat:${videoKey}` : '';
}

function loadChat(videoKey: string): ChatMessage[] {
  const key = chatStorageKey(videoKey);
  if (!key) return [];
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (item) =>
          item &&
          (item.role === 'user' || item.role === 'assistant') &&
          typeof item.content === 'string'
      )
      .slice(-60);
  } catch {
    return [];
  }
}

function newRequestId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `c_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }
}

function fromStoredMessage(row: StoredChatMessage): ChatMessage {
  return {
    role: row.role,
    content: row.content,
    ...(row.reasoning ? { reasoning: row.reasoning } : {}),
    ...(row.images.length ? { images: row.images } : {}),
    ...(row.sources.length ? { sources: row.sources } : {}),
    ...(row.webEngine ? { webEngine: row.webEngine } : {}),
    ...(row.webNotice ? { webNotice: row.webNotice } : {}),
    ...(row.tools.length ? { tools: row.tools } : {}),
    ...(row.attachments.length ? { attachments: row.attachments } : {}),
    ...(row.compare?.length ? { compare: row.compare } : {}),
    ...(row.usage ? { usage: row.usage } : {}),
    ...(row.model ? { model: row.model } : {}),
    id: row.id,
    ...(row.favorite ? { favorite: true } : {})
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取录音失败'));
    reader.readAsDataURL(blob);
  });
}

/** 聊天图片压到最长边 1568px 的 JPEG：既省 token，也避免 chat.db 被 base64 撑爆。 */
async function compressImage(file: File): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxSide = 1568;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas unavailable');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return blobToDataUrl(file).catch(() => '');
  }
}

export function ChatPanel({
  activeTab,
  onOpenSettings
}: {
  activeTab: TabInfo | null;
  onOpenSettings: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [detailsIndex, setDetailsIndex] = useState<number | null>(null);
  const requestStartedAtRef = useRef(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [chatBudgetTokens, setChatBudgetTokens] = useState(0);
  const lastRequestRef = useRef<{
    text: string;
    images: string[];
    attachments: ChatAttachment[];
    quote: ChatMessage | null;
    base: ChatMessage[];
    forcePage: boolean;
  } | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [quote, setQuote] = useState<ChatMessage | null>(null);
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [profiles, setProfiles] = useState<AssistantProfile[]>([]);
  const [profileId, setProfileId] = useState(() => {
    try {
      return localStorage.getItem('chat-profile') || '';
    } catch {
      return '';
    }
  });
  const [skillId, setSkillId] = useState('');
  const [sendOnEnter, setSendOnEnter] = useState(true);
  const [expandReasoning, setExpandReasoning] = useState(false);
  const [pageContext, setPageContext] = useState<PageContextSummary | null>(null);
  const [includePage, setIncludePage] = useState(false);
  const [includeTranscript, setIncludeTranscript] = useState(() => {
    try {
      return localStorage.getItem('chat-transcript') === '1';
    } catch {
      return false;
    }
  });
  const [webMode, setWebMode] = useState<ChatWebMode>(() => {
    try {
      const stored = localStorage.getItem('chat-web-mode');
      if (stored) return normalizeChatWebMode(stored);
      // 兼容旧版本：曾经打开过“强制联网”的用户保留强制，其余默认自动。
      return localStorage.getItem('chat-web') === '1' ? 'force' : 'auto';
    } catch {
      return 'auto';
    }
  });
  const [deepThink, setDeepThink] = useState(() => {
    try {
      return localStorage.getItem('chat-deep') === '1';
    } catch {
      return false;
    }
  });

  const updateWebMode = useCallback((next: ChatWebMode) => {
    setWebMode(next);
    try {
      localStorage.setItem('chat-web-mode', next);
      localStorage.setItem('chat-web', next === 'force' ? '1' : '0');
    } catch {
      // ignore
    }
  }, []);
  const [searchEnabled, setSearchEnabled] = useState(true);
  const [searchProviderName, setSearchProviderName] = useState('');
  const [searchPlatforms, setSearchPlatforms] = useState<SearchPlatform[]>([]);
  const [searchPlatformId, setSearchPlatformId] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [favorites, setFavorites] = useState<FavoriteChatMessage[]>([]);
  const [crossSearchOpen, setCrossSearchOpen] = useState(false);
  const [crossQuery, setCrossQuery] = useState('');
  const [crossHits, setCrossHits] = useState<ChatMessageSearchHit[]>([]);
  const [crossLoading, setCrossLoading] = useState(false);
  const [slashOpen, setSlashOpen] = useState(false);
  const [slashQuery, setSlashQuery] = useState('');
  const [chatPrompts, setChatPrompts] = useState<PromptTemplate[]>([]);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [compressionSummary, setCompressionSummary] = useState<{
    summary: string;
    covered: number;
  } | null>(null);
  const [editingConversationId, setEditingConversationId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [composerOpen, setComposerOpen] = useState(false);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [toolPanelOpen, setToolPanelOpen] = useState(false);
  const [toolOptions, setToolOptions] = useState<McpToolOption[]>([]);
  const [toolPanelMode, setToolPanelMode] = useState<'tools' | 'prompts' | 'resources'>(
    'tools'
  );
  const [promptOptions, setPromptOptions] = useState<McpPromptOption[]>([]);
  const [resourceOptions, setResourceOptions] = useState<McpResourceOption[]>([]);
  const [mcpPanelBusy, setMcpPanelBusy] = useState(false);
  const [mcpPanelNotice, setMcpPanelNotice] = useState('');
  const [promptForm, setPromptForm] = useState<{
    option: McpPromptOption;
    args: Record<string, string>;
  } | null>(null);
  const [toolSelection, setToolSelection] = useState<string[] | null>(() => {
    try {
      const raw = localStorage.getItem('chat-tools');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : null;
    } catch {
      return null;
    }
  });
  const [toolEvents, setToolEvents] = useState<ChatToolEvent[]>([]);
  const [approvals, setApprovals] = useState<ChatApprovalEvent[]>([]);
  const [contextStart, setContextStart] = useState<number | null>(null);
  const [queue, setQueue] = useState<
    Array<{
      text: string;
      images: string[];
      attachments: ChatAttachment[];
      quote: ChatMessage | null;
    }>
  >([]);
  const [queuePaused, setQueuePaused] = useState(false);
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [messageSearchQuery, setMessageSearchQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState<number | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [elicitations, setElicitations] = useState<McpElicitationRequest[]>([]);
  const [elicitValues, setElicitValues] = useState<
    Record<string, Record<string, string | boolean>>
  >({});
  const [platforms, setPlatforms] = useState<AiPlatform[]>([]);
  const [activeAiId, setActiveAiId] = useState('');
  const [defaultModel, setDefaultModelState] = useState<{
    platformId: string;
    model: string;
  } | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState('');
  const [modelOverride, setModelOverride] = useState<{
    platformId: string;
    model: string;
  } | null>(null);
  const [capabilityOverrides, setCapabilityOverrides] = useState<
    Record<string, { vision?: boolean; audio?: boolean; contextWindow?: number }>
  >({});
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareSelection, setCompareSelection] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('chat-compare') || '[]');
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  });
  const [comparing, setComparing] = useState(false);
  const [comparison, setComparison] = useState<{
    question: string;
    results: ChatCompareResult[];
  } | null>(null);
  const toolEventsRef = useRef<ChatToolEvent[]>([]);
  const autoReadChatRef = useRef(false);
  const conversationRef = useRef<number | null>(null);
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recorderChunks = useRef<Blob[]>([]);
  const autoSaveRef = useRef<{ title: string; url: string } | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef('');
  const contextRef = useRef<{ info: PageInfo; lines: SubtitleLine[] } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const videoKey = videoKeyOf(activeTab?.url);
  const isVideoPage = isVideoKey(videoKey) || activeTab?.hasVideo === true;
  const currentProfile = profiles.find((profile) => profile.id === profileId);
  const defaultPlatform = platforms.find(
    (platform) => platform.id === defaultModel?.platformId && platform.enabled !== false
  );
  const overridePlatform = platforms.find(
    (platform) => platform.id === modelOverride?.platformId && platform.enabled !== false
  );
  const currentPlatform =
    (currentProfile
      ? platforms.find((platform) => platform.id === currentProfile.platformId)
      : undefined) ||
    overridePlatform ||
    defaultPlatform ||
    platforms.find((platform) => platform.id === activeAiId);
  const currentModel =
    currentProfile?.model ||
    (overridePlatform ? modelOverride?.model || overridePlatform.model : '') ||
    (defaultPlatform ? defaultModel?.model || defaultPlatform.model : '') ||
    currentPlatform?.model ||
    '';
  const currentCapabilities = effectiveModelCapabilities(
    currentPlatform?.kind,
    currentModel,
    capabilityOverrides[capabilityKey(currentPlatform?.id || '', currentModel)]
  );
  const visionEnabled = currentCapabilities.vision;

  const refreshConversations = async (): Promise<void> => {
    const response = await window.bsub.chatHistoryList(60);
    if (response.ok) setConversations(response.data);
  };

  /** 第一条消息时创建会话；之后沿用同一个会话 id。 */
  const ensureConversation = async (title: string): Promise<number | null> => {
    if (conversationRef.current) return conversationRef.current;
    const created = await window.bsub.chatHistoryCreate({
      title: title.trim().slice(0, 40) || '新对话',
      videoKey,
      videoTitle: activeTab?.title || '',
      profileId: profileId || undefined,
      platformId: modelOverride?.platformId,
      model: modelOverride?.model
    });
    if (!created.ok) return null;
    conversationRef.current = created.data.id;
    setConversationId(created.data.id);
    if (searchPlatformId) {
      try {
        localStorage.setItem(`chat-search-${created.data.id}`, searchPlatformId);
      } catch {
        // ignore
      }
    }
    void refreshConversations();
    return created.data.id;
  };

  /** 恢复会话级本地状态：清除上下文的位置与草稿。 */
  const applyLocalConversationState = (id: number | null, count: number): void => {
    if (!id) {
      setContextStart(null);
      setInput('');
      return;
    }
    let start: number | null = null;
    try {
      const raw = Number(localStorage.getItem(`chat-context-${id}`));
      if (Number.isFinite(raw) && raw > 0 && raw <= count) start = raw;
    } catch {
      // ignore
    }
    setContextStart(start);
    try {
      setInput(localStorage.getItem(`chat-draft-${id}`) || '');
    } catch {
      setInput('');
    }
  };

  const loadSearchPlatformOverride = (id: number | null): void => {
    if (!id) {
      setSearchPlatformId('');
      return;
    }
    try {
      const saved = localStorage.getItem(`chat-search-${id}`) || '';
      setSearchPlatformId(
        searchPlatforms.some((platform) => platform.id === saved) ? saved : ''
      );
    } catch {
      setSearchPlatformId('');
    }
  };

  const openConversation = async (conversation: ChatConversation): Promise<void> => {
    if (streaming) return;
    const rows = await window.bsub.chatHistoryMessages(conversation.id);
    if (!rows.ok) return;
    conversationRef.current = conversation.id;
    setConversationId(conversation.id);
    setModelOverride(
      conversation.platformId && conversation.model
        ? { platformId: conversation.platformId, model: conversation.model }
        : null
    );
    const restored = rows.data.map(fromStoredMessage);
    setMessages(restored);
    applyLocalConversationState(conversation.id, restored.length);
    loadSearchPlatformOverride(conversation.id);
    if (conversation.profileId) {
      setProfileId(conversation.profileId);
      try {
        localStorage.setItem('chat-profile', conversation.profileId);
      } catch {
        // ignore
      }
    } else {
      setProfileId('');
      try {
        localStorage.setItem('chat-profile', '');
      } catch {
        // ignore
      }
    }
    setHistoryOpen(false);
  };

  const removeConversation = async (id: number): Promise<void> => {
    if (streaming) return;
    const response = await window.bsub.chatHistoryDelete(id);
    if (!response.ok) return;
    try {
      localStorage.removeItem(`chat-context-${id}`);
      localStorage.removeItem(`chat-draft-${id}`);
      localStorage.removeItem(`chat-search-${id}`);
    } catch {
      // ignore
    }
    if (conversationRef.current === id) {
      conversationRef.current = null;
      setConversationId(null);
      setMessages([]);
      setContextStart(null);
      setInput('');
    }
    void refreshConversations();
  };

  const saveConversationTitle = async (): Promise<void> => {
    if (editingConversationId == null) return;
    const title = editingTitle.trim();
    if (title) await window.bsub.chatHistoryRename(editingConversationId, title);
    setEditingConversationId(null);
    setEditingTitle('');
    void refreshConversations();
  };

  const exportConversation = async (id: number): Promise<void> => {
    const response = await window.bsub.chatHistoryExport(id);
    if (response.ok && !response.data.canceled) {
      setSavedNotice(`已导出：${response.data.path || ''}`);
    }
  };

  const appendComposer = (text: string): void => {
    const value = String(text || '').trim();
    if (!value) return;
    setInput((previous) => (previous.trim() ? `${previous.trim()}\n\n${value}` : value));
    setComposerOpen(false);
    setToolPanelOpen(false);
    setPromptForm(null);
  };

  const openToolPanel = async (
    mode: 'tools' | 'prompts' | 'resources' = 'tools'
  ): Promise<void> => {
    setComposerOpen(true);
    setToolPanelOpen(true);
    setToolPanelMode(mode);
    setPromptForm(null);
    setMcpPanelNotice('');
    setMcpPanelBusy(true);
    try {
      if (mode === 'tools') {
        const response = await window.bsub.mcpAllTools();
        if (response.ok) setToolOptions(response.data);
        else setMcpPanelNotice(response.error);
      } else if (mode === 'prompts') {
        const response = await window.bsub.mcpAllPrompts();
        if (response.ok) setPromptOptions(response.data);
        else setMcpPanelNotice(response.error);
      } else {
        const response = await window.bsub.mcpAllResources();
        if (response.ok) setResourceOptions(response.data);
        else setMcpPanelNotice(response.error);
      }
    } finally {
      setMcpPanelBusy(false);
    }
  };

  const runMcpPrompt = async (
    option: McpPromptOption,
    args: Record<string, string>
  ): Promise<void> => {
    setMcpPanelBusy(true);
    setMcpPanelNotice('');
    try {
      const response = await window.bsub.mcpRunPrompt(option.serverId, option.name, args);
      if (!response.ok) {
        setMcpPanelNotice(`提示词运行失败：${response.error}`);
        return;
      }
      appendComposer(response.data);
    } finally {
      setMcpPanelBusy(false);
    }
  };

  const pickMcpPrompt = (option: McpPromptOption): void => {
    if (option.arguments.length) {
      setPromptForm({ option, args: {} });
      return;
    }
    void runMcpPrompt(option, {});
  };

  const insertMcpResource = async (option: McpResourceOption): Promise<void> => {
    setMcpPanelBusy(true);
    setMcpPanelNotice('');
    try {
      const response = await window.bsub.mcpResourceText(option.serverId, option.uri);
      if (!response.ok) {
        setMcpPanelNotice(`读取资源失败：${response.error}`);
        return;
      }
      appendComposer(`【${option.serverName} · ${option.name}】\n${response.data}`);
    } finally {
      setMcpPanelBusy(false);
    }
  };

  const replyElicitation = async (
    request: McpElicitationRequest,
    action: McpElicitationAction
  ): Promise<void> => {
    const params = describeMcpParameters(request.requestedSchema);
    const values = elicitValues[request.requestId] || {};
    const content: Record<string, unknown> = {};
    for (const param of params) {
      const raw = values[param.name];
      if (raw === undefined || raw === '') continue;
      if (param.type.includes('number')) content[param.name] = Number(raw);
      else if (param.type === 'boolean') content[param.name] = Boolean(raw);
      else content[param.name] = raw;
    }
    await window.bsub.replyMcpElicitation?.(request.requestId, action, content);
    setElicitations((previous) =>
      previous.filter((item) => item.requestId !== request.requestId)
    );
    setElicitValues((previous) => {
      const next = { ...previous };
      delete next[request.requestId];
      return next;
    });
  };

  const toggleTool = (id: string): void => {
    const all = toolOptions.map((tool) => tool.id);
    const current = toolSelection === null ? all : toolSelection;
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    setToolSelection(next);
    try {
      localStorage.setItem('chat-tools', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const selectAllTools = (): void => {
    setToolSelection(null);
    try {
      localStorage.removeItem('chat-tools');
    } catch {
      // ignore
    }
  };

  const selectNoTools = (): void => {
    setToolSelection([]);
    try {
      localStorage.setItem('chat-tools', '[]');
    } catch {
      // ignore
    }
  };

  const respondApproval = async (
    approval: ChatApprovalEvent,
    allow: boolean
  ): Promise<void> => {
    setApprovals((previous) =>
      previous.filter((item) => item.approvalId !== approval.approvalId)
    );
    await window.bsub.chatApprove(approval.approvalId, allow);
  };

  const toggleCompareTarget = (key: string): void => {
    const next = compareSelection.includes(key)
      ? compareSelection.filter((item) => item !== key)
      : compareSelection.length >= 3
        ? compareSelection
        : [...compareSelection, key];
    setCompareSelection(next);
    try {
      localStorage.setItem('chat-compare', JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const compareTargets = compareSelection
    .map((key) => {
      const index = key.indexOf('::');
      if (index < 0) {
        const platform = platforms.find((item) => item.id === key);
        return platform ? { platformId: key, model: platform.model } : null;
      }
      return {
        platformId: key.slice(0, index),
        model: key.slice(index + 2)
      };
    })
    .filter((item): item is { platformId: string; model: string } => Boolean(item));

  const runCompare = async (): Promise<void> => {
    if (comparing) return;
    if (compareTargets.length < 2) {
      setError('至少选择 2 个模型做对比');
      return;
    }
    const typing = input.trim();
    const question =
      typing || [...messages].reverse().find((message) => message.role === 'user')?.content || '';
    if (!question) {
      setError('先输入问题，或先发一条消息再对比');
      return;
    }
    const outgoing = typing
      ? [...messages, { role: 'user' as const, content: question }]
      : messages;
    setComparing(true);
    setError(null);
    try {
      const context = await ensureContext();
      const response = await window.bsub.chatCompare({
        info: context.info,
        lines: context.lines,
        messages: outgoing.slice(-16).map((message) => ({
          role: message.role,
          content: message.content
        })),
        targets: compareTargets,
        includePage
      });
      if (!response.ok) throw new Error(response.error);
      setComparison({ question, results: response.data });
      setCompareOpen(false);
      if (typing) setInput('');
    } catch (error) {
      setError(`多模型对比失败：${(error as Error).message}`);
    } finally {
      setComparing(false);
    }
  };

  const saveComparisonAll = async (): Promise<void> => {
    const question = comparison?.question;
    const results = comparison?.results || [];
    if (!question || !results.length) return;
    const last = messages[messages.length - 1];
    const hasUser = last?.role === 'user' && last.content === question;
    const base = hasUser ? messages : [...messages, { role: 'user' as const, content: question }];
    setMessages([...base, { role: 'assistant', content: '', compare: results }]);
    const conversation = await ensureConversation(question);
    if (conversation) {
      if (!hasUser) {
        await window.bsub.chatHistoryAppend(conversation, { role: 'user', content: question });
      }
      await window.bsub.chatHistoryAppend(conversation, {
        role: 'assistant',
        content: '',
        compare: results
      });
      void refreshConversations();
    }
    setComparison(null);
  };

  const adoptComparison = async (result: ChatCompareResult): Promise<void> => {
    const question = comparison?.question;
    if (!question) return;
    const last = messages[messages.length - 1];
    const hasUser = last?.role === 'user' && last.content === question;
    const base = hasUser ? messages : [...messages, { role: 'user' as const, content: question }];
    setMessages([
      ...base,
      { role: 'assistant', content: result.text }
    ]);
    const conversation = await ensureConversation(question);
    if (conversation) {
      if (!hasUser) {
        await window.bsub.chatHistoryAppend(conversation, { role: 'user', content: question });
      }
      await window.bsub.chatHistoryAppend(conversation, {
        role: 'assistant',
        content: result.text,
        model: result.model
      });
      void refreshConversations();
    }
    setComparison(null);
  };

  useEffect(() => {
    void (async () => {
      const response = await window.bsub.getSettings();
      if (!response.ok) return;
      const items = response.data.settings.skills.items.filter(
        (item) => item.enabled && item.body.trim()
      );
      setSkills(items);
      setSkillId((current) => (items.some((item) => item.id === current) ? current : ''));
      setProfiles(response.data.settings.ai.profiles || []);
      setChatPrompts(response.data.settings.ai.chatPrompts || []);
      setPlatforms((response.data.settings.ai.platforms || []).filter(isConfiguredPlatform));
      setActiveAiId(response.data.settings.ai.activeId || '');
      setDefaultModelState(response.data.settings.ai.defaultModel || null);
      setCapabilityOverrides(response.data.settings.ai.capabilities || {});
      setProfileId((current) =>
        (response.data.settings.ai.profiles || []).some((profile) => profile.id === current)
          ? current
          : ''
      );
      setChatBudgetTokens(Number(response.data.settings.ai.chatBudgetTokens) || 0);
      setSendOnEnter(response.data.settings.ai.sendOnEnter !== false);
      setExpandReasoning(response.data.settings.ai.expandReasoning === true);
      autoReadChatRef.current = response.data.settings.tts?.autoRead?.chat === true;
      const searchOn = response.data.settings.search.enabled !== false;
      setSearchEnabled(searchOn);
      setSearchProviderName(
        response.data.settings.search.platforms.find(
          (platform) => platform.id === response.data.settings.search.activeId
        )?.name || ''
      );
      setSearchPlatforms(response.data.settings.search.platforms || []);
      setSearchPlatformId((current) =>
        (response.data.settings.search.platforms || []).some(
          (platform) => platform.id === current
        )
          ? current
          : ''
      );
      if (!searchOn) {
        updateWebMode('off');
      } else if (!localStorage.getItem('chat-web-mode')) {
        updateWebMode(
          response.data.settings.search.alwaysSearchOnChat
            ? 'force'
            : response.data.settings.search.autoSearchOnChat
              ? 'auto'
              : 'off'
        );
      }
    })();
    return window.bsub.onSettingsChanged((snapshot) => {
      const searchOn = snapshot.settings.search.enabled !== false;
      setSearchEnabled(searchOn);
      setSearchProviderName(
        snapshot.settings.search.platforms.find(
          (platform) => platform.id === snapshot.settings.search.activeId
        )?.name || ''
      );
      setSearchPlatforms(snapshot.settings.search.platforms || []);
      setSearchPlatformId((current) =>
        (snapshot.settings.search.platforms || []).some(
          (platform) => platform.id === current
        )
          ? current
          : ''
      );
      setProfiles(snapshot.settings.ai.profiles || []);
      setChatPrompts(snapshot.settings.ai.chatPrompts || []);
      setPlatforms((snapshot.settings.ai.platforms || []).filter(isConfiguredPlatform));
      setActiveAiId(snapshot.settings.ai.activeId || '');
      setDefaultModelState(snapshot.settings.ai.defaultModel || null);
      setCapabilityOverrides(snapshot.settings.ai.capabilities || {});
      setProfileId((current) =>
        (snapshot.settings.ai.profiles || []).some((profile) => profile.id === current)
          ? current
          : ''
      );
      setChatBudgetTokens(Number(snapshot.settings.ai.chatBudgetTokens) || 0);
      autoReadChatRef.current = snapshot.settings.tts?.autoRead?.chat === true;
      setSkillId((current) =>
        snapshot.settings.skills.items.some((item) => item.id === current) ? current : ''
      );
      if (!searchOn) updateWebMode('off');
    });
  }, []);

  useEffect(() => {
    if (requestRef.current) {
      void window.bsub.cancelChat(requestRef.current);
      requestRef.current = '';
    }
    contextRef.current = null;
    conversationRef.current = null;
    setConversationId(null);
    setModelOverride(null);
    setMessages([]);
    setInput('');
    setStreamText('');
    setStatus('');
    setError(null);
    setStreaming(false);
    setImages([]);
    setSavedNotice('');
    let alive = true;
    const load = async () => {
      const list = await window.bsub.chatHistoryList(60);
      if (alive && list.ok) setConversations(list.data);
      if (!videoKey) return;
      const latest = await window.bsub.chatHistoryLatest(videoKey);
      if (!alive) return;
      if (latest.ok && latest.data) {
        const rows = await window.bsub.chatHistoryMessages(latest.data.id);
        if (!alive) return;
        conversationRef.current = latest.data.id;
        setConversationId(latest.data.id);
        if (latest.data.profileId) {
          setProfileId(latest.data.profileId);
          try {
            localStorage.setItem('chat-profile', latest.data.profileId);
          } catch {
            // ignore
          }
        } else {
          setProfileId('');
          try {
            localStorage.setItem('chat-profile', '');
          } catch {
            // ignore
          }
        }
        if (rows.ok) {
          const restored = rows.data.map(fromStoredMessage);
          setMessages(restored);
          applyLocalConversationState(latest.data.id, restored.length);
          loadSearchPlatformOverride(latest.data.id);
        }
        const legacyKey = chatStorageKey(videoKey);
        if (legacyKey) {
          try {
            localStorage.removeItem(legacyKey);
          } catch {
            // ignore
          }
        }
        return;
      }
      // 旧版本只把对话存在 localStorage：首次进视频时迁移进数据库。
      const legacy = loadChat(videoKey);
      if (!legacy.length) return;
      const created = await window.bsub.chatHistoryCreate({
        title: legacy.find((message) => message.role === 'user')?.content.slice(0, 40) || '历史对话',
        videoKey,
        videoTitle: activeTab?.title || '',
        profileId: profileId || undefined
      });
      if (!alive || !created.ok) return;
      conversationRef.current = created.data.id;
      setConversationId(created.data.id);
      for (const message of legacy) {
        await window.bsub.chatHistoryAppend(created.data.id, {
          role: message.role,
          content: message.content,
          reasoning: message.reasoning,
          images: message.images,
          sources: message.sources,
          webEngine: message.webEngine,
          webNotice: message.webNotice
        });
      }
      setMessages(legacy);
      const legacyKey = chatStorageKey(videoKey);
      if (legacyKey) {
        try {
          localStorage.removeItem(legacyKey);
        } catch {
          // ignore
        }
      }
      const refreshed = await window.bsub.chatHistoryList(60);
      if (alive && refreshed.ok) setConversations(refreshed.data);
    };
    void load();
    return () => {
      alive = false;
    };
  }, [activeTab?.id, videoKey]);

  useEffect(() => {
    let alive = true;
    if (!activeTab || !/^https?:/i.test(activeTab.url)) {
      setPageContext(null);
      return;
    }
    void window.bsub.getPageContext().then((response) => {
      if (alive) setPageContext(response.ok ? response.data : null);
    });
    return () => {
      alive = false;
    };
  }, [activeTab?.id, activeTab?.url]);

  useEffect(() => {
    return window.bsub.onMcpElicitation?.((request) => {
      setElicitations((previous) => [
        ...previous.filter((item) => item.requestId !== request.requestId),
        request
      ]);
      setElicitValues((previous) => ({ ...previous, [request.requestId]: {} }));
    });
  }, []);

  useEffect(() => {
    return window.bsub.onMcpServerChanged?.(() => {
      if (!toolPanelOpen) return;
      void (async () => {
        if (toolPanelMode === 'prompts') {
          const response = await window.bsub.mcpAllPrompts();
          if (response.ok) setPromptOptions(response.data);
        } else if (toolPanelMode === 'resources') {
          const response = await window.bsub.mcpAllResources();
          if (response.ok) setResourceOptions(response.data);
        } else {
          const response = await window.bsub.mcpAllTools();
          if (response.ok) setToolOptions(response.data);
        }
      })();
    });
  }, [toolPanelOpen, toolPanelMode]);

  useEffect(() => {
    const offDelta = window.bsub.onChatDelta((event) => {
      if (event.requestId === requestRef.current) {
        if (event.delta) setStreamText((previous) => previous + event.delta);
      }
    });
    const offDone = window.bsub.onChatDone((event) => {
      if (event.requestId !== requestRef.current) return;
      // 来源只保留标题/链接/短摘要，避免 localStorage 被长正文撑爆。
      const sources = (event.references || []).map((reference) => ({
        ...reference,
        snippet: reference.snippet.slice(0, 240)
      }));
      const tools: ChatToolRecord[] = toolEventsRef.current
        .filter((tool) => tool.phase === 'done')
        .map((tool) => ({
          name: tool.name,
          ok: tool.ok !== false,
          detail: tool.detail || '',
          at: Date.now()
        }));
      lastRequestRef.current = null;
      setMessages((previous) => [
        ...previous,
        {
          role: 'assistant',
          content: event.text,
          reasoning: event.reasoning,
          ...(sources.length ? { sources } : {}),
          ...(event.webEngine ? { webEngine: event.webEngine } : {}),
          ...(event.webError ? { webNotice: event.webError } : {}),
          ...(tools.length ? { tools } : {}),
          ...(event.usage ? { usage: event.usage } : {}),
          ...(event.model ? { model: event.model } : {}),
          ...(requestStartedAtRef.current
            ? { elapsedMs: Date.now() - requestStartedAtRef.current }
            : {})
        }
      ]);
      setToolEvents([]);
      toolEventsRef.current = [];
      setApprovals([]);
      if (autoReadChatRef.current && event.text.trim()) {
        void speakText(event.text);
      }
      const conversation = conversationRef.current;
      if (conversation) {
        void (async () => {
          const appended = await window.bsub.chatHistoryAppend(conversation, {
            role: 'assistant',
            content: event.text,
            reasoning: event.reasoning,
            model: event.model,
            sources,
            webEngine: event.webEngine,
            webNotice: event.webError,
            tools,
            usage: event.usage
          });
          if (appended.ok) {
            setMessages((previous) =>
              previous.map((item, index) =>
                index === previous.length - 1 && item.role === 'assistant'
                  ? { ...item, id: appended.data.id, favorite: false }
                  : item
              )
            );
          }
        })();
        void refreshConversations();
      }
      setStreaming(false);
      setStreamText('');
      setStatus('');
      requestRef.current = '';
      const badCitations = invalidCitationNumbers(event.text, sources.length);
      if (badCitations.length) {
        setSavedNotice(
          `回答引用了不存在的参考编号：${badCitations.map((item) => `[${item}]`).join('、')}`
        );
      }

      const pending = autoSaveRef.current;
      autoSaveRef.current = null;
      if (pending && event.text.trim()) {
        void window.bsub
          .savePageSummary({
            title: pending.title,
            url: pending.url,
            content: event.text,
            model: event.model
          })
          .then((response) => {
            if (response.ok) {
              setSavedNotice(
                response.data.created
                  ? '已存入资料库，可在「库」里查看'
                  : '已更新资料库里的网页总结'
              );
            } else {
              setError(`存入资料库失败：${response.error}`);
            }
          });
      }
    });
    const offError = window.bsub.onChatError((event) => {
      if (event.requestId !== requestRef.current) return;
      // 用户主动点「停止」不是回答失败，不要弹红色错误卡片。
      if (event.error === '已取消') {
        setStreaming(false);
        setStreamText('');
        setStatus('');
        requestRef.current = '';
        return;
      }
      setError(event.error);
      setStreaming(false);
      setStreamText('');
      setStatus('');
      setApprovals([]);
      requestRef.current = '';
    });
    const offStatus = window.bsub.onChatStatus((event) => {
      if (event.requestId === requestRef.current) setStatus(event.status);
    });
    const offApproval = window.bsub.onChatApproval((event) => {
      if (event.requestId !== requestRef.current) return;
      setApprovals((previous) => [
        ...previous.filter((item) => item.approvalId !== event.approvalId),
        event
      ]);
    });
    const offTool = window.bsub.onChatTool((event) => {
      if (event.requestId !== requestRef.current) return;
      setToolEvents((previous) => {
        const next = [...previous];
        if (event.phase === 'start') {
          next.push(event);
        } else if (event.phase === 'progress') {
          for (let index = next.length - 1; index >= 0; index -= 1) {
            if (next[index].name === event.name && next[index].phase === 'start') {
              next[index] = { ...next[index], detail: event.detail };
              return next;
            }
          }
        } else {
          for (let index = next.length - 1; index >= 0; index -= 1) {
            if (next[index].name === event.name && next[index].phase === 'start') {
              next[index] = { ...next[index], ...event, phase: 'done' };
              toolEventsRef.current = next;
              return next;
            }
          }
          next.push(event);
        }
        const trimmed = next.slice(-8);
        toolEventsRef.current = trimmed;
        return trimmed;
      });
    });
    return () => {
      offDelta();
      offDone();
      offError();
      offStatus();
      offTool();
      offApproval();
    };
  }, []);

  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages, streamText, status]);

  const addImages = async (files: File[]) => {
    if (!visionEnabled) {
      setError('当前模型未开启图片能力：到「设置 → AI 与模型 → AI 平台 → 模型能力」勾选「图片」后再试。');
      return;
    }
    const selected = files.filter((file) => file.type.startsWith('image/'));
    if (!selected.length) return;
    let next = [...images];
    for (const file of selected) {
      if (next.length >= 2) {
        setError('最多附带 2 张图片');
        break;
      }
      if (file.size > 5 * 1024 * 1024) {
        setError('图片不能超过 5MB');
        continue;
      }
      const data = await compressImage(file);
      if (data) next = [...next, data];
    }
    setImages(next.slice(0, 2));
  };

  const addTextFiles = async (files: File[]) => {
    const allowed = /\.(txt|md|markdown|srt|vtt|json|csv|log|ya?ml|xml|html?)$/i;
    const selected = files.filter(
      (file) => file.type.startsWith('text/') || allowed.test(file.name)
    );
    if (!selected.length) {
      setError('只支持 txt / md / srt / vtt / json / csv / log 等文本文件');
      return;
    }
    let next = [...attachments];
    for (const file of selected) {
      if (next.length >= 3) {
        setError('最多附带 3 个文本附件');
        break;
      }
      if (file.size > 1024 * 1024) {
        setError('文本附件不能超过 1MB');
        continue;
      }
      const text = (await file.text()).slice(0, 30000);
      if (!text.trim()) continue;
      next = [
        ...next,
        { name: file.name.slice(0, 120), chars: text.length, text }
      ];
    }
    setAttachments(next.slice(0, 3));
  };

  const attachmentText = (items: ChatAttachment[] = []): string =>
    items
      .map((item) => `【附件：${item.name}】\n${item.text}`)
      .join('\n\n');

  /** 发给模型时把附件和引用展开进 content，界面上仍然用紧凑气泡。 */
  const expandForModel = (message: ChatMessage): ChatMessage => {
    const extra = [
      message.attachments?.length ? attachmentText(message.attachments) : '',
      message.content
    ]
      .filter(Boolean)
      .join('\n\n');
    return extra === message.content ? message : { ...message, content: extra };
  };
  useEffect(() => {
    contextRef.current = null;
  }, [activeTab?.id, activeTab?.url, pageContext?.url]);

  useEffect(() => {
    const apply = (payload: { question: string; answer: string } | null) => {
      if (!payload || (!payload.question && !payload.answer)) return;
      contextRef.current = null;
      setMessages([
        { role: 'user', content: payload.question },
        { role: 'assistant', content: payload.answer }
      ]);
      setStreamText('');
      setError(null);
      setStreaming(false);
    };
    try {
      const stored = localStorage.getItem('chat-handoff');
      if (stored) {
        apply(JSON.parse(stored));
        localStorage.removeItem('chat-handoff');
      }
    } catch {
      // ignore
    }
    return window.bsub.onChatHandoff?.((payload) => apply(payload));
  }, []);

  const ensureContext = async () => {
    if (contextRef.current) return contextRef.current;
    const infoResponse = await window.bsub.getPageInfo();
    const info: PageInfo = infoResponse.ok
      ? infoResponse.data
      : {
          kind: 'page',
          bvid: null,
          aid: null,
          cid: null,
          epId: null,
          seasonId: null,
          page: 1,
          partTitle: '',
          parts: [],
          title: activeTab?.title || pageContext?.title || '当前页面',
          owner: '',
          desc: '',
          duration: 0,
          url: activeTab?.url || '',
          signature: ''
        };

    const fallback = (lines: SubtitleLine[] = []) => {
      const cached = getAsrResult(videoKey);
      const context = cached ? { info: cached.info, lines: cached.lines } : { info, lines };
      contextRef.current = context;
      return context;
    };

    // 非视频页只带页面信息，正文由主进程在发送时读取。
    if (!info.bvid && !info.epId) return fallback([]);

    const subtitles = await window.bsub.getSubtitles().catch(() => null);
    if (!subtitles || !subtitles.ok) return fallback([]);
    const track = pickTrack(subtitles.data.tracks, info);

    if (!track) return fallback([]);

    const body = await window.bsub.getTrackBody(track.url);
    if (!body.ok) return fallback([]);
    const context = { info, lines: body.data.lines };
    contextRef.current = context;
    return context;
  };

  const send = async (
    preset?: string,
    forcePage = false,
    base?: ChatMessage[],
    override?: {
      text?: string;
      images?: string[];
      attachments?: ChatAttachment[];
      quote?: ChatMessage | null;
    }
  ) => {
    const text = String(override?.text ?? preset ?? input).trim();
    const sendingImages = override?.images ?? images;
    const sendingAttachments = override?.attachments ?? attachments;
    const sendingQuote = override ? override.quote ?? null : quote;
    if (!text && !sendingImages.length && !sendingAttachments.length) return;
    if (streaming) {
      setQueue((previous) => [
        ...previous,
        { text, images: sendingImages, attachments: sendingAttachments, quote: sendingQuote }
      ]);
      setInput('');
      setImages([]);
      setAttachments([]);
      setQuote(null);
      return;
    }
    if (sendingImages.length && !visionEnabled) {
      setError('当前模型未开启图片能力，请先在设置里勾选「图片」，或移除图片发送。');
      return;
    }
    const quoted = sendingQuote
      ? `> 引用：${sendingQuote.content.slice(0, 400).replace(/\n/g, '\n> ')}\n\n`
      : '';
    const content = `${quoted}${text || '请阅读并分析这个附件。'}`.trim();
    const outgoingAttachments = sendingAttachments;
    lastRequestRef.current = {
      text,
      images: sendingImages,
      attachments: sendingAttachments,
      quote: sendingQuote,
      base: base ?? messages,
      forcePage
    };

    setInput('');
    setError(null);
    setStreaming(true);
    setStreamText('');
    setToolEvents([]);
    toolEventsRef.current = [];
    setApprovals([]);
    setStatus(isVideoPage ? '读取字幕…' : '读取页面…');

    const nextMessages: ChatMessage[] = [
      ...(base ?? messages),
      {
        role: 'user',
        content,
        ...(sendingImages.length ? { images: sendingImages } : {}),
        ...(outgoingAttachments.length ? { attachments: outgoingAttachments } : {})
      }
    ];
    const attachedImages = sendingImages;
    setMessages(nextMessages);

    void (async () => {
      const conversation = await ensureConversation(text || '附件提问');
      if (!conversation) return;
      await window.bsub.chatHistoryAppend(conversation, {
        role: 'user',
        content,
        images: attachedImages,
        attachments: outgoingAttachments
      });
      void refreshConversations();
    })();

    try {
      const context = await ensureContext();
      setStatus('正在回答…');
      const requestId = newRequestId();
      requestRef.current = requestId;
      requestStartedAtRef.current = Date.now();
      const started = await window.bsub.chat({
        requestId,
        info: context.info,
        platformId: modelOverride?.platformId,
        model: modelOverride?.model,
        lines: context.lines,
        messages: (base ? nextMessages : contextMessages(nextMessages, contextStart)).map(
          expandForModel
        ),
        skillIds: skillId ? [skillId] : [],
        profileId: profileId || undefined,
        // 选了助手档案就由档案决定工具，避免手动勾选悄悄覆盖档案配置。
        mcpToolIds: profileId ? undefined : toolSelection ?? undefined,
        conversationId: conversationRef.current || undefined,
        searchPlatformId: searchPlatformId || undefined,
        includePage: forcePage ? true : includePage,
        includeTranscript,
        web: webMode === 'force',
        webMode,
        deepThink
      });
      if (!started.ok) throw new Error(started.error);
    } catch (caught) {
      setError((caught as Error).message);
      setStreaming(false);
      setStatus('');
      setStreamText('');
    }
  };

  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(() => {
    if (streaming || queuePaused || !queue.length) return;
    const next = queue[0];
    setQueue((previous) => previous.slice(1));
    void sendRef.current(undefined, false, undefined, next);
  }, [streaming, queue, queuePaused]);

  useEffect(() => {
    if (!conversationId) return;
    try {
      localStorage.setItem(`chat-draft-${conversationId}`, input);
    } catch {
      // ignore
    }
  }, [input, conversationId]);

  useEffect(() => {
    if (!conversationId) return;
    try {
      const saved = localStorage.getItem(`chat-search-${conversationId}`) || '';
      setSearchPlatformId(
        searchPlatforms.some((platform) => platform.id === saved) ? saved : ''
      );
    } catch {
      setSearchPlatformId('');
    }
  }, [conversationId, searchPlatforms]);

  const clearContext = (): void => {
    if (!messages.length) return;
    const next = messages.length;
    setContextStart(next);
    if (conversationId) {
      try {
        localStorage.setItem(`chat-context-${conversationId}`, String(next));
      } catch {
        // ignore
      }
    }
    setComposerOpen(false);
    setSavedNotice('已清除上下文：之前的消息保留，但不再发送给模型');
  };

  const restoreContext = (): void => {
    setContextStart(null);
    if (conversationId) {
      try {
        localStorage.removeItem(`chat-context-${conversationId}`);
      } catch {
        // ignore
      }
    }
    setSavedNotice('已恢复上下文');
  };

  const jumpToMessage = (index: number): void => {
    setHighlightIndex(index);
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-chat-index="${index}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    window.setTimeout(() => {
      setHighlightIndex((current) => (current === index ? null : current));
    }, 2200);
  };

  const toggleFavorite = async (index: number): Promise<void> => {
    const message = messages[index];
    if (!message?.id) return;
    const next = !message.favorite;
    const response = await window.bsub.chatMessageFavorite(message.id, next);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setMessages((previous) =>
      previous.map((item, itemIndex) =>
        itemIndex === index ? { ...item, favorite: next } : item
      )
    );
    setSavedNotice(next ? '已收藏这条消息' : '已取消收藏');
  };

  const openFavorites = async (): Promise<void> => {
    const response = await window.bsub.chatFavorites(100);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setFavorites(response.data);
    setFavoritesOpen(true);
    setHistoryOpen(false);
    setMessageSearchOpen(false);
    setOutlineOpen(false);
  };

  const openCompressionSummary = async (): Promise<void> => {
    if (!conversationRef.current) {
      setSavedNotice('当前还没有可压缩的对话');
      return;
    }
    const response = await window.bsub.chatCompressionSummary(conversationRef.current);
    if (response.ok) setCompressionSummary(response.data);
    else setError(response.error);
    setSummaryOpen(true);
    setComposerOpen(false);
    setCrossSearchOpen(false);
    setFavoritesOpen(false);
  };

  const searchAcrossConversations = async (): Promise<void> => {
    const query = crossQuery.trim();
    if (!query) return;
    setCrossLoading(true);
    try {
      const response = await window.bsub.chatMessageSearch(query, 50);
      if (response.ok) setCrossHits(response.data);
      else setError(response.error);
    } finally {
      setCrossLoading(false);
    }
  };

  const openConversationById = async (
    id: number,
    messageId?: number
  ): Promise<void> => {
    if (streaming) return;
    const list = await window.bsub.chatHistoryList(200);
    const found = list.ok ? list.data.find((item) => item.id === id) : undefined;
    const rows = await window.bsub.chatHistoryMessages(id);
    if (!rows.ok) return;
    conversationRef.current = id;
    setConversationId(id);
    setModelOverride(
      found?.platformId && found.model
        ? { platformId: found.platformId, model: found.model }
        : null
    );
    const restored = rows.data.map(fromStoredMessage);
    setMessages(restored);
    applyLocalConversationState(id, restored.length);
    loadSearchPlatformOverride(id);
    setHistoryOpen(false);
    setFavoritesOpen(false);
    setMessageSearchOpen(false);
    setOutlineOpen(false);
    if (messageId) {
      const index = rows.data.findIndex((row) => row.id === messageId);
      if (index >= 0) window.setTimeout(() => jumpToMessage(index), 150);
    }
  };

  const insertConversationReference = async (
    conversation: ChatConversation
  ): Promise<void> => {
    setMentionOpen(false);
    setMentionQuery('');
    const response = await window.bsub.chatHistoryMessages(conversation.id);
    const rows = response.ok ? response.data : [];
    const block = formatConversationReference(conversation.title, rows);
    setInput((previous) => (previous.trim() ? `${previous.trim()}\n\n${block}` : block));
    setComposerOpen(false);
  };

  const stop = () => {
    setApprovals([]);
    setQueuePaused(true);
    if (requestRef.current) void window.bsub.cancelChat(requestRef.current);
  };

  const useModel = (platformId: string, model: string) => {
    setModelOverride({ platformId, model });
    if (conversationRef.current) {
      void window.bsub.chatHistorySetModel?.(conversationRef.current, platformId, model);
    }
    setModelMenuOpen(false);
  };

  const clearModelOverride = () => {
    setModelOverride(null);
    if (conversationRef.current) {
      void window.bsub.chatHistorySetModel?.(conversationRef.current, '', '');
    }
  };

  const saveCurrentAsDefault = async () => {
    if (!overridePlatform || !modelOverride) return;
    const response = await window.bsub.setDefaultModel?.(
      modelOverride.platformId,
      modelOverride.model
    );
    if (!response?.ok) {
      setError(response?.error || '设为默认失败');
      return;
    }
    setDefaultModelState(response.data);
    setActiveAiId(response.data.platformId);
    setPlatforms((current) =>
      current.map((platform) =>
        platform.id === response.data.platformId
          ? { ...platform, model: response.data.model }
          : platform
      )
    );
    if (conversationRef.current) {
      void window.bsub.chatHistorySetModel?.(conversationRef.current, '', '');
    }
    setModelOverride(null);
    setModelMenuOpen(false);
  };

  // 网页右键/选中文字触发的操作：直接带入对话并生成。
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const prompt = (
        typeof detail === 'string' ? detail : String(detail?.prompt || '')
      ).trim();
      if (!prompt) return;
      const forcePage =
        typeof detail === 'object' && detail !== null && detail.forcePage === true;
      setComposerOpen(false);
      void send(prompt, forcePage);
    };
    window.addEventListener('bsub:chat-prefill', handler);
    return () => window.removeEventListener('bsub:chat-prefill', handler);
  }, [send]);

  /** 重新生成最后一条回答：截断数据库与界面，再把同一个问题发一次。 */
  const retryLast = () => {
    const request = lastRequestRef.current;
    if (!request || streaming) return;
    setError(null);
    void send(request.text, request.forcePage, request.base, {
      text: request.text,
      images: request.images,
      attachments: request.attachments,
      quote: request.quote
    });
  };

  const regenerate = async () => {
    if (streaming) return;
    let assistantIndex = -1;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === 'assistant') {
        assistantIndex = index;
        break;
      }
    }
    if (assistantIndex < 0) return;
    const base = messages.slice(0, assistantIndex);
    const lastUser = [...base].reverse().find((message) => message.role === 'user');
    if (!lastUser) return;
    const conversation = conversationRef.current;
    if (conversation) {
      await window.bsub.chatHistoryTruncate(conversation, base.length);
      try {
        localStorage.removeItem(`chat-context-${conversation}`);
      } catch {
        // ignore
      }
    }
    setContextStart(null);
    setMessages(base);
    await send(lastUser.content, false, base);
  };

  /** 从第 index 条消息处分叉：复制到新会话，原会话保留。 */
  const branchAt = async (index: number): Promise<void> => {
    if (streaming || !conversationRef.current) return;
    const response = await window.bsub.chatHistoryBranch(conversationRef.current, index + 1);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    if (!response.data) return;
    const created = response.data;
    conversationRef.current = created.id;
    setConversationId(created.id);
    setContextStart(null);
    setMessages((previous) => previous.slice(0, index + 1));
    if (created.profileId) {
      setProfileId(created.profileId);
      try {
        localStorage.setItem('chat-profile', created.profileId);
      } catch {
        // ignore
      }
    }
    setSavedNotice('已创建对话分支，可以继续追问');
    void refreshConversations();
  };

  /** 编辑某条用户消息：先把这条之后的内容从界面和数据库里删掉。 */
  const editMessage = async (index: number) => {
    if (streaming) return;
    const target = messages[index];
    if (!target || target.role !== 'user') return;
    const conversation = conversationRef.current;
    if (conversation) {
      await window.bsub.chatHistoryTruncate(conversation, index);
      try {
        localStorage.removeItem(`chat-context-${conversation}`);
      } catch {
        // ignore
      }
    }
    setContextStart(null);
    setMessages(messages.slice(0, index));
    setInput(target.content);
  };

  const summarizePage = () => {
    if (!activeTab || isVideoPage || streaming) return;
    autoSaveRef.current = { title: activeTab.title || pageContext?.title || activeTab.url, url: activeTab.url };
    setSavedNotice('');
    void send('用 5 条要点总结当前页面，先给结论，再列依据。', true);
  };

  const saveAnswer = async () => {
    if (!activeTab || isVideoPage) return;
    const last = [...messages].reverse().find((message) => message.role === 'assistant');
    if (!last?.content.trim()) return;
    const response = await window.bsub.savePageSummary({
      title: activeTab.title || pageContext?.title || activeTab.url,
      url: activeTab.url,
      content: last.content,
      model: 'AI'
    });
    if (response.ok) {
      setSavedNotice(response.data.created ? '已存入资料库，可在「库」里查看' : '已更新资料库里的网页总结');
    } else {
      setError(`存入资料库失败：${response.error}`);
    }
  };

  // Ctrl+Shift+S：把当前选中内容带进对话。
  useEffect(() => {
    const handler = () => {
      void send('解释我选中的这段内容');
    };
    window.addEventListener('bsub:ask-selection', handler);
    return () => window.removeEventListener('bsub:ask-selection', handler);
  }, [send]);

  // 网页里的划词工具条：解释 / 翻译 / 总结。
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ action?: string; text?: string }>).detail || {};
      const text = String(detail.text || '').trim();
      if (!text) return;
      const clipped = text.length > 1500 ? `${text.slice(0, 1500)}…` : text;
      const action = detail.action || 'explain';
      const label =
        action === 'translate'
          ? '翻译成中文（原文是中文就翻译成英文）'
          : action === 'summarize'
            ? '用要点总结'
            : action === 'ask'
              ? '解释并回答其中的问题'
              : '解释';
      void send(`请${label}下面这段选中的内容：\n"""\n${clipped}\n"""`, true);
    };
    window.addEventListener('bsub:selection-action', handler);
    return () => window.removeEventListener('bsub:selection-action', handler);
  }, [send]);

  // 阅读模式的「AI 总结」。
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail || {};
      void send(detail.text || '用 5 条要点总结这个页面，先给结论，再列依据。', true);
    };
    window.addEventListener('bsub:reader-summary', handler);
    return () => window.removeEventListener('bsub:reader-summary', handler);
  }, [send]);

  const clear = () => {
    if (requestRef.current) void window.bsub.cancelChat(requestRef.current);
    requestRef.current = '';
    const oldId = conversationRef.current;
    if (oldId) {
      try {
        localStorage.removeItem(`chat-context-${oldId}`);
        localStorage.removeItem(`chat-draft-${oldId}`);
        localStorage.removeItem(`chat-search-${oldId}`);
      } catch {
        // ignore
      }
    }
    const key = chatStorageKey(videoKey);
    if (key) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
    conversationRef.current = null;
    setConversationId(null);
    setModelOverride(null);
    setMessages([]);
    setImages([]);
    setContextStart(null);
    setQueue([]);
    setQueuePaused(false);
    setSearchPlatformId('');
    setInput('');
    setStreamText('');
    setStatus('');
    setError(null);
    setStreaming(false);
  };

  useEffect(() => {
    const handler = () => clear();
    window.addEventListener('bsub:chat-new', handler);
    return () => window.removeEventListener('bsub:chat-new', handler);
  }, [clear]);

  /** 麦克风输入：录一段音，交给主进程走现有 ASR，再填进输入框。 */
  const toggleVoice = async () => {
    if (voiceState === 'recording') {
      recorderRef.current?.stop();
      return;
    }
    if (voiceState !== 'idle') return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderChunks.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) recorderChunks.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setVoiceState('transcribing');
        try {
          const blob = new Blob(recorderChunks.current, {
            type: recorder.mimeType || 'audio/webm'
          });
          const dataUrl = await blobToDataUrl(blob);
          const response = await window.bsub.transcribeVoice(dataUrl);
          if (response.ok && response.data.text.trim()) {
            const text = response.data.text.trim();
            setInput((previous) => (previous.trim() ? `${previous.trim()} ${text}` : text));
          } else {
            setError(response.ok ? '没有识别到语音' : response.error);
          }
        } catch (voiceError) {
          setError(`语音识别失败：${(voiceError as Error).message}`);
        } finally {
          setVoiceState('idle');
        }
      };
      recorder.start();
      recorderRef.current = recorder;
      setVoiceState('recording');
      setError(null);
    } catch (voiceError) {
      setError(`无法使用麦克风：${(voiceError as Error).message}`);
    }
  };

  const slashQueryText = slashQuery.trim().toLowerCase();
  const slashResults = chatPrompts.filter(
    (prompt) =>
      !slashQueryText ||
      `${prompt.name} ${prompt.text}`.toLowerCase().includes(slashQueryText)
  );
  const mentionQueryText = mentionQuery.trim().toLowerCase();
  const mentionResults = conversations
    .filter((conversation) => conversation.id !== conversationRef.current)
    .filter(
      (conversation) =>
        !mentionQueryText ||
        `${conversation.title} ${conversation.videoTitle || ''}`
          .toLowerCase()
          .includes(mentionQueryText)
    )
    .slice(0, 20);

  const showSettingsHint = Boolean(error) && /Key|模型|平台|设置|401|403|404/.test(error || '');
  const usedBudgetTokens = messages.reduce(
    (sum, message) =>
      sum +
      (message.usage
        ? message.usage.inputTokens + message.usage.outputTokens
        : 0),
    0
  );
  const budgetExceeded =
    chatBudgetTokens > 0 && usedBudgetTokens > chatBudgetTokens;

  return (
    <div className="panel chat-panel">
      <ChatToolbar
        activeTab={Boolean(activeTab)}
        isVideoPage={Boolean(isVideoPage)}
        streaming={streaming}
        hasMessages={messages.length > 0}
        hasUserMessages={messages.some((message) => message.role === 'user')}
        onSummarize={summarizePage}
        onSaveAnswer={() => void saveAnswer()}
        onSearch={() => {
          setMessageSearchOpen((value) => !value);
          setMessageSearchQuery('');
          setHistoryOpen(false);
          setOutlineOpen(false);
        }}
        onOutline={() => {
          setOutlineOpen((value) => !value);
          setMessageSearchOpen(false);
          setHistoryOpen(false);
        }}
        onCrossSearch={() => {
          setCrossSearchOpen((value) => !value);
          setCrossHits([]);
          setMessageSearchOpen(false);
          setOutlineOpen(false);
          setHistoryOpen(false);
          setFavoritesOpen(false);
        }}
        onFavorites={() => void openFavorites()}
        onHistory={() => setHistoryOpen((value) => !value)}
        onCompanion={() => {
          const id = conversationRef.current ?? conversationId;
          if (id) void window.bsub.companionOpenConversation(id);
          else void window.bsub.companionOpen();
        }}
        onClear={clear}
        onStop={stop}
      />

      <ChatAuxPanels
        messages={messages}
        messageSearchOpen={messageSearchOpen}
        messageSearchQuery={messageSearchQuery}
        onMessageSearchQuery={setMessageSearchQuery}
        onCloseMessageSearch={() => {
          setMessageSearchOpen(false);
          setMessageSearchQuery('');
        }}
        outlineOpen={outlineOpen}
        onCloseOutline={() => setOutlineOpen(false)}
        crossSearchOpen={crossSearchOpen}
        crossQuery={crossQuery}
        crossLoading={crossLoading}
        crossHits={crossHits}
        onCrossQuery={setCrossQuery}
        onCrossSearch={() => void searchAcrossConversations()}
        onCloseCross={() => setCrossSearchOpen(false)}
        favoritesOpen={favoritesOpen}
        favorites={favorites}
        onRefreshFavorites={() => void openFavorites()}
        onCloseFavorites={() => setFavoritesOpen(false)}
        summaryOpen={summaryOpen}
        compressionSummary={compressionSummary}
        onRefreshSummary={() => void openCompressionSummary()}
        onCloseSummary={() => setSummaryOpen(false)}
        onClearSummary={() => {
          void (async () => {
            if (!conversationRef.current) return;
            await window.bsub.clearChatCompression(conversationRef.current);
            setCompressionSummary(null);
            setSavedNotice('已清除上下文摘要，下次超长时会重新压缩');
          })();
        }}
        onJump={jumpToMessage}
        onOpenConversation={(id, messageId) => void openConversationById(id, messageId)}
      />
      {historyOpen && (
        <ChatHistoryPanel
          conversations={conversations}
          conversationId={conversationId}
          historyQuery={historyQuery}
          editingConversationId={editingConversationId}
          editingTitle={editingTitle}
          profiles={profiles}
          platforms={platforms}
          onHistoryQuery={setHistoryQuery}
          onRefresh={() => void refreshConversations()}
          onOpen={(conversation) => void openConversation(conversation)}
          onStartRename={(conversation) => {
            setEditingConversationId(conversation.id);
            setEditingTitle(conversation.title);
          }}
          onEditingTitle={setEditingTitle}
          onSaveTitle={() => void saveConversationTitle()}
          onCancelRename={() => {
            setEditingConversationId(null);
            setEditingTitle('');
          }}
          onExport={(id) => void exportConversation(id)}
          onRemove={(id) => void removeConversation(id)}
        />
      )}

      {!activeTab && <div className="panel-empty">打开一个网页或视频后开始对话</div>}

      {activeTab && (
        <div className="chat-body" ref={scrollRef}>
          {!messages.length && !streaming && (
            <EmptyState
              plain
              title="有什么可以帮你？"
              desc="默认按通用助手回答；需要基于当前视频或页面时，打开输入框旁的「字幕」/「页面」开关。"
            >
              <div className="chat-suggestions">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    className="chat-suggestion"
                    onClick={() => void send(suggestion)}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </EmptyState>
          )}

          <ChatMessageList
            messages={messages}
            contextStart={contextStart}
            highlightIndex={highlightIndex}
            detailsIndex={detailsIndex}
            expandReasoning={expandReasoning}
            onDetails={(index) =>
              setDetailsIndex((current) => (current === index ? null : index))
            }
            onFavorite={(index) => void toggleFavorite(index)}
            onSpeak={(text) => void speakText(text)}
            onCopy={(text) => void window.bsub.writeClipboard(text)}
            onQuote={setQuote}
            onBranch={(index) => void branchAt(index)}
            onRegenerate={() => void regenerate()}
            onEdit={(index) => void editMessage(index)}
          />

          {contextStart !== null && contextStart >= messages.length && (
            <div className="chat-context-divider">
              上下文已清除，从下一条消息开始
            </div>
          )}

          {toolEvents.length > 0 && (
            <div className="chat-tool-cards">
              <div className="chat-tool-cards-title">本轮工具调用</div>
              {toolEvents.map((tool, toolIndex) => (
                <div
                  key={`${tool.name}-${toolIndex}-${tool.phase}`}
                  className={`chat-tool-card${tool.ok === false ? ' is-error' : ''}`}
                >
                  <div className="chat-tool-head">
                    <span className="chat-tool-name">{tool.name}</span>
                    <span className="chat-tool-state">
                      {tool.phase === 'start' ? '调用中…' : tool.ok === false ? '失败' : '完成'}
                    </span>
                  </div>
                  {tool.detail && <div className="chat-tool-detail">{tool.detail}</div>}
                  {tool.images?.length ? (
                    <div className="chat-tool-images">
                      {tool.images.map((src, imageIndex) => (
                        <img
                          key={imageIndex}
                          src={src}
                          alt="工具返回的图片"
                          loading="lazy"
                        />
                      ))}
                    </div>
                  ) : null}
                  {tool.structured !== undefined && (
                    <details className="chat-tool-schema">
                      <summary>结构化结果</summary>
                      <pre className="chat-tool-structured">
                        {JSON.stringify(tool.structured, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              ))}
            </div>
          )}

          {streaming && (
            <div className="chat-msg assistant">
              <div className="chat-avatar">AI</div>
              <div className="chat-bubble">
                {streamText ? (
                  <Markdown content={streamText} />
                ) : (
                  <span className="chat-thinking">
                    <Loader2 size={12} className="spin" /> {status || '正在思考…'}
                  </span>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="warn-card">
              <AlertTriangle size={15} />
              <div className="warn-body">
                <div className="warn-title">回答失败</div>
                <div className="warn-desc">{error}</div>
                <div className="warn-actions">
                  <button className="warn-btn" onClick={retryLast}>
                    重试
                  </button>
                  {showSettingsHint && (
                    <button className="warn-btn" onClick={onOpenSettings}>
                      去设置
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {images.length > 0 && (
        <div className="chat-image-preview">
          {images.map((src, index) => (
            <div key={`${index}-${src.slice(-12)}`} className="chat-thumb">
              <img src={src} alt="" />
              <button
                className="chat-thumb-remove"
                title="移除图片"
                onClick={() => setImages(images.filter((_, item) => item !== index))}
              >
                <X size={9} />
              </button>
            </div>
          ))}
        </div>
      )}

      {savedNotice && <div className="status-line chat-saved">{savedNotice}</div>}

      <ChatApprovals
        approvals={approvals}
        elicitations={elicitations}
        elicitValues={elicitValues}
        onApproval={(approval, allow) => void respondApproval(approval, allow)}
        onElicitValues={setElicitValues}
        onReply={(request, action) => void replyElicitation(request, action)}
      />
      {composerOpen && activeTab && (
        <div className="chat-menu">
          <div className="chat-menu-head">
            <div>
              <div className="chat-menu-title">更多工具</div>
              <div className="chat-menu-desc">按需打开；选项会自动记住</div>
            </div>
            <button
              className="icon-btn"
              title="收起"
              onClick={() => {
                setComposerOpen(false);
                setToolPanelOpen(false);
                setCompareOpen(false);
              }}
            >
              <X size={13} />
            </button>
          </div>
          {searchEnabled && searchPlatforms.length > 0 && (
            <div className="chat-menu-search">
              <span className="chat-menu-desc">本轮搜索服务</span>
              <select
                className="settings-input"
                value={searchPlatformId}
                onChange={(event) => {
                  const next = event.target.value;
                  setSearchPlatformId(next);
                  if (conversationRef.current) {
                    try {
                      if (next) {
                        localStorage.setItem(`chat-search-${conversationRef.current}`, next);
                      } else {
                        localStorage.removeItem(`chat-search-${conversationRef.current}`);
                      }
                    } catch {
                      // ignore
                    }
                  }
                }}
              >
                <option value="">跟随默认（{searchProviderName || '未选择'}）</option>
                {searchPlatforms.map((platform) => (
                  <option key={platform.id} value={platform.id}>
                    {platform.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <ChatComposerMenuGrid
            toolSelection={toolSelection}
            visionEnabled={visionEnabled}
            hasMessages={messages.length > 0}
            onToolPanel={(mode) => void openToolPanel(mode)}
            onMention={() => {
              setMentionOpen(true);
              setMentionQuery('');
              setComposerOpen(false);
            }}
            onSlash={() => {
              setSlashOpen(true);
              setSlashQuery('');
              setComposerOpen(false);
            }}
            onClearContext={clearContext}
            onSummary={() => void openCompressionSummary()}
            onCompare={() => {
              setCompareOpen(true);
              setToolPanelOpen(false);
            }}
            onImage={() => imageInputRef.current?.click()}
            onFile={() => fileInputRef.current?.click()}
            onClear={clear}
          />
          <button
            type="button"
            className="chat-menu-row"
            onClick={() => setAiSettingsOpen(true)}
          >
            <span className="chat-menu-row-label">助手与快捷指令设置…</span>
            <span className="chat-menu-row-desc">提示词、模型、技能、工具与 / 快捷指令</span>
          </button>
          <div className="chat-menu-row">
            <span className="chat-menu-row-label">助手档案</span>
            <select
              className="settings-input chat-profile-select"
              title="助手档案：提示词 / 模型 / 技能 / 工具 / 联网"
              value={profileId}
              onChange={(event) => {
                const next = event.target.value;
                setProfileId(next);
                try {
                  localStorage.setItem('chat-profile', next);
                } catch {
                  // ignore
                }
                const target = profiles.find((profile) => profile.id === next);
                if (target?.web) updateWebMode('force');
                if (conversationRef.current) {
                  void window.bsub.chatHistoryProfile(conversationRef.current, next);
                }
              }}
            >
              <option value="">无助手档案</option>
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.icon} {profile.name}
                </option>
              ))}
            </select>
          </div>
          <label className="chat-menu-row chat-menu-toggle">
            <span className="chat-menu-row-label">页面上下文</span>
            <span className="chat-menu-row-desc">
              {pageContext?.chars
                ? `约 ${pageContext.chars.toLocaleString('zh-CN')} 字`
                : '把当前网页正文一并带给 AI'}
            </span>
            <input
              type="checkbox"
              checked={includePage}
              onChange={(event) => setIncludePage(event.target.checked)}
            />
          </label>
          <label className="chat-menu-row">
            <span className="chat-menu-row-label">联网检索</span>
            <span className="chat-menu-row-desc">{chatWebModeHint(webMode)}</span>
            <select
              className="settings-input chat-profile-select"
              value={webMode}
              disabled={!searchEnabled}
              onChange={(event) => {
                const next = normalizeChatWebMode(event.target.value);
                setWebMode(next);
                try {
                  localStorage.setItem('chat-web-mode', next);
                  localStorage.setItem('chat-web', next === 'force' ? '1' : '0');
                } catch {
                  // ignore
                }
              }}
            >
              <option value="auto">自动</option>
              <option value="force">强制</option>
              <option value="off">关闭</option>
            </select>
          </label>
          <label className="chat-menu-row chat-menu-toggle">
            <span className="chat-menu-row-label">深度思考</span>
            <span className="chat-menu-row-desc">
              DeepSeek 平台切到推理模型，回答前先思考
            </span>
            <input
              type="checkbox"
              checked={deepThink}
              onChange={(event) => {
                const next = event.target.checked;
                setDeepThink(next);
                try {
                  localStorage.setItem('chat-deep', next ? '1' : '0');
                } catch {
                  // ignore
                }
              }}
            />
          </label>
          {skills.length > 0 && (
            <div className="chat-menu-row">
              <span className="chat-menu-row-label">技能</span>
              <select
                className="settings-input chat-profile-select"
                title="选择本轮使用的技能"
                value={skillId}
                disabled={streaming}
                onChange={(event) => setSkillId(event.target.value)}
              >
                <option value="">不使用技能</option>
                {skills.map((skill) => (
                  <option key={skill.id} value={skill.id}>
                    {skill.icon || '✨'} {skill.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="chat-menu-quick">
            <span className="chat-menu-row-label">快捷</span>
            {[
              { label: '总结', prompt: '请用要点总结当前视频/页面的核心内容，先给结论再展开。' },
              { label: '待办', prompt: '从当前内容里提取可执行的待办事项，用 Markdown 任务列表输出。' },
              { label: '时间线', prompt: '按时间顺序整理当前内容的关键节点，标注大致时间点。' },
              { label: '提问清单', prompt: '基于当前内容，列出 5 个值得继续追问的问题并说明为什么。' }
            ].map((item) => (
              <button
                key={item.label}
                className="chat-chip"
                onClick={() => {
                  setComposerOpen(false);
                  void send(item.prompt);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <ChatMcpToolPanel
            open={toolPanelOpen}
            mode={toolPanelMode}
            notice={mcpPanelNotice}
            busy={mcpPanelBusy}
            profileId={profileId}
            toolOptions={toolOptions}
            promptOptions={promptOptions}
            resourceOptions={resourceOptions}
            toolSelection={toolSelection}
            promptForm={promptForm}
            onOpenTools={() => void openToolPanel('tools')}
            onSelectAll={selectAllTools}
            onSelectNone={selectNoTools}
            onToggleTool={toggleTool}
            onPromptForm={setPromptForm}
            onPickPrompt={pickMcpPrompt}
            onRunPrompt={(option, args) => void runMcpPrompt(option, args)}
            onInsertResource={(option) => void insertMcpResource(option)}
          />
          {compareOpen && (
            <ChatComparePanel
              platforms={platforms}
              selection={compareSelection}
              targetCount={compareTargets.length}
              comparing={comparing}
              onToggle={toggleCompareTarget}
              onRun={() => void runCompare()}
            />
          )}
        </div>
      )}

      <div
        className="chat-composer"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void addImages(Array.from(event.dataTransfer.files));
        }}
      >
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(event) => {
            void addImages(Array.from(event.target.files || []));
            event.target.value = '';
          }}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.markdown,.srt,.vtt,.json,.csv,.log,.yaml,.yml,.xml,.html"
          multiple
          style={{ display: 'none' }}
          onChange={(event) => {
            void addTextFiles(Array.from(event.target.files || []));
            event.target.value = '';
          }}
        />
        <ChatComposerAttachments
          quote={quote}
          attachments={attachments}
          onClearQuote={() => setQuote(null)}
          onRemoveAttachment={(index) =>
            setAttachments((items) => items.filter((_, item) => item !== index))
          }
        />
        {slashOpen && (
          <div className="chat-history-panel chat-slash-panel">
            <div className="chat-history-head">
              <span>快捷指令</span>
              <button className="mini-btn" onClick={() => setSlashOpen(false)}>
                关闭
              </button>
            </div>
            <input
              autoFocus
              className="settings-input chat-history-search"
              placeholder="搜索指令…"
              value={slashQuery}
              spellCheck={false}
              onChange={(event) => setSlashQuery(event.target.value)}
            />
            {!slashResults.length && (
              <div className="settings-hint">
                没有匹配的指令，可在「设置 → 对话快捷指令」里新增。
              </div>
            )}
            {slashResults.map((prompt) => (
              <button
                key={prompt.id}
                className="chat-search-result"
                onClick={() => {
                  setInput(prompt.text);
                  setSlashOpen(false);
                  setSlashQuery('');
                }}
              >
                <span className="chat-search-role">/</span>
                <span className="chat-search-snippet">
                  {prompt.name} · {prompt.text.slice(0, 60)}
                </span>
              </button>
            ))}
          </div>
        )}

        {mentionOpen && (
          <div className="chat-history-panel chat-mention-panel">
            <div className="chat-history-head">
              <span>引用历史对话</span>
              <button className="mini-btn" onClick={() => setMentionOpen(false)}>
                关闭
              </button>
            </div>
            <input
              autoFocus
              className="settings-input chat-history-search"
              placeholder="搜索历史对话标题 / 视频…"
              value={mentionQuery}
              spellCheck={false}
              onChange={(event) => setMentionQuery(event.target.value)}
            />
            {!mentionResults.length && (
              <div className="settings-hint">没有匹配的对话</div>
            )}
            {mentionResults.map((conversation) => (
              <button
                key={conversation.id}
                className="chat-search-result"
                onClick={() => void insertConversationReference(conversation)}
              >
                <span className="chat-search-role">对话</span>
                <span className="chat-search-snippet">
                  {conversation.title}
                  {conversation.videoTitle ? ` · ${conversation.videoTitle}` : ''}
                </span>
              </button>
            ))}
          </div>
        )}
        {queue.length > 0 && (
          <ChatComposerQueue
            queue={queue}
            paused={queuePaused}
            onPaused={setQueuePaused}
            onEdit={(item) => {
              setInput(item.text);
              setQueue((previous) => previous.filter((entry) => entry !== item));
            }}
            onRemove={(index) => setQueue((previous) => previous.filter((_, i) => i !== index))}
            onClear={() => setQueue([])}
            onReorder={setQueue}
          />
        )}
        <ChatComposerTextarea
          value={input}
          activeTab={Boolean(activeTab)}
          sendOnEnter={sendOnEnter}
          onChange={setInput}
          onPasteImages={(files) => void addImages(files)}
          onMention={() => {
            setMentionOpen(true);
            setMentionQuery('');
            setComposerOpen(false);
          }}
          onSlash={() => {
            setSlashOpen(true);
            setSlashQuery('');
            setComposerOpen(false);
          }}
          onSend={() => void send()}
        />
        <div className="chat-composer-bar">
          <div className="chat-bar-left">
            <button
              className={`icon-btn${composerOpen ? ' is-active' : ''}`}
              title="更多工具（输入 / 也可打开）"
              onClick={() => setComposerOpen((value) => !value)}
            >
              <Plus size={14} />
            </button>
            <ChatModelPicker
              platforms={platforms}
              defaultModel={defaultModel}
              modelOverride={modelOverride}
              capabilityOverrides={capabilityOverrides}
              currentProfileName={currentProfile?.name}
              currentPlatformName={currentPlatform?.name}
              currentModel={currentModel}
              menuOpen={modelMenuOpen}
              query={modelQuery}
              overridePlatform={Boolean(overridePlatform)}
              onToggle={() => setModelMenuOpen((value) => !value)}
              onQuery={setModelQuery}
              onUseModel={useModel}
              onClearOverride={clearModelOverride}
              onSaveDefault={() => void saveCurrentAsDefault()}
            />
            <ChatComposerChips
              includePage={includePage}
              includeTranscript={includeTranscript}
              searchEnabled={searchEnabled}
              searchProviderName={searchProviderName}
              webMode={webMode}
              deepThink={deepThink}
              profileName={(() => {
                const profile = profiles.find((item) => item.id === profileId);
                return profile ? `${profile.icon} ${profile.name}` : '';
              })()}
              contextCleared={contextStart !== null}
              onIncludePage={setIncludePage}
              onIncludeTranscript={(next) => {
                setIncludeTranscript(next);
                try { localStorage.setItem('chat-transcript', next ? '1' : '0'); } catch {}
              }}
              onNextWebMode={() => {
                const next = nextChatWebMode(webMode);
                setWebMode(next);
                try {
                  localStorage.setItem('chat-web-mode', next);
                  localStorage.setItem('chat-web', next === 'force' ? '1' : '0');
                } catch {}
              }}
              onDeepThink={(next) => {
                setDeepThink(next);
                try { localStorage.setItem('chat-deep', next ? '1' : '0'); } catch {}
              }}
              onOpenProfile={() => setComposerOpen(true)}
              onRestoreContext={restoreContext}
            />
          </div>
          <ChatComposerRight
            budgetTokens={chatBudgetTokens}
            usedBudgetTokens={usedBudgetTokens}
            budgetExceeded={budgetExceeded}
            tokenEstimate={
              estimateMessagesTokens(messages) +
              estimateTextTokens(input) +
              (includePage ? Math.ceil((pageContext?.chars || 0) / 1.6) : 0)
            }
            voiceState={voiceState}
            activeTab={Boolean(activeTab)}
            streaming={streaming}
            canSend={Boolean(input.trim() || images.length || attachments.length)}
            onVoice={() => void toggleVoice()}
            onSend={() => void send()}
          />
        </div>
      </div>

      {comparison && (
        <div className="compare-overlay" onClick={() => setComparison(null)}>
          <div className="compare-modal" onClick={(event) => event.stopPropagation()}>
            <div className="compare-head">
              <span>多模型对比 · {comparison.question.slice(0, 50)}</span>
              <button className="icon-btn" onClick={() => setComparison(null)}>
                <X size={14} />
              </button>
            </div>
            <div className="compare-grid">
              {comparison.results.map((result) => (
                <div key={`${result.platformId}:${result.model}`} className="compare-col">
                  <div className="compare-title">
                    {result.platformName}
                    <span>{result.model}</span>
                  </div>
                  {result.error ? (
                    <div className="compare-error">{result.error}</div>
                  ) : (
                    <div className="compare-body">
                      <Markdown content={result.text} />
                    </div>
                  )}
                  <div className="compare-actions">
                    <button
                      className="mini-btn"
                      disabled={!result.text}
                      onClick={() => void window.bsub.writeClipboard(result.text)}
                    >
                      复制
                    </button>
                    <button
                      className="mini-btn primary"
                      disabled={!result.text}
                      onClick={() => void adoptComparison(result)}
                    >
                      采用
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="compare-footer">
              <button
                className="mini-btn primary"
                onClick={() => void saveComparisonAll()}
              >
                全部保存到对话
              </button>
            </div>
          </div>
        </div>
      )}

      {aiSettingsOpen && (
        <SettingsDialog
          title="AI 助手与快捷指令"
          description="助手档案打包提示词、模型、技能与工具；快捷指令是输入 / 时出现的常用提示。"
          onClose={() => setAiSettingsOpen(false)}
        >
          {(draft, patch) => (
            <>
              <AssistantSection
                value={draft.ai}
                platforms={draft.ai.platforms}
                skills={draft.skills.items}
                updateAi={(next) => patch((d) => ({ ...d, ai: { ...d.ai, ...next } }))}
              />
              <ChatPromptsSection
                value={draft.ai}
                onChange={(next) => patch((d) => ({ ...d, ai: { ...d.ai, ...next } }))}
              />
            </>
          )}
        </SettingsDialog>
      )}
    </div>
  );
}
