import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import {
  FolderArchive, Globe2, House, ListChecks, MessageSquare, Pencil, Pin, Plus, Search, Settings, StickyNote, Timer, Wrench
} from 'lucide-react';
import type { AgendaItem, Bookmark, CompanionViewId, HistoryEntry, MemoItem, WhiteboardMeta } from '../../../shared/types';
import { COMPANION_ACTION_DEFS, type CompanionActionId } from '../../../shared/companionActions';
import { buildObjectLink } from '../../../shared/objectLinks';
import { memoPreviewText } from '../lib/memoMarkdown';

export type PaletteAction = CompanionActionId;

interface PaletteView {
  id: CompanionViewId;
  label: string;
}

interface Props {
  open: boolean;
  pinned: boolean;
  views: PaletteView[];
  onClose: () => void;
  onView: (view: CompanionViewId) => void;
  onAction: (action: PaletteAction) => void;
  onMemo: (id: number) => void;
  onAgenda: (item: AgendaItem) => void;
  onUrl: (url: string) => void;
  onWhiteboard: (id: string) => void;
}

interface PaletteItem {
  key: string;
  group: string;
  label: string;
  hint: string;
  icon: ComponentType<{ size?: number }>;
  run: () => void;
}

const VIEW_ICONS: Record<CompanionViewId, ComponentType<{ size?: number }>> = {
  chat: MessageSquare,
  web: Globe2,
  tasks: ListChecks,
  memo: StickyNote,
  whiteboard: Pencil,
  transfer: FolderArchive,
  toolbox: Wrench
};

/** 随身窗口的快捷命令面板（Ctrl+K）：切视图、新建、搜索笔记/任务，一处完成。 */
export function CompanionCommandPalette({
  open, pinned, views, onClose, onView, onAction, onMemo, onAgenda, onUrl, onWhiteboard
}: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [memos, setMemos] = useState<MemoItem[]>([]);
  const [agenda, setAgenda] = useState<AgendaItem[]>([]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [whiteboards, setWhiteboards] = useState<WhiteboardMeta[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    let alive = true;
    void Promise.all([
      window.bsub.memoList?.(),
      window.bsub.agendaList?.(),
      window.bsub.listBookmarks?.(),
      window.bsub.listBrowseHistory?.('', 40),
      window.bsub.whiteboardList?.()
    ]).then(([memoRes, agendaRes, bookmarkRes, historyRes, whiteboardRes]) => {
      if (!alive) return;
      if (memoRes?.ok) setMemos(memoRes.data);
      if (agendaRes?.ok) setAgenda(agendaRes.data);
      if (bookmarkRes?.ok) setBookmarks(bookmarkRes.data);
      if (historyRes?.ok) setHistory(historyRes.data);
      if (whiteboardRes?.ok) setWhiteboards(whiteboardRes.data);
    });
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const needle = query.trim().toLowerCase();
    const list: PaletteItem[] = [];
    const matches = (text: string) => !needle || text.toLowerCase().includes(needle);
    views.forEach((view, index) => {
      if (!matches(view.label + ' 视图')) return;
      list.push({
        key: 'view-' + view.id,
        group: '切换视图',
        label: view.label,
        hint: `Alt+${index + 1}`,
        icon: VIEW_ICONS[view.id] || MessageSquare,
        run: () => onView(view.id)
      });
    });
    const ACTION_ICONS: Record<PaletteAction, ComponentType<{ size?: number }>> = {
      'new-note': Plus,
      'new-task': ListChecks,
      'new-countdown': Timer,
      'new-chat': MessageSquare,
      'toggle-pin': Pin,
      'open-settings': Settings,
      'main-window': House
    };
    COMPANION_ACTION_DEFS.forEach((action) => {
      const label = action.label(pinned);
      if (!matches(label + ' ' + action.hint + ' ' + action.keywords.join(' '))) return;
      list.push({
        key: 'action-' + action.id,
        group: '快捷操作',
        label,
        hint: action.hint,
        icon: ACTION_ICONS[action.id],
        run: () => onAction(action.id)
      });
    });
    if (needle) {
      const noteHits = memos
        .filter((memo) => (memo.title + ' ' + memo.content).toLowerCase().includes(needle))
        .slice(0, 6);
      noteHits.forEach((memo) => {
        list.push({
          key: buildObjectLink('memo', memo.id),
          group: '笔记',
          label: memo.title.trim() || '未命名笔记',
          hint: memoPreviewText(memo.content) || '空白笔记',
          icon: StickyNote,
          run: () => onMemo(memo.id)
        });
      });
      const agendaHits = agenda
        .filter((item) => (item.title + ' ' + (item.group || '') + ' ' + (item.tags || []).join(' ')).toLowerCase().includes(needle))
        .slice(0, 6);
      agendaHits.forEach((item) => {
        list.push({
          key: buildObjectLink('agenda', item.id),
          group: '任务与倒计时',
          label: item.title || (item.kind === 'task' ? '未命名任务' : '未命名倒计时'),
          hint: (item.kind === 'task' ? '任务' : '倒计时') + (item.done ? ' · 已完成' : '') + (item.group ? ' · @' + item.group : ''),
          icon: item.kind === 'task' ? ListChecks : Timer,
          run: () => onAgenda(item)
        });
      });
      const boardHits = whiteboards
        .filter((board) => (board.name || '').toLowerCase().includes(needle))
        .slice(0, 6);
      boardHits.forEach((board) => {
        list.push({
          key: buildObjectLink('whiteboard', board.id),
          group: '白板',
          label: board.name || '未命名白板',
          hint: '白板 · 打开画布',
          icon: Pencil,
          run: () => onWhiteboard(board.id)
        });
      });
      const seenUrls = new Set<string>();
      const urlHits = [
        ...bookmarks.map((item) => ({ url: item.url, title: item.title, source: '书签' })),
        ...history.map((item) => ({ url: item.url, title: item.title, source: '历史' }))
      ].filter((item) => {
        if (!item.url || seenUrls.has(item.url)) return false;
        if (!(item.title + ' ' + item.url).toLowerCase().includes(needle)) return false;
        seenUrls.add(item.url);
        return true;
      }).slice(0, 8);
      urlHits.forEach((item) => {
        list.push({
          key: buildObjectLink('web', item.url),
          group: '书签与历史',
          label: item.title || item.url,
          hint: item.source + ' · ' + item.url,
          icon: Globe2,
          run: () => onUrl(item.url)
        });
      });
    }
    return list;
  }, [agenda, bookmarks, history, memos, onAction, onAgenda, onMemo, onUrl, onView, onWhiteboard, pinned, query, views, whiteboards]);

  useEffect(() => {
    if (active >= items.length) setActive(items.length ? items.length - 1 : 0);
  }, [active, items.length]);

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('.companion-palette-item.is-active');
    node?.scrollIntoView({ block: 'nearest' });
  }, [active, items.length]);

  if (!open) return null;

  const run = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  let lastGroup = '';
  return (
    <div className="companion-palette-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="companion-palette"
        role="dialog"
        aria-modal="true"
        aria-label="快捷命令"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="companion-palette-search">
          <Search size={15} />
          <input
            ref={inputRef}
            value={query}
            placeholder="搜索视图、命令、笔记、任务、白板、书签…"
            aria-label="搜索命令"
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((value) => Math.min(items.length - 1, value + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((value) => Math.max(0, value - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                run(items[active]);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              }
            }}
          />
          <kbd>Ctrl K</kbd>
        </div>
        <div className="companion-palette-list" ref={listRef}>
          {items.length === 0 ? (
            <div className="companion-palette-empty">没有匹配的命令或内容</div>
          ) : items.map((item, index) => {
            const Icon = item.icon;
            const heading = item.group !== lastGroup ? item.group : '';
            lastGroup = item.group;
            return (
              <div key={item.key}>
                {heading ? <div className="companion-palette-group">{heading}</div> : null}
                <button
                  type="button"
                  className={'companion-palette-item' + (index === active ? ' is-active' : '')}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => run(item)}
                >
                  <span className="companion-palette-icon"><Icon size={14} /></span>
                  <span className="companion-palette-copy">
                    <strong>{item.label}</strong>
                    <small>{item.hint}</small>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        <div className="companion-palette-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 执行</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  );
}
