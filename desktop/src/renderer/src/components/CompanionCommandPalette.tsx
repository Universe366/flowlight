import { useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import {
  FolderArchive, Globe2, House, ListChecks, MessageSquare, Pencil, Pin, Plus, Search, Settings, StickyNote, Timer, Wrench
} from 'lucide-react';
import type { AgendaItem, CompanionViewId, MemoItem } from '../../../shared/types';
import { memoPreviewText } from '../lib/memoMarkdown';

export type PaletteAction = 'new-note' | 'new-task' | 'new-countdown' | 'new-chat' | 'main-window' | 'toggle-pin' | 'open-settings';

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
  open, pinned, views, onClose, onView, onAction, onMemo, onAgenda
}: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [memos, setMemos] = useState<MemoItem[]>([]);
  const [agenda, setAgenda] = useState<AgendaItem[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    let alive = true;
    void Promise.all([window.bsub.memoList?.(), window.bsub.agendaList?.()]).then(([memoRes, agendaRes]) => {
      if (!alive) return;
      if (memoRes?.ok) setMemos(memoRes.data);
      if (agendaRes?.ok) setAgenda(agendaRes.data);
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
    const actions: Array<{ id: PaletteAction; label: string; hint: string; icon: ComponentType<{ size?: number }> }> = [
      { id: 'new-note', label: '新建笔记', hint: '打开一篇空白笔记', icon: Plus },
      { id: 'new-task', label: '新建任务', hint: '安排一个时间段', icon: ListChecks },
      { id: 'new-countdown', label: '新建倒计时', hint: '到点提醒', icon: Timer },
      { id: 'new-chat', label: '新建对话', hint: '开始一段新的随身对话', icon: MessageSquare },
      { id: 'toggle-pin', label: pinned ? '取消窗口置顶' : '窗口置顶', hint: '让随身窗口总在最前', icon: Pin },
      { id: 'open-settings', label: '打开设置', hint: '完整设置中心', icon: Settings },
      { id: 'main-window', label: '打开主窗口', hint: '资料库 / 设置 / 插件', icon: House }
    ];
    actions.forEach((action) => {
      if (!matches(action.label + ' ' + action.hint)) return;
      list.push({
        key: 'action-' + action.id,
        group: '快捷操作',
        label: action.label,
        hint: action.hint,
        icon: action.icon,
        run: () => onAction(action.id)
      });
    });
    if (needle) {
      const noteHits = memos
        .filter((memo) => (memo.title + ' ' + memo.content).toLowerCase().includes(needle))
        .slice(0, 6);
      noteHits.forEach((memo) => {
        list.push({
          key: 'memo-' + memo.id,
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
          key: 'agenda-' + item.id,
          group: '任务与倒计时',
          label: item.title || (item.kind === 'task' ? '未命名任务' : '未命名倒计时'),
          hint: (item.kind === 'task' ? '任务' : '倒计时') + (item.done ? ' · 已完成' : '') + (item.group ? ' · @' + item.group : ''),
          icon: item.kind === 'task' ? ListChecks : Timer,
          run: () => onAgenda(item)
        });
      });
    }
    return list;
  }, [agenda, memos, onAction, onAgenda, onMemo, onView, pinned, query, views]);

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
            placeholder="搜索视图、命令、笔记、任务…"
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
