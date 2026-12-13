import {
  useEffect,
  useRef,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode
} from 'react';
import {
  ChevronDown,
  ChevronUp,
  File as FileIcon,
  FileText,
  Folder,
  GripVertical,
  Image as ImageIcon,
  MoreHorizontal,
  Star
} from 'lucide-react';
import type { TransferItem, TransferKind } from '../../../shared/transfer';
import { formatSize, formatTime } from '../lib/transferFormat';

/** 中转站列表与本机文件浏览共用的一行数据。 */
export interface TransferEntryView {
  key: string;
  name: string;
  kind: TransferKind;
  size: number;
  modifiedAt: number;
  isImage: boolean;
  thumb?: string;
  /** 中转站条目（station 视图有值） */
  item?: TransferItem;
  /** 本机路径（browse 视图有值） */
  path?: string;
}

export type TransferSortKey = 'manual' | 'name' | 'modifiedAt' | 'size';
export type TransferSortDir = 'asc' | 'desc';
export type TransferLayout = 'grid' | 'list';

/** 文件夹永远排在文件前面，再按当前列排序。 */
export function sortTransferEntries(
  entries: TransferEntryView[],
  key: TransferSortKey,
  dir: TransferSortDir
): TransferEntryView[] {
  const factor = dir === 'desc' ? -1 : 1;
  if (key === 'manual') return [...entries];
  return [...entries].sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === 'folder' ? -1 : 1;
    let order = 0;
    if (key === 'name') order = left.name.localeCompare(right.name, 'zh-CN', { numeric: true });
    else if (key === 'size') order = left.size - right.size;
    else order = left.modifiedAt - right.modifiedAt;
    if (order === 0) order = left.name.localeCompare(right.name, 'zh-CN', { numeric: true });
    return order * factor;
  });
}

function EntryIcon({ entry }: { entry: TransferEntryView }) {
  if (entry.kind === 'folder') return <Folder size={18} />;
  if (entry.isImage) return <ImageIcon size={18} />;
  if (/\.(txt|md|json|srt|ass|csv|log)$/i.test(entry.name)) return <FileText size={18} />;
  return <FileIcon size={18} />;
}

function TypeLabel({ entry }: { entry: TransferEntryView }) {
  if (entry.kind === 'folder') return <>文件夹</>;
  const ext = entry.name.includes('.') ? entry.name.split('.').pop() || '' : '';
  return <>{ext ? ext.toUpperCase() + ' 文件' : '文件'}</>;
}

function NameField({
  entry,
  favorite,
  renaming,
  value,
  onChange,
  onCommit,
  onCancel
}: {
  entry: TransferEntryView;
  favorite?: boolean;
  renaming: boolean;
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!renaming) return;
    const timer = window.setTimeout(() => {
      ref.current?.focus();
      ref.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [renaming]);
  if (!renaming) {
    return (
      <span className="transfer-file-namecell">
        <span className="transfer-file-name" title={entry.name}>{entry.name}</span>
        {favorite ? (
          <span className="transfer-favorite-mark" title="已收藏">
            <Star size={10} fill="currentColor" />
          </span>
        ) : null}
      </span>
    );
  }
  return (
    <input
      ref={ref}
      className="transfer-rename-input"
      value={value}
      aria-label="重命名"
      onChange={(event) => onChange(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onBlur={onCommit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          onCommit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    />
  );
}

export function TransferFiles({
  entries,
  layout,
  sortKey,
  sortDir,
  onSort,
  selectedKeys,
  onSelect,
  renamingKey,
  renameValue,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  onOpen,
  onMenu,
    onDragStart,
    onReorderStart,
    onReorderEnd,
    onReorder,
    onMoveInto,
    reorderable = false,
    reorderKey = null,
    empty
}: {
  entries: TransferEntryView[];
  layout: TransferLayout;
  sortKey: TransferSortKey;
  sortDir: TransferSortDir;
  onSort: (key: TransferSortKey) => void;
  selectedKeys: string[];
  onSelect: (entry: TransferEntryView, event: ReactMouseEvent) => void;
  renamingKey: string | null;
  renameValue: string;
  onRenameChange: (value: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onOpen: (entry: TransferEntryView) => void;
  onMenu: (entry: TransferEntryView | null, x: number, y: number) => void;
    onDragStart: (entry: TransferEntryView, event: ReactDragEvent) => void;
    onReorderStart?: (entry: TransferEntryView) => void;
    onReorderEnd?: () => void;
    onReorder?: (draggedKey: string, targetKey: string, after: boolean) => void;
    onMoveInto?: (draggedKey: string, targetKey: string) => void;
    reorderable?: boolean;
    reorderKey?: string | null;
    empty: ReactNode;
}) {
  const sorted = sortTransferEntries(entries, sortKey, sortDir);
  if (!sorted.length) return <div className="transfer-files-empty">{empty}</div>;

  const sortButton = (key: TransferSortKey, label: string) => (
    <button
      type="button"
      className={'transfer-sort' + (sortKey === key ? ' is-active' : '')}
      onClick={() => onSort(key)}
      title={'按' + label + '排序'}
    >
      {label}
      {sortKey === key ? (
        sortDir === 'asc' ? <ChevronUp size={11} /> : <ChevronDown size={11} />
      ) : null}
    </button>
  );
  const reorderProps = (entry: TransferEntryView) => {
    if (!reorderable) return {};
    return {
        onDragOver: (event: ReactDragEvent) => {
          if (!reorderKey && !Array.from(event.dataTransfer.types).includes('application/x-shizi-transfer-reorder')) {
            return;
          }
          event.preventDefault();
        },
        onDrop: (event: ReactDragEvent) => {
          const droppedKey =
            reorderKey ||
            event.dataTransfer.getData('application/x-shizi-transfer-reorder');
          if (!droppedKey || droppedKey === entry.key) return;
          if (entry.kind === 'folder' && onMoveInto) {
            event.preventDefault();
            event.stopPropagation();
            onMoveInto(droppedKey, entry.key);
            return;
          }
          event.preventDefault();
          event.stopPropagation();
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const after =
          layout === 'grid'
            ? event.clientX > rect.left + rect.width / 2
            : event.clientY > rect.top + rect.height / 2;
          onReorder?.(droppedKey, entry.key, after);
      }
    };
  };
  const reorderHandle = (entry: TransferEntryView) => (
    <span
      className="transfer-reorder-handle"
      title="拖动调整顺序"
      aria-label="拖动调整顺序"
      role="button"
      tabIndex={-1}
      draggable
      onDragStart={(event) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-shizi-transfer-reorder', entry.key);
        onReorderStart?.(entry);
      }}
      onDragEnd={() => onReorderEnd?.()}
      onClick={(event) => event.stopPropagation()}
    >
      <GripVertical size={13} />
    </span>
  );

  if (layout === 'grid') {
    return (
      <div
        className="transfer-files is-grid"
        onContextMenu={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            onMenu(null, event.clientX, event.clientY);
          }
        }}
      >
        {sorted.map((entry) => (
          <div
            key={entry.key}
            className={'transfer-file-card' + (selectedKeys.includes(entry.key) ? ' is-selected' : '')}
            title={entry.name}
              draggable
              onDragStart={(event) => {
                if (reorderable && !event.altKey) {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-shizi-transfer-reorder', entry.key);
                  onReorderStart?.(entry);
                  return;
                }
                onDragStart(entry, event);
              }}
              {...reorderProps(entry)}
            onClick={(event) => onSelect(entry, event)}
            onDoubleClick={() => onOpen(entry)}
            onContextMenu={(event) => {
              event.preventDefault();
              onSelect(entry, event);
              onMenu(entry, event.clientX, event.clientY);
            }}
            >
              {reorderable ? reorderHandle(entry) : null}
              <div className="transfer-file-thumb">
              {entry.thumb ? (
                <img src={entry.thumb} alt="" loading="lazy" draggable={false} />
              ) : (
                <EntryIcon entry={entry} />
              )}
            </div>
            <div className="transfer-file-copy">
              <NameField
                entry={entry}
                favorite={entry.item?.favorite}
                renaming={renamingKey === entry.key}
                value={renameValue}
                onChange={onRenameChange}
                onCommit={onRenameCommit}
                onCancel={onRenameCancel}
              />
              <span className="transfer-file-meta">
                {entry.kind === 'folder' ? '文件夹' : formatSize(entry.size)}
                {entry.kind === 'file' && entry.modifiedAt
                  ? ' · ' + formatTime(entry.modifiedAt)
                  : ''}
              </span>
              {entry.item?.tags?.length ? (
                <span className="transfer-tag-row">
                  {entry.item.tags.slice(0, 2).map((tag) => (
                    <span className="transfer-tag" key={tag}>{tag}</span>
                  ))}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              className="transfer-file-more"
              aria-label="更多操作"
              title="更多操作"
              onClick={(event) => {
                event.stopPropagation();
                onSelect(entry, event);
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu(entry, rect.right, rect.bottom);
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="transfer-files is-list">
      <div className="transfer-file-head">
          <span className="transfer-file-lead" aria-hidden />
          {sortButton('manual', '手动')}
          {sortButton('name', '名称')}
        <span className="transfer-file-type">类型</span>
        {sortButton('size', '大小')}
        {sortButton('modifiedAt', '时间')}
        <span className="transfer-file-actions" aria-hidden />
      </div>
      <div
        className="transfer-file-rows"
        onContextMenu={(event) => {
          if (event.target === event.currentTarget) {
            event.preventDefault();
            onMenu(null, event.clientX, event.clientY);
          }
        }}
      >
        {sorted.map((entry) => (
          <div
            key={entry.key}
            className={'transfer-file-row' +
              (selectedKeys.includes(entry.key) ? ' is-selected' : '') +
              (entry.kind === 'folder' ? ' is-folder' : '')}
            title={entry.path || entry.name}
              draggable
              onDragStart={(event) => {
                if (reorderable && !event.altKey) {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-shizi-transfer-reorder', entry.key);
                  onReorderStart?.(entry);
                  return;
                }
                onDragStart(entry, event);
              }}
              {...reorderProps(entry)}
            onClick={(event) => onSelect(entry, event)}
            onDoubleClick={() => onOpen(entry)}
            onContextMenu={(event) => {
              event.preventDefault();
              onSelect(entry, event);
              onMenu(entry, event.clientX, event.clientY);
            }}
            >
              {reorderable ? reorderHandle(entry) : null}
              <span className="transfer-file-icon">
              {entry.thumb ? <img src={entry.thumb} alt="" loading="lazy" draggable={false} /> : <EntryIcon entry={entry} />}
            </span>
            <NameField
              entry={entry}
              favorite={entry.item?.favorite}
              renaming={renamingKey === entry.key}
              value={renameValue}
              onChange={onRenameChange}
              onCommit={onRenameCommit}
              onCancel={onRenameCancel}
            />
            <span className="transfer-file-type"><TypeLabel entry={entry} /></span>
            <span className="transfer-file-size">{entry.kind === 'folder' ? '—' : formatSize(entry.size)}</span>
            <span className="transfer-file-time">{formatTime(entry.modifiedAt)}</span>
            <button
              type="button"
              className="transfer-file-more"
              aria-label="更多操作"
              title="更多操作"
              onClick={(event) => {
                event.stopPropagation();
                onSelect(entry, event);
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu(entry, rect.right, rect.bottom);
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
