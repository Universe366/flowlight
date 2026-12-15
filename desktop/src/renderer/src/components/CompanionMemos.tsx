import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, DragEvent } from 'react';
import {
  ArrowLeft, Bold, Check, Code, Columns2, Eye, Heading2, Highlighter, ImagePlus, Italic, Link as LinkIcon,
  List, ListTodo, Paperclip, PenLine, Pin, PinOff, Plus, Quote, Search, Sigma, Sparkles,
  SquareCode, StickyNote, Table, Trash2, GitBranch
} from 'lucide-react';
import type { MemoColor, MemoItem, MemoPatch } from '../../../shared/types';
import { Markdown } from './Markdown';
import { ConfirmDialog } from './ConfirmDialog';
import { MemoAssistantPanel } from './MemoAssistantPanel';
import {
  insertMemoCodeBlock,
  insertMemoColumns,
  insertMemoDiagram,
  insertMemoFile,
  insertMemoFormula,
  insertMemoImage,
  insertMemoLinkText,
  insertMemoTable,
  insertMemoText,
  memoCharCount,
  memoLineOffset,
  memoPreviewText,
  toggleMemoLinePrefix,
  wrapMemoSelection
} from '../lib/memoMarkdown';
import type { MemoEdit } from '../lib/memoMarkdown';
import '../memo.css';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

type ViewMode = 'live' | 'edit' | 'preview';

const COLORS: Array<{ id: MemoColor; label: string }> = [
  { id: 'yellow', label: '黄' },
  { id: 'pink', label: '粉' },
  { id: 'blue', label: '蓝' },
  { id: 'green', label: '绿' },
  { id: 'purple', label: '紫' },
  { id: 'gray', label: '灰' }
];

interface Draft {
  title: string;
  content: string;
  color: MemoColor;
  pinned: boolean;
}

function draftOf(memo: MemoItem): Draft {
  return { title: memo.title, content: memo.content, color: memo.color, pinned: memo.pinned };
}

function formatWhen(ms: number): string {
  if (!ms) return '';
  const date = new Date(ms);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
  }
  return date.getMonth() + 1 + '月' + date.getDate() + '日';
}

function sortMemos(list: MemoItem[]): MemoItem[] {
  return [...list].sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    return right.updatedAt - left.updatedAt || right.id - left.id;
  });
}

/** 默认就是实时预览（编辑 + 预览同屏），宽窗口左右分栏，窄窗口上下分栏。 */
function defaultViewMode(): ViewMode {
  return 'live';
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

export function CompanionMemos() {
  const [memos, setMemos] = useState<MemoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>({ title: '', content: '', color: 'yellow', pinned: false });
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<MemoItem | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(defaultViewMode);
  const [sideOpen, setSideOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 720);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [formulaText, setFormulaText] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkText, setLinkText] = useState('');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState('');
  const activeIdRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  const skipSave = useRef(true);
  const saveTimer = useRef<number | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingSelection = useRef<{ start: number; end: number }>({ start: 0, end: 0 });

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    activeIdRef.current = activeId;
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
      setMemos((current) =>
        sortMemos(current.map((memo) => (memo.id === id ? res.data : memo)))
      );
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
    setSelection({ start: 0, end: 0 });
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

  const patch = useCallback((next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  }, []);

  const currentSelection = useCallback((): { start: number; end: number } => {
    const el = textareaRef.current;
    if (!el) {
      const length = draftRef.current.content.length;
      return { start: length, end: length };
    }
    return { start: el.selectionStart, end: el.selectionEnd };
  }, []);

  const syncSelection = useCallback(() => {
    setSelection(currentSelection());
  }, [currentSelection]);

  const applyEdit = useCallback(
    (edit: MemoEdit) => {
      patch({ content: edit.value });
      setSelection({ start: edit.start, end: edit.end });
      setViewMode((mode) => (mode === 'preview' ? 'live' : mode));
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(edit.start, edit.end);
      });
    },
    [patch]
  );

  const wrap = useCallback(
    (before: string, after: string, placeholder = '') => {
      const { start, end } = currentSelection();
      applyEdit(wrapMemoSelection(draftRef.current.content, start, end, before, after, placeholder));
    },
    [applyEdit, currentSelection]
  );

  const linePrefix = useCallback(
    (prefix: string, pattern: RegExp) => {
      const { start, end } = currentSelection();
      applyEdit(toggleMemoLinePrefix(draftRef.current.content, start, end, prefix, pattern));
    },
    [applyEdit, currentSelection]
  );

  const insertBlock = useCallback(
    (make: (value: string, start: number, end: number) => MemoEdit) => {
      const { start, end } = currentSelection();
      applyEdit(make(draftRef.current.content, start, end));
    },
    [applyEdit, currentSelection]
  );

  const insertFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const total = files.length;
      let content = draftRef.current.content;
      let caret = Math.min(pendingSelection.current.end, content.length);
      let failure = '';
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        setUploading(`正在插入 ${index + 1}/${total} 个文件…`);
        try {
          const base64 = await fileToBase64(file);
          const asImage = Boolean(file.type && file.type.startsWith('image/')) && file.size <= MAX_IMAGE_BYTES;
          if (asImage) {
            const res = await window.bsub.memoAddImage?.(base64);
            if (!res || !res.ok) {
              failure = res && !res.ok ? res.error : '图片保存失败';
              continue;
            }
            const edit = insertMemoImage(content, caret, caret, res.data.url, imageAltOf(file));
            content = edit.value;
            caret = edit.start;
          } else {
            const res = await window.bsub.memoAddFile?.(base64, file.name || '附件');
            if (!res || !res.ok) {
              failure = res && !res.ok ? res.error : '附件保存失败';
              continue;
            }
            const edit = insertMemoFile(content, caret, caret, res.data.url, res.data.name);
            content = edit.value;
            caret = edit.start;
          }
        } catch (err) {
          failure = (err as Error)?.message || '文件保存失败';
        }
      }
      setUploading('');
      if (failure) setError(failure);
      patch({ content });
      setSelection({ start: caret, end: caret });
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(caret, caret);
      });
    },
    [patch]
  );

  const pickImage = useCallback(() => {
    pendingSelection.current = currentSelection();
    imageInputRef.current?.click();
  }, [currentSelection]);

  const pickFile = useCallback(() => {
    pendingSelection.current = currentSelection();
    fileInputRef.current?.click();
  }, [currentSelection]);

  const onFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      if (files.length) void insertFiles(files);
    },
    [insertFiles]
  );

  const onPaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const files = Array.from(event.clipboardData?.items || [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (!files.length) return;
      event.preventDefault();
      pendingSelection.current = currentSelection();
      void insertFiles(files);
    },
    [currentSelection, insertFiles]
  );

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      setDragging(false);
      const files = Array.from(event.dataTransfer?.files || []);
      if (!files.length) return;
      event.preventDefault();
      pendingSelection.current = currentSelection();
      void insertFiles(files);
    },
    [currentSelection, insertFiles]
  );

  const openFormula = useCallback(() => {
    pendingSelection.current = currentSelection();
    setLinkOpen(false);
    setFormulaText('');
    setFormulaOpen(true);
  }, [currentSelection]);

  const applyFormula = useCallback(
    (display: boolean) => {
      const latex = formulaText;
      if (!latex.trim()) return;
      const { start, end } = pendingSelection.current;
      setFormulaOpen(false);
      setFormulaText('');
      applyEdit(insertMemoFormula(draftRef.current.content, start, end, latex, display));
    },
    [applyEdit, formulaText]
  );

  const openLink = useCallback(() => {
    const { start, end } = currentSelection();
    pendingSelection.current = { start, end };
    setFormulaOpen(false);
    setLinkText(draftRef.current.content.slice(start, end));
    setLinkUrl('https://');
    setLinkOpen(true);
  }, [currentSelection]);

  const applyLink = useCallback(() => {
    const { start, end } = pendingSelection.current;
    setLinkOpen(false);
    applyEdit(
      insertMemoLinkText(
        draftRef.current.content,
        start,
        end,
        linkText,
        normalizeLinkUrl(linkUrl)
      )
    );
  }, [applyEdit, linkText, linkUrl]);

  const insertAiText = useCallback(
    (text: string) => {
      const { start, end } = currentSelection();
      applyEdit(insertMemoText(draftRef.current.content, start, end, text));
    },
    [applyEdit, currentSelection]
  );

  const jumpToHeading = useCallback((line: number) => {
    const offset = memoLineOffset(draftRef.current.content, line);
    setSelection({ start: offset, end: offset });
    setViewMode((mode) => (mode === 'preview' ? 'live' : mode));
    window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(offset, offset);
      el.scrollTop = Math.max(0, line * 24);
    });
  }, []);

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
      if (event.key === 'Escape' && activeIdRef.current && !(event.target as HTMLElement)?.matches?.('input, textarea')) {
        if (formulaOpen) { setFormulaOpen(false); return; }
        if (linkOpen) { setLinkOpen(false); return; }
        void closeEditor();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeEditor, formulaOpen, linkOpen, save]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return memos;
    return memos.filter((memo) =>
      [memo.title, memo.content].join(' ').toLowerCase().includes(needle)
    );
  }, [memos, query]);

  if (activeId && active) {
    return (
      <div className={'memo is-editor memo-color-' + draft.color}>
        <header className="memo-bar">
          <button type="button" className="memo-icon" title="返回笔记列表" onClick={() => void closeEditor()}>
            <ArrowLeft size={15} />
          </button>
          <span className="memo-bar-title">笔记</span>
          <span className="memo-save">
            {saveState === 'saving' ? '保存中…' : saveState === 'saved' ? '已保存' : formatWhen(active.updatedAt)}
          </span>
          <span className="memo-bar-spacer" />
          <button
            type="button"
            className={'memo-side-toggle' + (sideOpen ? ' is-active' : '')}
            title={sideOpen ? '收起 AI 助手与资料侧栏' : '打开 AI 助手与资料侧栏'}
            aria-label="切换笔记侧栏"
            onClick={() => setSideOpen((value) => !value)}
          >
            <Sparkles size={13} />
            <span>助手</span>
          </button>
          <button
            type="button"
            className={'memo-icon' + (draft.pinned ? ' is-active' : '')}
            title={draft.pinned ? '取消置顶' : '置顶'}
            onClick={() => void togglePin()}
          >
            {draft.pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
          <button type="button" className="memo-icon danger" title="删除笔记" onClick={() => setRemoving(active)}>
            <Trash2 size={15} />
          </button>
        </header>

        <div className="memo-workbench">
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
          >
            <div className="memo-colors">
              <div className="memo-swatches">
                {COLORS.map((color) => (
                  <button
                    key={color.id}
                    type="button"
                    className={'memo-swatch memo-swatch-' + color.id + (draft.color === color.id ? ' is-active' : '')}
                    title={color.label}
                    aria-label={'笔记颜色：' + color.label}
                    onClick={() => patch({ color: color.id })}
                  />
                ))}
              </div>
              <span className="memo-editor-hint">
                {viewMode === 'live' ? '实时预览已开启' : viewMode === 'preview' ? '纯预览模式' : '纯编辑模式'}
              </span>
            </div>
            <input
              className="memo-title"
              value={draft.title}
              placeholder="无标题笔记"
              maxLength={200}
              onChange={(event) => patch({ title: event.target.value })}
            />

            <div className="memo-toolbar" role="toolbar" aria-label="笔记工具栏">
              <div className="memo-tool-group">
                <button type="button" className="memo-tool" title="粗体" aria-label="粗体" onMouseDown={(event) => event.preventDefault()} onClick={() => wrap('**', '**', '粗体')}><Bold size={13} /></button>
                <button type="button" className="memo-tool" title="斜体" aria-label="斜体" onMouseDown={(event) => event.preventDefault()} onClick={() => wrap('*', '*', '斜体')}><Italic size={13} /></button>
                <button type="button" className="memo-tool" title="高亮" aria-label="高亮" onMouseDown={(event) => event.preventDefault()} onClick={() => wrap('==', '==', '高亮文字')}><Highlighter size={13} /></button>
                <button type="button" className="memo-tool" title="标题" aria-label="标题" onMouseDown={(event) => event.preventDefault()} onClick={() => linePrefix('## ', /^#{1,6}\s+/)}><Heading2 size={13} /></button>
              </div>
              <div className="memo-tool-group">
                <button type="button" className="memo-tool" title="列表" aria-label="列表" onMouseDown={(event) => event.preventDefault()} onClick={() => linePrefix('- ', /^\s{0,3}[-*+]\s+/)}><List size={13} /></button>
                <button type="button" className="memo-tool" title="任务清单" aria-label="任务清单" onMouseDown={(event) => event.preventDefault()} onClick={() => linePrefix('- [ ] ', /^\s{0,3}[-*+]\s+\[[ xX]\]\s+/)}><ListTodo size={13} /></button>
                <button type="button" className="memo-tool" title="引用" aria-label="引用" onMouseDown={(event) => event.preventDefault()} onClick={() => linePrefix('> ', /^\s{0,3}>\s?/)}><Quote size={13} /></button>
              </div>
              <div className="memo-tool-group">
                <button type="button" className="memo-tool" title="行内代码" aria-label="行内代码" onMouseDown={(event) => event.preventDefault()} onClick={() => wrap('`', '`', '代码')}><Code size={13} /></button>
                <button type="button" className="memo-tool" title="代码块" aria-label="代码块" onMouseDown={(event) => event.preventDefault()} onClick={() => insertBlock((value, start, end) => insertMemoCodeBlock(value, start, end))}><SquareCode size={13} /></button>
                <button type="button" className="memo-tool" title="链接" aria-label="链接" onMouseDown={(event) => event.preventDefault()} onClick={openLink}><LinkIcon size={13} /></button>
                <button type="button" className="memo-tool" title="公式" aria-label="公式" onMouseDown={(event) => event.preventDefault()} onClick={openFormula}><Sigma size={13} /></button>
              </div>
              <div className="memo-tool-group">
                <button type="button" className="memo-tool" title="插入图片" aria-label="插入图片" onMouseDown={(event) => event.preventDefault()} onClick={pickImage}><ImagePlus size={13} /></button>
                <button type="button" className="memo-tool" title="插入文件" aria-label="插入文件" onMouseDown={(event) => event.preventDefault()} onClick={pickFile}><Paperclip size={13} /></button>
                <button type="button" className="memo-tool" title="表格" aria-label="表格" onMouseDown={(event) => event.preventDefault()} onClick={() => insertBlock(insertMemoTable)}><Table size={13} /></button>
                <button type="button" className="memo-tool" title="分栏" aria-label="分栏" onMouseDown={(event) => event.preventDefault()} onClick={() => insertBlock(insertMemoColumns)}><Columns2 size={13} /></button>
                <button type="button" className="memo-tool" title="流程图" aria-label="流程图" onMouseDown={(event) => event.preventDefault()} onClick={() => insertBlock(insertMemoDiagram)}><GitBranch size={13} /></button>
              </div>
              <span className="memo-tool-spacer" />
              <div className="memo-view-switch" role="group" aria-label="编辑与预览">
                <button type="button" className={'memo-tool' + (viewMode === 'edit' ? ' is-active' : '')} title="纯编辑" aria-label="纯编辑" onClick={() => setViewMode('edit')}><PenLine size={13} /></button>
                <button type="button" className={'memo-tool' + (viewMode === 'live' ? ' is-active' : '')} title="实时预览" aria-label="实时预览" onClick={() => setViewMode('live')}><Columns2 size={13} /></button>
                <button type="button" className={'memo-tool' + (viewMode === 'preview' ? ' is-active' : '')} title="纯预览" aria-label="纯预览" onClick={() => setViewMode('preview')}><Eye size={13} /></button>
              </div>
            </div>

            <div className={'memo-panes mode-' + viewMode}>
              {viewMode !== 'preview' ? (
                <textarea
                  ref={textareaRef}
                  className="memo-content"
                  value={draft.content}
                  placeholder="开始写笔记…支持 Markdown、图片、文件、公式、分栏与流程图，输入时右侧/下方实时预览，自动保存。"
                  onChange={(event) => { patch({ content: event.target.value }); syncSelection(); }}
                  onSelect={syncSelection}
                  onKeyUp={syncSelection}
                  onMouseUp={syncSelection}
                  onPaste={onPaste}
                  onScroll={() => {
                    const el = textareaRef.current;
                    const pane = previewRef.current;
                    if (!el || !pane) return;
                    const ratio = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight);
                    pane.scrollTop = ratio * Math.max(0, pane.scrollHeight - pane.clientHeight);
                  }}
                  onBlur={() => void save()}
                />
              ) : null}
              {viewMode !== 'edit' ? (
                <div className="memo-preview-pane" ref={previewRef}>
                  {draft.content.trim() ? (
                    <Markdown content={draft.content} onOpenNote={(title) => void openNoteByTitle(title)} />
                  ) : (
                    <p className="memo-preview-empty">实时预览会显示在这里，开始输入即可看到效果。</p>
                  )}
                </div>
              ) : null}
            </div>

            <input
              ref={imageInputRef}
              className="memo-file"
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/bmp,image/avif,image/svg+xml"
              multiple
              onChange={onFileChange}
            />
            <input
              ref={fileInputRef}
              className="memo-file"
              type="file"
              multiple
              onChange={onFileChange}
            />

            <footer className="memo-foot">
              <span>{memoCharCount(draft.content)} 字</span>
              {uploading ? <span>{uploading}</span> : null}
              <span className="memo-foot-spacer" />
              <span>实时预览 · Ctrl+S 保存 · Esc 返回</span>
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
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      applyFormula(event.shiftKey);
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setFormulaOpen(false);
                    }
                  }}
                />
                {formulaText.trim() ? (
                  <div className="memo-formula-preview">
                    <Markdown content={'$$' + formulaText + '$$'} />
                  </div>
                ) : null}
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
                <input
                  className="memo-formula-input"
                  value={linkText}
                  placeholder="链接文字"
                  onChange={(event) => setLinkText(event.target.value)}
                />
                <label className="memo-formula-label">链接地址</label>
                <input
                  autoFocus
                  className="memo-formula-input"
                  value={linkUrl}
                  placeholder="https://example.com"
                  onChange={(event) => setLinkUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      applyLink();
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setLinkOpen(false);
                    }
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
            <MemoAssistantPanel
              key={active.id}
              memoId={active.id}
              title={draft.title}
              content={draft.content}
              selection={selection}
              onInsert={insertAiText}
              onJumpHeading={jumpToHeading}
              onClose={() => setSideOpen(false)}
            />
          ) : null}
        </div>

        {error ? <div className="memo-error">{error}</div> : null}
        <ConfirmDialog
          open={Boolean(removing)}
          title="删除这条笔记？"
          description="删除后无法恢复，正文里的图片与附件引用也会失效。"
          confirmText="删除"
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      </div>
    );
  }

  return (
    <div className="memo">
      <header className="memo-bar">
        <span className="memo-bar-title">
          <StickyNote size={15} /> 笔记
        </span>
        <span className="memo-count">{memos.length}</span>
        <span className="memo-bar-spacer" />
        <button type="button" className="memo-new" onClick={() => void create()}>
          <Plus size={14} /> 新建
        </button>
      </header>
      <div className="memo-searchbar">
        <Search size={13} />
        <input
          value={query}
          placeholder="搜索标题或内容"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {loading ? <p className="memo-placeholder">正在读取…</p> : null}
      {!loading && !memos.length ? (
        <div className="memo-empty">
          <span className="memo-empty-icon">
            <StickyNote size={24} />
          </span>
          <strong>还没有笔记</strong>
          <p>写一条带实时预览的笔记，支持图片、附件、公式、代码、分栏、高亮与流程图；还能在侧栏里让 AI 续写、联网查资料，笔记自动保存在本机。</p>
          <button type="button" className="memo-new primary" onClick={() => void create()}>
            <Plus size={14} /> 新建笔记
          </button>
        </div>
      ) : null}
      {!loading && memos.length > 0 && filtered.length === 0 ? (
        <p className="memo-placeholder">没有匹配的笔记，换个关键词试试。</p>
      ) : null}
      <div className="memo-list">
        {filtered.map((memo) => (
          <button
            key={memo.id}
            type="button"
            className={'memo-card memo-color-' + memo.color + (memo.pinned ? ' is-pinned' : '')}
            onClick={() => void openMemo(memo.id)}
          >
            <span className="memo-card-top">
              <strong>{memo.title.trim() || '无标题笔记'}</strong>
              {memo.pinned ? <Pin size={12} /> : null}
            </span>
            <span className="memo-card-preview">{memoPreviewText(memo.content) || '还没有内容'}</span>
            <span className="memo-card-foot">
              <span>{formatWhen(memo.updatedAt)}</span>
              {memo.content ? <span>{memoCharCount(memo.content)} 字</span> : null}
            </span>
          </button>
        ))}
      </div>
      {error ? <div className="memo-error">{error}</div> : null}
      <ConfirmDialog
        open={Boolean(removing)}
        title="删除这条笔记？"
        description="删除后无法恢复。"
        confirmText="删除"
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
      {saveState === 'saved' ? (
        <span className="memo-toast">
          <Check size={13} /> 已保存
        </span>
      ) : null}
    </div>
  );
}
