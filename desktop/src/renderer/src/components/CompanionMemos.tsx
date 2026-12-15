import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ClipboardEvent, DragEvent } from 'react';
import katex from 'katex';
import {
  ArrowLeft, Bold, Check, Code, Columns2, GitBranch, Highlighter, ImagePlus, Italic, Link as LinkIcon,
  Paperclip, Pin, PinOff, Plus, Search, Sigma, Sparkles, StickyNote, Strikethrough, Table, Trash2
} from 'lucide-react';
import type { MemoColor, MemoItem, MemoPatch } from '../../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import { MemoAssistantPanel } from './MemoAssistantPanel';
import { MemoWysiwygEditor } from './MemoWysiwygEditor';
import type { MemoWysiwygHandle } from './MemoWysiwygEditor';
import type { MemoOutlineItem, MemoTextBlockType } from '../lib/memoBlocks';
import { memoCharCount, memoPreviewText } from '../lib/memoMarkdown';
import '../memo.css';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

const COLORS: Array<{ id: MemoColor; label: string }> = [
  { id: 'yellow', label: '黄' },
  { id: 'pink', label: '粉' },
  { id: 'blue', label: '蓝' },
  { id: 'green', label: '绿' },
  { id: 'purple', label: '紫' },
  { id: 'gray', label: '灰' }
];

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
  const [sideOpen, setSideOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 720);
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
  const activeIdRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  const skipSave = useRef(true);
  const saveTimer = useRef<number | null>(null);
  const editorRef = useRef<MemoWysiwygHandle | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
    setSelectedText('');
    setActiveKind('paragraph');
    setOutline([]);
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

  const insertFiles = useCallback(async (files: File[]) => {
    if (!files.length) return;
    const total = files.length;
    let failure = '';
    for (let index = 0; index < total; index += 1) {
      const file = files[index];
      setUploading(`正在插入 ${index + 1}/${total} 个文件…`);
      try {
        const base64 = await fileToBase64(file);
        const asImage = Boolean(file.type && file.type.startsWith('image/')) && file.size <= MAX_IMAGE_BYTES;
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

  const jumpToHeading = useCallback((id: string) => {
    editorRef.current?.focusBlock(id);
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
          <button type="button" className={'memo-icon' + (draft.pinned ? ' is-active' : '')} title={draft.pinned ? '取消置顶' : '置顶'} onClick={() => void togglePin()}>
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
            onPaste={onPaste}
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
              <span className="memo-editor-hint">所见即所得 · 点哪写哪</span>
            </div>
            <input
              className="memo-title"
              value={draft.title}
              placeholder="无标题笔记"
              maxLength={200}
              onChange={(event) => patch({ title: event.target.value })}
            />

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
                <button type="button" className="memo-tool" title="粗体" aria-label="粗体" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('bold')}><Bold size={13} /></button>
                <button type="button" className="memo-tool" title="斜体" aria-label="斜体" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('italic')}><Italic size={13} /></button>
                <button type="button" className="memo-tool" title="高亮" aria-label="高亮" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('highlight')}><Highlighter size={13} /></button>
                <button type="button" className="memo-tool" title="删除线" aria-label="删除线" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('strike')}><Strikethrough size={13} /></button>
                <button type="button" className="memo-tool" title="行内代码" aria-label="行内代码" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.applyFormat('code')}><Code size={13} /></button>
              </div>
              <div className="memo-tool-group">
                <button type="button" className="memo-tool" title="链接" aria-label="链接" onMouseDown={(event) => event.preventDefault()} onClick={openLink}><LinkIcon size={13} /></button>
                <button type="button" className="memo-tool" title="公式" aria-label="公式" onMouseDown={(event) => event.preventDefault()} onClick={openFormula}><Sigma size={13} /></button>
              </div>
              <div className="memo-tool-group">
                <button type="button" className="memo-tool" title="插入图片" aria-label="插入图片" onMouseDown={(event) => event.preventDefault()} onClick={pickImage}><ImagePlus size={13} /></button>
                <button type="button" className="memo-tool" title="插入文件" aria-label="插入文件" onMouseDown={(event) => event.preventDefault()} onClick={pickFile}><Paperclip size={13} /></button>
                <button type="button" className="memo-tool" title="表格" aria-label="表格" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.insertTable()}><Table size={13} /></button>
                <button type="button" className="memo-tool" title="分栏" aria-label="分栏" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.insertColumns()}><Columns2 size={13} /></button>
                <button type="button" className="memo-tool" title="流程图" aria-label="流程图" onMouseDown={(event) => event.preventDefault()} onClick={() => editorRef.current?.insertDiagram()}><GitBranch size={13} /></button>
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
              />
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
              <span>所见即所得 · Ctrl+S 保存 · Esc 返回</span>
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
                    <FormulaPreview latex={formulaText} />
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
            <MemoAssistantPanel
              key={active.id}
              memoId={active.id}
              title={draft.title}
              content={draft.content}
              selectedText={selectedText}
              outline={outline}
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
          <p>像飞书文档一样直接点开就写：标题、正文、待办、代码、公式、表格、分栏和流程图都在同一个页面里所见即所得，还能在侧栏里让 AI 续写、联网查资料。</p>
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

/** 公式对话框里的即时预览：用 KaTeX 直接渲染，避免引入整个 Markdown 渲染器。 */
function FormulaPreview({ latex }: { latex: string }) {
  const html = useMemo(
    () => katex.renderToString(latex, { displayMode: true, throwOnError: false, strict: 'ignore' }),
    [latex]
  );
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}
