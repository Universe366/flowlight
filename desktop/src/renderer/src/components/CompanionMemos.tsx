import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Pin, PinOff, Plus, Search, StickyNote, Trash2 } from 'lucide-react';
import type { MemoColor, MemoItem, MemoPatch } from '../../../shared/types';
import { ConfirmDialog } from './ConfirmDialog';
import '../memo.css';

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

function previewOf(memo: MemoItem): string {
  const text = memo.content.replace(/\s+/g, ' ').trim();
  return text || '还没有内容';
}

function sortMemos(list: MemoItem[]): MemoItem[] {
  return [...list].sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    return right.updatedAt - left.updatedAt || right.id - left.id;
  });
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
  const activeIdRef = useRef<number | null>(null);
  const draftRef = useRef(draft);
  const skipSave = useRef(true);
  const saveTimer = useRef<number | null>(null);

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

  // 输入 700ms 后自动保存；切换便签/离开编辑页时立即落盘。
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

  const openMemo = useCallback(
    async (id: number) => {
      if (activeIdRef.current && activeIdRef.current !== id) await save();
      const target = memos.find((memo) => memo.id === id);
      if (!target) return;
      skipSave.current = true;
      activeIdRef.current = id;
      setActiveId(id);
      setDraft(draftOf(target));
      setSaveState('idle');
      setError('');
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
    setSaveState('idle');
  }, [save]);

  const patch = useCallback((next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  }, []);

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
        void closeEditor();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeEditor, save]);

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
          <button type="button" className="memo-icon" title="返回便签列表" onClick={() => void closeEditor()}>
            <ArrowLeft size={15} />
          </button>
          <span className="memo-bar-title">便签</span>
          <span className="memo-save">
            {saveState === 'saving' ? '保存中…' : saveState === 'saved' ? '已保存' : formatWhen(active.updatedAt)}
          </span>
          <span className="memo-bar-spacer" />
          <button
            type="button"
            className={'memo-icon' + (draft.pinned ? ' is-active' : '')}
            title={draft.pinned ? '取消置顶' : '置顶'}
            onClick={() => void togglePin()}
          >
            {draft.pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
          <button type="button" className="memo-icon danger" title="删除便签" onClick={() => setRemoving(active)}>
            <Trash2 size={15} />
          </button>
        </header>

        <div className="memo-editor">
          <div className="memo-colors">
            {COLORS.map((color) => (
              <button
                key={color.id}
                type="button"
                className={'memo-swatch memo-swatch-' + color.id + (draft.color === color.id ? ' is-active' : '')}
                title={color.label}
                aria-label={'便签颜色：' + color.label}
                onClick={() => patch({ color: color.id })}
              />
            ))}
          </div>
          <input
            className="memo-title"
            value={draft.title}
            placeholder="无标题便签"
            maxLength={200}
            onChange={(event) => patch({ title: event.target.value })}
          />
          <textarea
            className="memo-content"
            value={draft.content}
            placeholder="记点什么…支持换行，自动保存。"
            onChange={(event) => patch({ content: event.target.value })}
            onBlur={() => void save()}
          />
          <footer className="memo-foot">
            <span>{draft.content.length} 字</span>
            <span className="memo-foot-spacer" />
            <span>Ctrl+S 保存 · Esc 返回</span>
          </footer>
        </div>

        {error ? <div className="memo-error">{error}</div> : null}
        <ConfirmDialog
          open={Boolean(removing)}
          title="删除这条便签？"
          description="删除后无法恢复。"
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
          <StickyNote size={15} /> 便签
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
          <strong>还没有便签</strong>
          <p>随手记一句话、一个想法或待办，自动保存在本机。</p>
          <button type="button" className="memo-new primary" onClick={() => void create()}>
            <Plus size={14} /> 新建便签
          </button>
        </div>
      ) : null}
      {!loading && memos.length > 0 && filtered.length === 0 ? (
        <p className="memo-placeholder">没有匹配的便签，换个关键词试试。</p>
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
              <strong>{memo.title.trim() || '无标题便签'}</strong>
              {memo.pinned ? <Pin size={12} /> : null}
            </span>
            <span className="memo-card-preview">{previewOf(memo)}</span>
            <span className="memo-card-foot">
              <span>{formatWhen(memo.updatedAt)}</span>
              {memo.content ? <span>{memo.content.length} 字</span> : null}
            </span>
          </button>
        ))}
      </div>
      {error ? <div className="memo-error">{error}</div> : null}
      <ConfirmDialog
        open={Boolean(removing)}
        title="删除这条便签？"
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
