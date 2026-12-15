import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, CSSProperties, DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import katex from 'katex';
import {
  ArrowLeft, Bold, Check, ChevronRight, Code, Columns2, Copy, Download, GitBranch, Highlighter, ImagePlus, Italic,
  Link as LinkIcon, ListTree, NotebookPen, Paperclip, Pin, PinOff, Plus, Search, Sigma, Sparkles, Strikethrough,
  Table, Trash2, Upload, X
} from 'lucide-react';
import type { MemoColor, MemoItem, MemoPatch } from '../../../shared/types';
import { buildObjectLink } from '../../../shared/objectLinks';
import { ConfirmDialog } from './ConfirmDialog';
import { MemoAssistantPanel } from './MemoAssistantPanel';
import type { PanelTab } from './MemoAssistantPanel';
import { MemoWysiwygEditor } from './MemoWysiwygEditor';
import type { MemoWysiwygHandle } from './MemoWysiwygEditor';
import { MemoDiagramStudio } from './MemoDiagramStudio';
import type { MemoOutlineItem, MemoTextBlockType } from '../lib/memoBlocks';
import { memoCharCount, memoPreviewText } from '../lib/memoMarkdown';
import '../memo.css';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const SIDE_BREAKPOINT = 860;
const SIDE_MIN_WIDTH = 170;
const SIDE_MAX_WIDTH = 760;
const SIDE_DEFAULT_WIDTH = 360;
const SIDE_MIN_EDITOR_WIDTH = 240;

/**
 * 侧栏宽度约束：任何窗口宽度下都保留正文与侧栏并排。
 * 窄窗口下按比例收紧两侧最小宽度（例如 320px 时侧栏最多约 200px、正文至少约 120px），
 * 不再把正文整页替换掉。
 */
function clampSideWidth(value: number, workbenchWidth = 1200): number {
  const width = Math.max(240, workbenchWidth);
  const compact = width < 560;
  const minSide = compact ? 150 : Math.min(SIDE_MIN_WIDTH, Math.round(width * 0.38));
  const minEditor = compact
    ? Math.max(120, Math.round(width * 0.32))
    : Math.min(SIDE_MIN_EDITOR_WIDTH, Math.round(width * 0.45));
  const max = Math.max(minSide, Math.min(SIDE_MAX_WIDTH, width - minEditor));
  return Math.round(Math.min(max, Math.max(minSide, value)));
}

const BLOCK_OPTIONS: Array<{ value: MemoTextBlockType; label: string }> = [
  { value: 'paragraph', label: '正文' },
  { value: 'h1', label: '标题 1' },
  { value: 'h2', label: '标题 2' },
  { value: 'h3', label: '标题 3' },
  { value: 'bullet', label: '无序列表' },
  { value: 'ordered', label: '有序列表' },
  { value: 'task', label: '待办事项' },
  { value: 'quote', label: '引用' },
  { value: 'code', label: '代码块' }
];

interface Draft {
  title: string;
  content: string;
  color: MemoColor;
  pinned: boolean;
}

interface DiagramStudioState {
  blockId?: string;
  source: string;
  isNew: boolean;
}

function draftOf(memo: MemoItem): Draft {
  return { title: memo.title, content: memo.content, color: memo.color, pinned: memo.pinned };
}

function formatWhen(ms: number): string {
  if (!ms) return '';
  const date = new Date(ms);
  const now = new Date();
  const time = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  const startOfDay = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(date) - startOfDay(now)) / 86_400_000);
  if (dayDiff === 0) return '今天 ' + time;
  if (dayDiff === -1) return '昨天 ' + time;
  if (date.getFullYear() === now.getFullYear()) return date.getMonth() + 1 + '月' + date.getDate() + '日';
  return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日';
}

function sortMemos(list: MemoItem[]): MemoItem[] {
  return [...list].sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    return right.updatedAt - left.updatedAt || right.id - left.id;
  });
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

function imageAltOf(file: File): string {
  const name = (file.name || '').replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '').trim();
  return name.slice(0, 40) || '图片';
}

function normalizeLinkUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return 'https://';
  if (/^(?:https?:\/\/|mailto:|shizi-memo:\/\/)/i.test(value)) return value;
  return 'https://' + value;
}

export function CompanionMemos({ request }: { request?: { at: number; create?: boolean; id?: number } } = {}) {
  const [memos, setMemos] = useState<MemoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'updated' | 'created' | 'title' | 'length'>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('memo-sort') : '';
    return saved === 'created' || saved === 'title' || saved === 'length' ? saved : 'updated';
  });
  const [activeId, setActiveId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: '', content: '', color: 'yellow', pinned: false });
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<MemoItem | null>(null);
  const [sideOpen, setSideOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= SIDE_BREAKPOINT);
  const [sideTab, setSideTab] = useState<PanelTab>('ai');
  const [sideWidth, setSideWidth] = useState(() => {
    const saved = typeof window !== 'undefined' ? Number(localStorage.getItem('memo-side-width')) : NaN;
    return Number.isFinite(saved) && saved > 0 ? clampSideWidth(saved) : SIDE_DEFAULT_WIDTH;
  });
  const [workbenchWidth, setWorkbenchWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1200));
  const [selectedText, setSelectedText] = useState('');
  const [activeKind, setActiveKind] = useState<MemoTextBlockType | ''>('paragraph');
  const [outline, setOutline] = useState<MemoOutlineItem[]>([]);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [formulaText, setFormulaText] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState('');
  const [diagramStudio, setDiagramStudio] = useState<DiagramStudioState | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const activeIdRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  const skipSave = useRef(true);
  const saveTimer = useRef<number | null>(null);
  const editorRef = useRef<MemoWysiwygHandle | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const workbenchRef = useRef<HTMLDivElement | null>(null);
  const lastAssistTabRef = useRef<'ai' | 'research'>('ai');
  const handledMemoRequestRef = useRef(0);
  const sideDragRef = useRef<{ startX: number; startWidth: number; workbenchWidth: number } | null>(null);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    const saved = clampSideWidth(sideWidth, workbenchRef.current?.getBoundingClientRect().width || 1200);
    try {
      localStorage.setItem('memo-side-width', String(saved));
    } catch {
      // 忽略本地存储限制
    }
  }, [sideWidth]);

  useEffect(() => () => document.body.classList.remove('is-resizing-memo-side'), []);

  useEffect(() => {
    try {
      localStorage.setItem('memo-sort', sortBy);
    } catch {
      // 忽略本地存储限制
    }
  }, [sortBy]);

  // 工作区宽度变化时重新约束侧栏宽度，避免窄窗口下正文被挤没。
  useEffect(() => {
    const el = workbenchRef.current;
    if (!el) return;
    const update = () => setWorkbenchWidth(el.getBoundingClientRect().width);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeId]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await window.bsub.memoList?.();
    setLoading(false);
    if (res?.ok) {
      setMemos(sortMemos(res.data));
      setError('');
    } else if (res && !res.ok) {
      setError(res.error);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = useMemo(
    () => memos.find((memo) => memo.id === activeId) || null,
    [activeId, memos]
  );

  const save = useCallback(async () => {
    const id = activeIdRef.current;
    if (!id) return;
    const patch: MemoPatch = {
      title: draftRef.current.title,
      content: draftRef.current.content,
      color: draftRef.current.color,
      pinned: draftRef.current.pinned
    };
    setSaveState('saving');
    const res = await window.bsub.memoUpdate?.(id, patch);
    if (res?.ok) {
      setSaveState('saved');
      setMemos((current) => sortMemos(current.map((memo) => (memo.id === id ? res.data : memo))));
      window.setTimeout(() => setSaveState((state) => (state === 'saved' ? 'idle' : state)), 1600);
    } else {
      setSaveState('idle');
      if (res && !res.ok) setError(res.error);
    }
  }, []);

  // 输入 700ms 后自动保存；切换笔记/离开编辑页时立即落盘。
  useEffect(() => {
    if (!activeId) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => void save(), 700);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [activeId, draft, save]);

  // 切换到别的随身视图时组件会卸载：把还没到 700ms 的最后一次输入直接落盘。
  useEffect(
    () => () => {
      const id = activeIdRef.current;
      if (!id) return;
      const current = draftRef.current;
      void window.bsub.memoUpdate?.(id, {
        title: current.title,
        content: current.content,
        color: current.color,
        pinned: current.pinned
      });
    },
    []
  );

  const resetTransient = () => {
    setSaveState('idle');
    setError('');
    setFormulaOpen(false);
    setLinkOpen(false);
    setDragging(false);
    setUploading('');
    setSelectedText('');
    setActiveKind('paragraph');
    setOutline([]);
    setDiagramStudio(null);
    setExportOpen(false);
    setSideTab('ai');
  };

  const openMemo = useCallback(
    async (id: number) => {
      if (activeIdRef.current && activeIdRef.current !== id) await save();
      const target = memos.find((memo) => memo.id === id);
      if (!target) return;
      skipSave.current = true;
      activeIdRef.current = id;
      setActiveId(id);
      setDraft(draftOf(target));
      resetTransient();
    },
    [memos, save]
  );

  const closeEditor = useCallback(async () => {
    await save();
    activeIdRef.current = null;
    setActiveId(null);
  }, [save]);

  const create = useCallback(async () => {
    if (activeIdRef.current) await save();
    const res = await window.bsub.memoCreate?.({ title: '', content: '', color: 'yellow' });
    if (!res?.ok) {
      if (res && !res.ok) setError(res.error);
      return;
    }
    setMemos((current) => sortMemos([res.data, ...current]));
    skipSave.current = true;
    activeIdRef.current = res.data.id;
    setActiveId(res.data.id);
    setDraft(draftOf(res.data));
    resetTransient();
  }, [save]);

  // 来自快捷命令面板的「新建笔记 / 打开笔记」请求。
  useEffect(() => {
    if (!request || handledMemoRequestRef.current === request.at || loading) return;
    if (request.create) {
      handledMemoRequestRef.current = request.at;
      void create();
      return;
    }
    if (typeof request.id === 'number') {
      handledMemoRequestRef.current = request.at;
      void openMemo(request.id);
    }
  }, [loading, request, create, openMemo]);

  const patch = useCallback((next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  }, []);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice((current) => (current === message ? '' : current)), 1800);
  }, []);

  const duplicateNote = useCallback(async () => {
    await save();
    const current = draftRef.current;
    const res = await window.bsub.memoCreate?.({
      title: (current.title.trim() || '未命名笔记') + ' 副本',
      content: current.content,
      color: current.color
    });
    if (!res?.ok) {
      if (res && !res.ok) setError(res.error);
      return;
    }
    setMemos((list) => sortMemos([res.data, ...list]));
    skipSave.current = true;
    activeIdRef.current = res.data.id;
    setActiveId(res.data.id);
    setDraft(draftOf(res.data));
    resetTransient();
    showNotice('已创建副本');
  }, [save, showNotice]);

  const exportNote = useCallback(async (format: 'md' | 'txt') => {
    await save();
    const current = draftRef.current;
    const title = (current.title.trim() || '未命名笔记').replace(/[\\/:*?"<>|]/g, '_');
    const content = format === 'md'
      ? '# ' + (current.title.trim() || '未命名笔记') + '\n\n' + current.content
      : current.content;
    setExportOpen(false);
    const res = await window.bsub.saveTextFile?.({
      content,
      filename: title + '.' + format,
      filters: format === 'md'
        ? [{ name: 'Markdown', extensions: ['md'] }, { name: '所有文件', extensions: ['*'] }]
        : [{ name: '文本', extensions: ['txt'] }, { name: '所有文件', extensions: ['*'] }]
    });
    if (res?.ok && !('canceled' in res.data)) showNotice('已导出');
    else if (res && !res.ok) setError(res.error);
  }, [save, showNotice]);

  const importNotes = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    let failed = '';
    let last: MemoItem | null = null;
    for (const file of files) {
      try {
        const text = await file.text();
        const title = (file.name || '导入的笔记').replace(/\.[^.]+$/, '').trim() || '导入的笔记';
        const res = await window.bsub.memoCreate?.({ title, content: text, color: 'yellow' });
        if (res?.ok) last = res.data;
        else failed = res && !res.ok ? res.error : '导入失败';
      } catch (err) {
        failed = (err as Error)?.message || '导入失败';
      }
    }
    if (last) {
      const imported = last;
      setMemos((list) => sortMemos([imported, ...list]));
      skipSave.current = true;
      activeIdRef.current = imported.id;
      setActiveId(imported.id);
      setDraft(draftOf(imported));
      resetTransient();
      showNotice('已导入笔记');
    }
    if (failed) setError(failed);
  }, [showNotice]);

  const insertFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const total = files.length;
    let failure = '';
    for (let index = 0; index < total; index += 1) {
      const file = files[index];
      setUploading(`正在插入 ${index + 1}/${total} 个文件…`);
      try {
        const asImage = Boolean(file.type && file.type.startsWith('image/')) && file.size <= MAX_IMAGE_BYTES;
        // 桌面端优先走文件路径直存，避免大图片/附件在 renderer 里转 base64；剪贴板等无路径文件回退 base64。
        if (asImage && window.bsub.memoAddImageFile) {
          const res = await window.bsub.memoAddImageFile(file);
          if (!res?.ok) { failure = res && !res.ok ? res.error : '图片保存失败'; continue; }
          editorRef.current?.insertImage(res.data.url, imageAltOf(file));
          continue;
        }
        if (!asImage && window.bsub.memoAddFileFile) {
          const res = await window.bsub.memoAddFileFile(file, file.name || '附件');
          if (!res?.ok) { failure = res && !res.ok ? res.error : '附件保存失败'; continue; }
          editorRef.current?.insertFile(res.data.url, res.data.name);
          continue;
        }
        const base64 = await fileToBase64(file);
        if (asImage) {
          const res = await window.bsub.memoAddImage?.(base64);
          if (!res || !res.ok) { failure = res && !res.ok ? res.error : '图片保存失败'; continue; }
          editorRef.current?.insertImage(res.data.url, imageAltOf(file));
        } else {
          const res = await window.bsub.memoAddFile?.(base64, file.name || '附件');
          if (!res || !res.ok) { failure = res && !res.ok ? res.error : '附件保存失败'; continue; }
          editorRef.current?.insertFile(res.data.url, res.data.name);
        }
      } catch (err) {
        failure = (err as Error)?.message || '文件保存失败';
      }
    }
    setUploading('');
    if (failure) setError(failure);
  }, []);

  const pickImage = useCallback(() => imageInputRef.current?.click(), []);
  const pickFile = useCallback(() => fileInputRef.current?.click(), []);

  const onFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) void insertFiles(files);
    },
    [insertFiles]
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      const files = Array.from(event.clipboardData?.items || [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (!files.length) return;
      event.preventDefault();
      void insertFiles(files);
    },
    [insertFiles]
  );

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      setDragging(false);
      const files = Array.from(event.dataTransfer?.files || []);
      if (!files.length) return;
      event.preventDefault();
      void insertFiles(files);
    },
    [insertFiles]
  );

  const openFormula = useCallback(() => {
    editorRef.current?.saveSelection();
    setLinkOpen(false);
    setFormulaText('');
    setFormulaOpen(true);
  }, []);

  const applyFormula = useCallback(
    (display: boolean) => {
      if (!formulaText.trim()) return;
      editorRef.current?.insertFormula(formulaText, display);
      setFormulaOpen(false);
      setFormulaText('');
    },
    [formulaText]
  );

  const openLink = useCallback(() => {
    editorRef.current?.saveSelection();
    setFormulaOpen(false);
    setLinkText(editorRef.current?.getSelectedText() || '');
    setLinkUrl('https://');
    setLinkOpen(true);
  }, []);

  const applyLink = useCallback(() => {
    editorRef.current?.insertLink(linkText, normalizeLinkUrl(linkUrl));
    setLinkOpen(false);
  }, [linkText, linkUrl]);

  const insertAiText = useCallback((text: string) => {
    editorRef.current?.insertMarkdown(text);
  }, []);

  const replaceAiSelection = useCallback((text: string) => {
    editorRef.current?.replaceSelection(text);
  }, []);

  const jumpToHeading = useCallback((id: string) => {
    editorRef.current?.focusBlock(id);
  }, []);

  const openDiagramStudio = useCallback(() => {
    const current = editorRef.current?.getActiveDiagram();
    setDiagramStudio({ blockId: current?.id, source: current?.source || '', isNew: !current });
  }, []);

  const openDiagramBlock = useCallback((blockId: string, source: string) => {
    setDiagramStudio({ blockId, source, isNew: false });
  }, []);

  const saveDiagramStudio = useCallback((source: string) => {
    const target = diagramStudio;
    setDiagramStudio(null);
    if (!target) return;
    if (target.blockId) editorRef.current?.updateDiagram(target.blockId, source);
    else editorRef.current?.insertDiagram(source);
  }, [diagramStudio]);

  const openNoteByTitle = useCallback(
    async (title: string) => {
      const needle = title.trim().toLowerCase();
      const target = memos.find((memo) => memo.title.trim().toLowerCase() === needle);
      if (!target) {
        setError(`没有找到标题为「${title}」的笔记`);
        return;
      }
      await openMemo(target.id);
    },
    [memos, openMemo]
  );

  const togglePin = useCallback(async () => {
    const next = !draftRef.current.pinned;
    patch({ pinned: next });
    if (activeIdRef.current) {
      const res = await window.bsub.memoUpdate?.(activeIdRef.current, { pinned: next });
      if (res?.ok) setMemos((current) => sortMemos(current.map((memo) => (memo.id === res.data.id ? res.data : memo))));
    }
  }, [patch]);

  const remove = useCallback(async () => {
    const target = removing;
    setRemoving(null);
    if (!target) return;
    const res = await window.bsub.memoRemove?.(target.id);
    if (!res?.ok) {
      if (res && !res.ok) setError(res.error);
      return;
    }
    setMemos((current) => current.filter((memo) => memo.id !== target.id));
    if (activeIdRef.current === target.id) {
      activeIdRef.current = null;
      setActiveId(null);
    }
  }, [removing]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void save();
      }
      if (diagramStudio) return;
      if (event.key === 'Escape' && activeIdRef.current && !(event.target as HTMLElement)?.matches?.('input, textarea')) {
        if (formulaOpen) { setFormulaOpen(false); return; }
        if (linkOpen) { setLinkOpen(false); return; }
        void closeEditor();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeEditor, diagramStudio, formulaOpen, linkOpen, save]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return memos.filter((memo) => {
      if (pinnedOnly && !memo.pinned) return false;
      if (!needle) return true;
      return [memo.title, memo.content].join(' ').toLowerCase().includes(needle);
    });
  }, [memos, pinnedOnly, query]);

  const sortedFiltered = useMemo(() => {
    const list = [...filtered];
    if (sortBy === 'title') {
      list.sort((left, right) => (left.title.trim() || '未命名笔记').localeCompare(right.title.trim() || '未命名笔记', 'zh-CN'));
    } else if (sortBy === 'created') {
      list.sort((left, right) => right.createdAt - left.createdAt || right.id - left.id);
    } else if (sortBy === 'length') {
      list.sort((left, right) => memoCharCount(right.content) - memoCharCount(left.content) || right.updatedAt - left.updatedAt);
    } else {
      list.sort((left, right) => right.updatedAt - left.updatedAt || right.id - left.id);
    }
    return list;
  }, [filtered, sortBy]);
  const pinnedMemos = useMemo(() => sortedFiltered.filter((memo) => memo.pinned), [sortedFiltered]);
  const otherMemos = useMemo(() => sortedFiltered.filter((memo) => !memo.pinned), [sortedFiltered]);
  const pinnedCount = useMemo(() => memos.filter((memo) => memo.pinned).length, [memos]);

  const changeSideTab = useCallback((next: PanelTab) => {
    if (next !== 'outline') lastAssistTabRef.current = next;
    setSideTab(next);
  }, []);

  const toggleAssistant = useCallback(() => {
    if (sideOpen && sideTab !== 'outline') {
      setSideOpen(false);
      return;
    }
    setSideTab(lastAssistTabRef.current);
    setSideOpen(true);
  }, [sideOpen, sideTab]);

  const toggleOutline = useCallback(() => {
    if (sideOpen && sideTab === 'outline') {
      setSideOpen(false);
      return;
    }
    if (sideTab !== 'outline') lastAssistTabRef.current = sideTab;
    setSideTab('outline');
    setSideOpen(true);
  }, [sideOpen, sideTab]);

  const effectiveSideWidth = clampSideWidth(sideWidth, workbenchWidth);

  const beginSideResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const workbench = workbenchRef.current;
    if (!workbench) return;
    event.preventDefault();
    sideDragRef.current = {
      startX: event.clientX,
      startWidth: effectiveSideWidth,
      workbenchWidth: workbench.getBoundingClientRect().width
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    document.body.classList.add('is-resizing-memo-side');
  }, [effectiveSideWidth]);

  const moveSideResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = sideDragRef.current;
    if (!drag) return;
    const next = clampSideWidth(drag.startWidth + drag.startX - event.clientX, drag.workbenchWidth);
    setSideWidth(next);
  }, []);

  const endSideResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!sideDragRef.current) return;
    sideDragRef.current = null;
    document.body.classList.remove('is-resizing-memo-side');
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // 指针已释放时忽略
    }
  }, []);

  const nudgeSideWidth = useCallback((delta: number) => {
    setSideWidth((current) => clampSideWidth(clampSideWidth(current, workbenchWidth) + delta, workbenchWidth));
  }, [workbenchWidth]);

  if (activeId && active) {
    const hasSide = sideOpen;
    return (
      <div className="memo memo-doc">
        <header className="memo-bar">
          <button type="button" className="memo-icon" title="返回笔记列表" aria-label="返回笔记列表" onClick={() => void closeEditor()}>
            <ArrowLeft size={16} />
          </button>
          <div className="memo-doc-crumb">
            <span className="memo-doc-crumb-root">笔记</span>
            <ChevronRight size={11} className="memo-doc-crumb-sep" />
            <strong>{draft.title.trim() || '未命名笔记'}</strong>
          </div>
          <span className={'memo-save' + (saveState === 'saving' ? ' is-saving' : saveState === 'saved' ? ' is-saved' : '')}>
            {saveState === 'saving' ? '保存中…' : saveState === 'saved' ? '已保存' : '已自动保存'}
          </span>
          <span className="memo-bar-spacer" />
          <button
            type="button"
            className={'memo-side-toggle' + (sideOpen && sideTab !== 'outline' ? ' is-active' : '')}
            title={sideOpen && sideTab !== 'outline' ? '收起 AI 助手与资料' : '打开 AI 助手与资料'}
            aria-label="打开或收起 AI 助手与资料"
            aria-pressed={sideOpen && sideTab !== 'outline'}
            onClick={toggleAssistant}
          >
            <Sparkles size={14} />
            <span className="memo-side-toggle-label">助手</span>
          </button>
          <button
            type="button"
            className={'memo-side-toggle' + (sideOpen && sideTab === 'outline' ? ' is-active' : '')}
            title={sideOpen && sideTab === 'outline' ? '收起大纲' : '查看笔记大纲'}
            aria-label="查看笔记大纲"
            aria-pressed={sideOpen && sideTab === 'outline'}
            onClick={toggleOutline}
          >
            <ListTree size={14} />
            <span className="memo-side-toggle-label">大纲</span>
          </button>
          <div className="memo-export-wrap">
            <button type="button" className={'memo-icon' + (exportOpen ? ' is-active' : '')} title="导出这篇笔记" aria-label="导出这篇笔记" aria-expanded={exportOpen} onClick={() => setExportOpen((value) => !value)}>
              <Download size={15} />
            </button>
            {exportOpen ? (
              <div className="memo-export-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => void exportNote('md')}>导出 Markdown（.md）</button>
                <button type="button" role="menuitem" onClick={() => void exportNote('txt')}>导出纯文本（.txt）</button>
              </div>
            ) : null}
          </div>
          <button type="button" className="memo-icon" title="复制这篇笔记" aria-label="复制这篇笔记" onClick={() => void duplicateNote()}>
            <Copy size={15} />
          </button>
          <button
            type="button"
            className="memo-icon"
            title="复制笔记内部链接（可粘贴到笔记/对话/任务中互相跳转）"
            aria-label="复制笔记内部链接"
            onClick={() => {
              const link = buildObjectLink('memo', active.id);
              void navigator.clipboard?.writeText(link).then(
                () => showNotice('已复制内部链接：' + link),
                () => showNotice('复制失败')
              );
            }}
          >
            <LinkIcon size={15} />
          </button>
          <button type="button" className={'memo-icon' + (draft.pinned ? ' is-active' : '')} title={draft.pinned ? '取消置顶' : '置顶'} aria-label={draft.pinned ? '取消置顶' : '置顶'} onClick={() => void togglePin()}>
            {draft.pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
          <button type="button" className="memo-icon danger" title="删除笔记" aria-label="删除笔记" onClick={() => setRemoving(active)}>
            <Trash2 size={15} />
          </button>
        </header>
        {notice ? <div className="memo-notice">{notice}</div> : null}

        <div
          className={'memo-workbench' + (hasSide ? ' has-side' : '')}
          ref={workbenchRef}
          style={{ '--memo-side-width': `${effectiveSideWidth}px` } as CSSProperties}
        >
          <div
            className={'memo-editor' + (dragging ? ' is-dragging' : '')}
            onDragOver={(event) => {
              if (!event.dataTransfer?.types.includes('Files')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            onPaste={onPaste}
          >
            <div className="memo-doc-scroll">
              <div className="memo-doc-inner">
                <div className="memo-doc-head">
                  <input
                    className="memo-title"
                    value={draft.title}
                    placeholder="未命名笔记"
                    aria-label="笔记标题"
                    maxLength={200}
                    onChange={(event) => patch({ title: event.target.value })}
                  />
                  <div className="memo-doc-meta">
                    <span>{formatWhen(active.updatedAt)}</span>
                    <span>·</span>
                    <span>{memoCharCount(draft.content)} 字</span>
                  </div>
                </div>

                <div className="memo-toolbar-card">
                  <div className="memo-toolbar" role="toolbar" aria-label="笔记工具栏">
                    <select
                      className="memo-block-select"
                      value={activeKind}
                      title="段落样式：正文 / 标题 / 列表 / 待办 / 引用 / 代码块"
                      aria-label="段落样式"
                      onChange={(event) => editorRef.current?.setBlockType(event.target.value as MemoTextBlockType)}
                    >
                      {activeKind === '' ? <option value="" disabled>当前块</option> : null}
                      {BLOCK_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    <div className="memo-tool-group">
                      <button type="button" className="memo-tool" title="粗体" aria-label="粗体" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('bold')}><Bold size={14} /></button>
                      <button type="button" className="memo-tool" title="斜体" aria-label="斜体" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('italic')}><Italic size={14} /></button>
                      <button type="button" className="memo-tool" title="高亮" aria-label="高亮" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('highlight')}><Highlighter size={14} /></button>
                      <button type="button" className="memo-tool" title="删除线" aria-label="删除线" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('strike')}><Strikethrough size={14} /></button>
                      <button type="button" className="memo-tool" title="行内代码" aria-label="行内代码" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('code')}><Code size={14} /></button>
                    </div>
                    <div className="memo-tool-group">
                      <button type="button" className="memo-tool" title="链接" aria-label="链接" onMouseDown={(event) => event.preventDefault()} onClick={openLink}><LinkIcon size={14} /></button>
                      <button type="button" className="memo-tool" title="公式" aria-label="公式" onMouseDown={(event) => event.preventDefault()} onClick={openFormula}><Sigma size={14} /></button>
                    </div>
                    <div className="memo-tool-group">
                      <button type="button" className="memo-tool" title="插入图片" aria-label="插入图片" onMouseDown={(event) => event.preventDefault()} onClick={pickImage}><ImagePlus size={14} /></button>
                      <button type="button" className="memo-tool" title="插入文件" aria-label="插入文件" onMouseDown={(event) => event.preventDefault()} onClick={pickFile}><Paperclip size={14} /></button>
                      <button type="button" className="memo-tool" title="表格" aria-label="表格" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.insertTable()}><Table size={14} /></button>
                      <button type="button" className="memo-tool" title="分栏" aria-label="分栏" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.insertColumns()}><Columns2 size={14} /></button>
                      <button type="button" className="memo-tool memo-tool-text" title="绘制流程图或思维导图" aria-label="绘制图表" onMouseDown={(event) => event.preventDefault()} onClick={openDiagramStudio}><GitBranch size={14} /><span>图表</span></button>
                    </div>
                  </div>
                </div>

                <div className="memo-wysiwyg-scroll">
                  <MemoWysiwygEditor
                    key={active.id}
                    ref={editorRef}
                    value={draft.content}
                    onChange={(content) => patch({ content })}
                    onSelectedTextChange={setSelectedText}
                    onActiveBlockChange={setActiveKind}
                    onOutlineChange={setOutline}
                    onOpenNote={(title) => void openNoteByTitle(title)}
                    onEditDiagram={openDiagramBlock}
                  />
                </div>
              </div>
            </div>

            <input
              ref={imageInputRef}
              className="memo-file"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/svg+xml"
              multiple
              onChange={onFileChange}
            />
            <input ref={fileInputRef} className="memo-file" type="file" multiple onChange={onFileChange} />

            <footer className="memo-foot">
              <span>自动保存</span>
              {uploading ? <span>{uploading}</span> : null}
              <span className="memo-foot-spacer" />
              <span className="memo-foot-hint">Ctrl+S 保存 · Esc 返回</span>
            </footer>

            {formulaOpen ? (
              <div className="memo-formula" role="dialog" aria-label="插入公式">
                <div className="memo-formula-head">插入 LaTeX 公式</div>
                <input
                  autoFocus
                  className="memo-formula-input"
                  value={formulaText}
                  placeholder="例如 \\frac{a}{b}、E=mc^2"
                  onChange={(event) => setFormulaText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); applyFormula(event.shiftKey); }
                    if (event.key === 'Escape') { event.preventDefault(); setFormulaOpen(false); }
                  }}
                />
                {formulaText.trim() ? <div className="memo-formula-preview"><FormulaPreview latex={formulaText} /></div> : null}
                <div className="memo-formula-actions">
                  <button type="button" className="memo-new" onClick={() => applyFormula(false)}>行内公式</button>
                  <button type="button" className="memo-new" onClick={() => applyFormula(true)}>独立公式</button>
                  <span className="memo-foot-spacer" />
                  <button type="button" className="memo-new" onClick={() => setFormulaOpen(false)}>取消</button>
                </div>
                <p className="memo-formula-hint">Enter 插入行内公式，Shift+Enter 插入独立公式。</p>
              </div>
            ) : null}

            {linkOpen ? (
              <div className="memo-formula memo-link-dialog" role="dialog" aria-label="插入链接">
                <div className="memo-formula-head">插入链接</div>
                <label className="memo-formula-label">显示文字</label>
                <input className="memo-formula-input" value={linkText} placeholder="链接文字" onChange={(event) => setLinkText(event.target.value)} />
                <label className="memo-formula-label">链接地址</label>
                <input
                  autoFocus
                  className="memo-formula-input"
                  value={linkUrl}
                  placeholder="https://example.com"
                  onChange={(event) => setLinkUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); applyLink(); }
                    if (event.key === 'Escape') { event.preventDefault(); setLinkOpen(false); }
                  }}
                />
                <div className="memo-formula-actions">
                  <button type="button" className="memo-new primary" onClick={applyLink}>插入链接</button>
                  <span className="memo-foot-spacer" />
                  <button type="button" className="memo-new" onClick={() => setLinkOpen(false)}>取消</button>
                </div>
                <p className="memo-formula-hint">支持网页、mailto 与笔记附件地址；网页会在随身窗口的新标签打开。</p>
              </div>
            ) : null}
          </div>

          {sideOpen ? (
            <div
              className="memo-resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整笔记与侧栏宽度"
              aria-valuemin={clampSideWidth(0, workbenchWidth)}
              aria-valuemax={clampSideWidth(SIDE_MAX_WIDTH, workbenchWidth)}
              aria-valuenow={effectiveSideWidth}
              tabIndex={0}
              title="拖动调整宽度；双击恢复默认"
              onPointerDown={beginSideResize}
              onPointerMove={moveSideResize}
              onPointerUp={endSideResize}
              onPointerCancel={endSideResize}
              onLostPointerCapture={endSideResize}
              onDoubleClick={() => setSideWidth(clampSideWidth(SIDE_DEFAULT_WIDTH, workbenchWidth))}
              onKeyDown={(event) => {
                if (event.key === 'ArrowLeft') { event.preventDefault(); nudgeSideWidth(16); }
                else if (event.key === 'ArrowRight') { event.preventDefault(); nudgeSideWidth(-16); }
                else if (event.key === 'Home') { event.preventDefault(); setSideWidth(clampSideWidth(0, workbenchWidth)); }
                else if (event.key === 'End') { event.preventDefault(); setSideWidth(clampSideWidth(SIDE_MAX_WIDTH, workbenchWidth)); }
              }}
            />
          ) : null}
          {sideOpen ? (
            <MemoAssistantPanel
              key={active.id}
              memoId={active.id}
              title={draft.title}
              content={draft.content}
              selectedText={selectedText}
              outline={outline}
              notes={memos
                .filter((memo) => memo.id !== active.id)
                .map((memo) => ({ id: memo.id, title: memo.title, content: memo.content }))}
              tab={sideTab}
              onTabChange={changeSideTab}
              onInsert={insertAiText}
              onReplaceSelection={replaceAiSelection}
              onJumpHeading={jumpToHeading}
              onClose={() => setSideOpen(false)}
            />
          ) : null}
        </div>

        {error ? <div className="memo-error">{error}</div> : null}
        {diagramStudio ? (
          <MemoDiagramStudio
            key={diagramStudio.blockId || 'new-diagram'}
            source={diagramStudio.source}
            isNew={diagramStudio.isNew}
            onSave={saveDiagramStudio}
            onClose={() => setDiagramStudio(null)}
          />
        ) : null}
        <ConfirmDialog
          open={Boolean(removing)}
          title="删除这篇笔记？"
          description="删除后无法恢复，正文里的图片与附件引用也会失效。"
          confirmText="删除"
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      </div>
    );
  }

  const renderRow = (memo: MemoItem) => (
    <button key={memo.id} type="button" className="memo-row" onClick={() => void openMemo(memo.id)}>
      <span className="memo-row-main">
        <span className="memo-row-title">{memo.title.trim() || '未命名笔记'}</span>
        <span className="memo-row-excerpt">{memoPreviewText(memo.content) || '空白笔记'}</span>
      </span>
      <span className="memo-row-side">
        <span className="memo-row-time">{formatWhen(memo.updatedAt)}</span>
        <span className="memo-row-meta">
          {memo.pinned ? <Pin size={11} /> : null}
          {memoCharCount(memo.content)} 字
        </span>
      </span>
    </button>
  );

  return (
    <div className="memo memo-library">
      <header className="memo-library-head">
        <div className="memo-library-title">
          <span className="memo-library-mark"><NotebookPen size={17} /></span>
          <div>
            <strong>笔记</strong>
            <small>{memos.length} 篇笔记</small>
          </div>
        </div>
        <div className="memo-library-actions">
          <button type="button" className="memo-icon" title="导入 Markdown / 文本为笔记" aria-label="导入笔记" onClick={() => importInputRef.current?.click()}>
            <Upload size={15} />
          </button>
          <button type="button" className="memo-primary-btn" onClick={() => void create()}>
            <Plus size={15} /> 新建笔记
          </button>
        </div>
        <input
          ref={importInputRef}
          className="memo-file"
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          multiple
          onChange={(event) => void importNotes(event)}
        />
      </header>
      <div className="memo-library-tools">
        <label className="memo-search">
          <Search size={14} />
          <input
            value={query}
            placeholder="搜索标题或正文"
            aria-label="搜索笔记"
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button type="button" title="清空搜索" aria-label="清空搜索" onClick={() => setQuery('')}><X size={12} /></button>
          ) : null}
        </label>
        <button
          type="button"
          className={'memo-filter-chip' + (pinnedOnly ? ' is-active' : '')}
          aria-pressed={pinnedOnly}
          onClick={() => setPinnedOnly((value) => !value)}
        >
          <Pin size={12} /> 置顶 {pinnedCount > 0 ? pinnedCount : ''}
        </button>
        <select
          className="memo-sort-select"
          aria-label="笔记排序方式"
          title="笔记排序方式"
          value={sortBy}
          onChange={(event) => setSortBy(event.target.value as 'updated' | 'created' | 'title' | 'length')}
        >
          <option value="updated">最近编辑</option>
          <option value="created">最近创建</option>
          <option value="title">按标题</option>
          <option value="length">按字数</option>
        </select>
      </div>
      <div className="memo-library-scroll">
        {loading ? <p className="memo-placeholder">正在读取…</p> : null}
        {!loading && !memos.length ? (
          <div className="memo-empty">
            <span className="memo-empty-icon"><NotebookPen size={24} /></span>
            <strong>开始写第一篇笔记</strong>
            <p>直接写，不用先学 Markdown：标题、待办、代码、公式、表格、分栏、流程图和思维导图都在正文里所见即所得；需要资料或灵感时，再打开右侧的助手。</p>
            <button type="button" className="memo-primary-btn" onClick={() => void create()}>
              <Plus size={15} /> 新建笔记
            </button>
          </div>
        ) : null}
        {!loading && memos.length > 0 && filtered.length === 0 ? (
          <div className="memo-no-result">
            <Search size={18} />
            <strong>{pinnedOnly && !query ? '还没有置顶的笔记' : '没有找到匹配的笔记'}</strong>
            <p>{pinnedOnly && !query ? '打开笔记后点右上角的图钉，就能固定在这里。' : '换个关键词试试，或清空筛选条件。'}</p>
            <button type="button" className="memo-link-btn" onClick={() => { setQuery(''); setPinnedOnly(false); }}>清空筛选</button>
          </div>
        ) : null}
        {!loading && pinnedMemos.length > 0 ? (
          <section className="memo-section">
            <div className="memo-section-head"><span><Pin size={11} /> 置顶</span><span>{pinnedMemos.length}</span></div>
            <div className="memo-row-list">{pinnedMemos.map(renderRow)}</div>
          </section>
        ) : null}
        {!loading && otherMemos.length > 0 ? (
          <section className="memo-section">
            <div className="memo-section-head"><span>{query ? '其他结果' : pinnedOnly ? '置顶' : '全部笔记'}</span><span>{otherMemos.length}</span></div>
            <div className="memo-row-list">{otherMemos.map(renderRow)}</div>
          </section>
        ) : null}
      </div>
      {error ? <div className="memo-error">{error}</div> : null}
      <ConfirmDialog
        open={Boolean(removing)}
        title="删除这篇笔记？"
        description="删除后无法恢复。"
        confirmText="删除"
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
      {saveState === 'saved' ? (
        <span className="memo-toast"><Check size={13} /> 已保存</span>
      ) : null}
    </div>
  );
}

/** 公式对话框里的即时预览：用 KaTeX 直接渲染。 */
function FormulaPreview({ latex }: { latex: string }) {
  const html = useMemo(
    () => katex.renderToString(latex, { displayMode: true, throwOnError: false, strict: 'ignore' }),
    [latex]
  );
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
