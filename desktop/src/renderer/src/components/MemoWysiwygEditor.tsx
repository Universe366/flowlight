import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import katex from 'katex';
import { ArrowDown, ArrowUp, Paperclip, Plus, Trash2 } from 'lucide-react';
import type {
  MemoBlock, MemoCodeBlock, MemoColumnsBlock, MemoDiagramBlock, MemoFormulaBlock,
  MemoTableBlock, MemoTextBlock, MemoTextBlockType
} from '../lib/memoBlocks';
import {
  blockToolbarValue, convertTextBlock, findMemoBlock, isMemoTextBlock, newMemoBlockId, newTextBlock,
  memoBlocksOutline, parseMemoBlocks, serializeMemoBlocks, updateMemoBlockDeep
} from '../lib/memoBlocks';
import type { MemoOutlineItem } from '../lib/memoBlocks';
import { escapeInlineHtml, inlineHtmlToMarkdown, inlineMarkdownToHtml } from '../lib/memoInline';
import { MemoDiagram } from './MemoDiagram';

export interface MemoWysiwygHandle {
  focus(): void;
  focusEnd(): void;
  focusBlock(id: string): void;
  saveSelection(): void;
  getSelectedText(): string;
  applyFormat(kind: 'bold' | 'italic' | 'highlight' | 'strike' | 'code'): void;
  setBlockType(type: MemoTextBlockType): void;
  insertLink(text: string, url: string): void;
  insertFormula(latex: string, display: boolean): void;
  insertImage(url: string, alt: string): void;
  insertFile(url: string, name: string): void;
  insertMarkdown(markdown: string): void;
  insertTable(): void;
  insertColumns(): void;
  insertDiagram(source?: string): void;
  getActiveDiagram(): { id: string; source: string } | null;
  updateDiagram(id: string, source: string): void;
  replaceSelection(text: string): void;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSelectedTextChange?: (text: string) => void;
  onActiveBlockChange?: (kind: MemoTextBlockType | '') => void;
  onOutlineChange?: (outline: MemoOutlineItem[]) => void;
  onOpenNote?: (title: string) => void;
  onEditDiagram?: (blockId: string, source: string) => void;
}

interface BlockContext {
  activeId: string | null;
  setActiveId: (id: string) => void;
  rootRef: RefObject<HTMLDivElement | null>;
  onEditDiagram?: (blockId: string, source: string) => void;
}

function currentRangeIn(el: HTMLElement): Range | null {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  return el.contains(range.startContainer) && el.contains(range.endContainer) ? range : null;
}

function setCaret(el: HTMLElement, pos: 'start' | 'end'): void {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(pos === 'start');
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

function focusBlockInDom(root: HTMLDivElement | null, id: string, pos: 'start' | 'end' = 'start'): boolean {
  if (!root) return false;
  const wrapper = root.querySelector<HTMLElement>(`[data-block-id="${id}"]`);
  if (!wrapper) return false;
  wrapper.scrollIntoView?.({ block: 'nearest' });
  const editable = wrapper.matches('.memo-editable') ? wrapper : wrapper.querySelector<HTMLElement>('.memo-editable');
  if (editable) {
    editable.focus();
    setCaret(editable, pos);
    return true;
  }
  const input = wrapper.querySelector<HTMLTextAreaElement>('.memo-code-input, .memo-formula-input, .memo-diagram-input');
  if (input) {
    input.focus();
    const at = pos === 'start' ? 0 : input.value.length;
    input.setSelectionRange(at, at);
    return true;
  }
  const first = wrapper.querySelector<HTMLElement>('.memo-table-cell .memo-editable, .memo-columns-wysiwyg .memo-editable');
  if (first) {
    first.focus();
    setCaret(first, pos);
    return true;
  }
  return false;
}

function deferFocus(root: RefObject<HTMLDivElement | null>, id: string, pos: 'start' | 'end' = 'start'): void {
  // 不用 requestAnimationFrame：随身窗口在后台/被遮挡时 rAF 会被节流，导致回车后焦点不跟随。
  const attempt = (left: number) => {
    if (focusBlockInDom(root.current, id, pos)) return;
    if (left > 0) window.setTimeout(() => attempt(left - 1), 24);
  };
  window.setTimeout(() => attempt(5), 0);
}

function splitEditableAtCaret(el: HTMLElement): { before: string; after: string } | null {
  const range = currentRangeIn(el);
  if (!range) return null;
  const beforeRange = document.createRange();
  beforeRange.selectNodeContents(el);
  beforeRange.setEnd(range.startContainer, range.startOffset);
  const afterRange = document.createRange();
  afterRange.selectNodeContents(el);
  afterRange.setStart(range.endContainer, range.endOffset);
  const beforeHolder = document.createElement('div');
  beforeHolder.appendChild(beforeRange.cloneContents());
  const afterHolder = document.createElement('div');
  afterHolder.appendChild(afterRange.cloneContents());
  return {
    before: inlineHtmlToMarkdown(beforeHolder.innerHTML),
    after: inlineHtmlToMarkdown(afterHolder.innerHTML)
  };
}

function caretAtStart(el: HTMLElement): boolean {
  const range = currentRangeIn(el);
  if (!range || !range.collapsed) return false;
  const probe = document.createRange();
  probe.selectNodeContents(el);
  probe.setEnd(range.startContainer, range.startOffset);
  if (probe.toString().length > 0) return false;
  const holder = document.createElement('div');
  holder.appendChild(probe.cloneContents());
  return !holder.querySelector('img, .math-inline, .math-block-inline, .md-file, br');
}

interface InlineEditableProps {
  text: string;
  onChange: (text: string) => void;
  placeholder?: string;
  className?: string;
  onFocus?: () => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onBlur?: () => void;
}

/** contenteditable 行内编辑：DOM 与 Markdown 双向转换；聚焦时不重置 innerHTML，避免光标跳动。 */
function InlineEditable({ text, onChange, placeholder, className, onFocus, onKeyDown, onBlur }: InlineEditableProps) {
  const [html, setHtml] = useState(() => inlineMarkdownToHtml(text));
  const ref = useRef<HTMLDivElement | null>(null);
  const lastText = useRef(text);

  useEffect(() => {
    if (text === lastText.current) return;
    lastText.current = text;
    if (document.activeElement !== ref.current) setHtml(inlineMarkdownToHtml(text));
  }, [text]);

  return (
    <div
      ref={ref}
      className={'memo-editable' + (className ? ' ' + className : '')}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      data-placeholder={placeholder}
      dangerouslySetInnerHTML={{ __html: html || '' }}
      onFocus={onFocus}
      onInput={(event) => {
        const next = inlineHtmlToMarkdown((event.currentTarget as HTMLDivElement).innerHTML);
        lastText.current = next;
        onChange(next);
      }}
      onKeyDown={onKeyDown}
      onBlur={() => {
        const el = ref.current;
        if (el) {
          const md = inlineHtmlToMarkdown(el.innerHTML);
          lastText.current = md;
          setHtml(inlineMarkdownToHtml(md));
        }
        onBlur?.();
      }}
    />
  );
}

function CodeBlock({ block, onChange, onFocus }: { block: MemoCodeBlock; onChange: (patch: Partial<MemoCodeBlock>) => void; onFocus: () => void }) {
  const lines = block.text ? block.text.split('\n').length : 1;
  return (
    <div className="memo-code-block-wysiwyg">
      <div className="memo-code-head">
        <input
          className="memo-code-lang"
          value={block.lang}
          placeholder="语言（js / python…）"
          aria-label="代码块语言"
          onFocus={onFocus}
          onChange={(event) => onChange({ lang: event.target.value.replace(/\s+/g, '').slice(0, 20) })}
        />
        <span className="memo-code-tip">Tab 缩进 2 格</span>
      </div>
      <textarea
        className="memo-code-input"
        value={block.text}
        rows={Math.max(3, Math.min(18, lines))}
        spellCheck={false}
        onFocus={onFocus}
        onChange={(event) => onChange({ text: event.target.value })}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          event.preventDefault();
          const el = event.currentTarget;
          const start = el.selectionStart;
          const end = el.selectionEnd;
          onChange({ text: block.text.slice(0, start) + '  ' + block.text.slice(end) });
          window.requestAnimationFrame(() => el.setSelectionRange(start + 2, start + 2));
        }}
      />
    </div>
  );
}

function FormulaBlock({ block, onChange, onFocus }: { block: MemoFormulaBlock; onChange: (latex: string) => void; onFocus: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(block.latex);
  useEffect(() => {
    if (!editing) setDraft(block.latex);
  }, [block.latex, editing]);
  const html = useMemo(
    () => katex.renderToString(block.latex || '\\text{（空公式）}', { displayMode: true, throwOnError: false, strict: 'ignore' }),
    [block.latex]
  );
  return (
    <div className="memo-formula-block" onFocus={onFocus}>
      {editing ? (
        <div className="memo-block-editor">
          <textarea
            className="memo-formula-input memo-formula-textarea"
            value={draft}
            rows={3}
            placeholder="例如 E = mc^2"
            spellCheck={false}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="memo-block-editor-actions">
            <button type="button" onClick={() => { onChange(draft); setEditing(false); }}>完成</button>
            <button type="button" onClick={() => { setDraft(block.latex); setEditing(false); }}>取消</button>
          </div>
        </div>
      ) : (
        <>
          <div className="memo-formula-render" dangerouslySetInnerHTML={{ __html: html }} />
          <button type="button" className="memo-block-edit" onMouseDown={(event) => event.preventDefault()} onClick={() => setEditing(true)}>编辑公式</button>
        </>
      )}
    </div>
  );
}

function DiagramBlock({ block, onEdit, onFocus }: { block: MemoDiagramBlock; onEdit: () => void; onFocus: () => void }) {
  return (
    <div className="memo-diagram-block" onFocus={onFocus}>
      <MemoDiagram source={block.source} />
      <button type="button" className="memo-block-edit" onMouseDown={(event) => event.preventDefault()} onClick={onEdit}>编辑图表</button>
    </div>
  );
}

function TableBlock({ block, onChange, onFocus }: { block: MemoTableBlock; onChange: (patch: Partial<MemoTableBlock>) => void; onFocus: () => void }) {
  const setCell = (row: number, col: number, text: string) => {
    if (row < 0) {
      const header = block.header.map((cell, index) => (index === col ? text : cell));
      onChange({ header });
      return;
    }
    const rows = block.rows.map((cells, rowIndex) =>
      rowIndex === row ? block.header.map((_, index) => (index === col ? text : cells[index] || '')) : cells
    );
    onChange({ rows });
  };
  return (
    <div className="memo-table-block">
      <div className="memo-table-wrap">
        <table>
          <thead>
            <tr>
              {block.header.map((cell, col) => (
                <th key={col}>
                  <InlineEditable
                    className="memo-table-cell"
                    text={cell}
                    placeholder="表头"
                    onFocus={onFocus}
                    onChange={(text) => setCell(-1, col, text)}
                    onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {block.header.map((_, col) => (
                  <td key={col}>
                    <InlineEditable
                      className="memo-table-cell"
                      text={row[col] || ''}
                      placeholder="…"
                      onFocus={onFocus}
                      onChange={(text) => setCell(rowIndex, col, text)}
                      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="memo-table-actions">
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onChange({ rows: [...block.rows, block.header.map(() => '')] })}>＋ 行</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onChange({ header: [...block.header, '新列'], rows: block.rows.map((row) => [...row, '']) })}>＋ 列</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onChange({ rows: block.rows.slice(0, -1) })} disabled={!block.rows.length}>－ 行</button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => onChange({ header: block.header.slice(0, -1), rows: block.rows.map((row) => row.slice(0, -1)) })} disabled={block.header.length <= 1}>－ 列</button>
      </div>
    </div>
  );
}

function ColumnsBlock({ block, onChange, ctx }: { block: MemoColumnsBlock; onChange: (columns: string[]) => void; ctx: BlockContext }) {
  const [columns, setColumns] = useState(() =>
    block.columns.map((column, columnIndex) => ({
      key: newMemoBlockId(),
      blocks: parseMemoBlocks(column, `${block.id}-c${columnIndex}`)
    }))
  );
  const lastEmit = useRef(block.columns);
  useEffect(() => {
    if (block.columns === lastEmit.current) return;
    if (JSON.stringify(block.columns) === JSON.stringify(lastEmit.current)) return;
    lastEmit.current = block.columns;
    setColumns(block.columns.map((column, columnIndex) => ({
      key: newMemoBlockId(),
      blocks: parseMemoBlocks(column, `${block.id}-c${columnIndex}`)
    })));
  }, [block.columns]);
  const updateColumn = (columnIndex: number, nextBlocks: MemoBlock[]) => {
    setColumns((current) => {
      const next = current.map((column, index) =>
        index === columnIndex ? { ...column, blocks: nextBlocks } : column
      );
      const markdown = next.map((column) => serializeMemoBlocks(column.blocks));
      lastEmit.current = markdown;
      onChange(markdown);
      return next;
    });
  };
  return (
    <div className="memo-columns-wysiwyg">
      {columns.map((column, columnIndex) => (
        <div className="memo-column-wysiwyg" key={column.key}>
          <BlockList
            blocks={column.blocks}
            onChange={(next) => updateColumn(columnIndex, next)}
            activeId={ctx.activeId}
            setActiveId={ctx.setActiveId}
            rootRef={ctx.rootRef}
            onEditDiagram={ctx.onEditDiagram}
          />
        </div>
      ))}
    </div>
  );
}

interface BlockListProps extends BlockContext {
  blocks: MemoBlock[];
  onChange: (blocks: MemoBlock[]) => void;
}

function BlockList({ blocks, onChange, activeId, setActiveId, rootRef, onEditDiagram }: BlockListProps) {
  const ctx: BlockContext = { activeId, setActiveId, rootRef, onEditDiagram };
  const patchAt = (index: number, block: MemoBlock, patch: Partial<MemoBlock>) =>
    onChange(blocks.map((current, i) => (i === index ? ({ ...block, ...patch } as MemoBlock) : current)));
  const removeAt = (index: number) => {
    if (blocks.length <= 1) {
      const empty = newTextBlock('paragraph');
      onChange([empty]);
      deferFocus(rootRef, empty.id, 'start');
      return;
    }
    const rest = blocks.filter((_, i) => i !== index);
    const neighbor = rest[Math.min(index, rest.length - 1)];
    onChange(rest);
    deferFocus(rootRef, neighbor.id, 'end');
  };
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>, block: MemoTextBlock, index: number) => {
    if (event.nativeEvent.isComposing) return;
    const el = event.currentTarget;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const split = splitEditableAtCaret(el);
      if (!split) return;
      const before = split.before;
      const after = split.after;
      const nextType: MemoTextBlockType =
        block.type === 'heading' || block.type === 'paragraph' ? 'paragraph' : block.type === 'task' ? 'task' : block.type;
      let created: MemoBlock;
      if (nextType === 'task') created = { id: newMemoBlockId(), type: 'task', checked: false, text: after };
      else if (nextType === 'bullet' || nextType === 'ordered' || nextType === 'quote') created = { id: newMemoBlockId(), type: nextType, text: after };
      else created = { id: newMemoBlockId(), type: 'paragraph', text: after };
      const updatedCurrent = { ...block, text: before } as MemoBlock;
      const next = [...blocks.slice(0, index), updatedCurrent, created, ...blocks.slice(index + 1)];
      onChange(next);
      deferFocus(rootRef, created.id, 'start');
      return;
    }
    if (event.key === 'Backspace') {
      if (block.text !== '' && !caretAtStart(el)) return;
      event.preventDefault();
      if (block.text === '') {
        removeAt(index);
        return;
      }
      if (index === 0) {
        if (block.type !== 'paragraph') {
          const plain = { ...block, type: 'paragraph', text: '' } as MemoBlock;
          const next = [plain, ...blocks.slice(1)];
          onChange(next);
          deferFocus(rootRef, block.id, 'start');
        }
        return;
      }
      const previous = blocks[index - 1];
      if (previous && isMemoTextBlock(previous)) {
        const merged: MemoTextBlock = { ...previous, text: previous.text + block.text };
        const next = [...blocks.slice(0, index - 1), merged, ...blocks.slice(index + 1)];
        onChange(next);
        deferFocus(rootRef, previous.id, 'end');
      } else {
        removeAt(index);
      }
      return;
    }
  };

  const renderContent = (block: MemoBlock, index: number) => {
    if (isMemoTextBlock(block)) {
      const marker =
        block.type === 'bullet' ? (
          <span className="memo-block-marker" aria-hidden>•</span>
        ) : block.type === 'ordered' ? (
          <span className="memo-block-marker" aria-hidden>1.</span>
        ) : block.type === 'task' ? (
          <input
            type="checkbox"
            className="memo-block-check"
            checked={Boolean(block.checked)}
            aria-label={block.checked ? '已完成' : '未完成'}
            onFocus={() => setActiveId(block.id)}
            onChange={(event) => patchAt(index, block, { checked: event.target.checked } as Partial<MemoBlock>)}
          />
        ) : null;
      const placeholder =
        block.type === 'heading' ? (block.level === 1 ? '标题 1' : block.level === 3 ? '标题 3' : '标题 2')
          : block.type === 'bullet' ? '列表项'
            : block.type === 'ordered' ? '列表项'
              : block.type === 'task' ? '待办事项'
                : block.type === 'quote' ? '引用内容'
                  : index === 0 ? '开始写笔记…' : '输入 / 继续写…';
      return (
        <>
          {marker}
          <InlineEditable
            text={block.text}
            placeholder={placeholder}
            className={block.type === 'heading' ? `memo-heading-text level-${block.level || 2}` : block.type === 'quote' ? 'memo-quote-text' : ''}
            onFocus={() => setActiveId(block.id)}
            onChange={(text) => patchAt(index, block, { text } as Partial<MemoBlock>)}
            onKeyDown={(event) => handleKeyDown(event, block, index)}
          />
        </>
      );
    }
    switch (block.type) {
      case 'code':
        return <CodeBlock block={block} onChange={(patch) => patchAt(index, block, patch as Partial<MemoBlock>)} onFocus={() => setActiveId(block.id)} />;
      case 'formula':
        return <FormulaBlock block={block} onChange={(latex) => patchAt(index, block, { latex } as Partial<MemoBlock>)} onFocus={() => setActiveId(block.id)} />;
      case 'diagram':
        return <DiagramBlock block={block} onEdit={() => onEditDiagram?.(block.id, block.source)} onFocus={() => setActiveId(block.id)} />;
      case 'image':
        return (
          <div className="memo-image-wrap" onFocus={() => setActiveId(block.id)}>
            <img className="memo-image-block" src={block.url} alt={block.alt} loading="lazy" />
            {block.alt ? <span className="memo-image-caption">{block.alt}</span> : null}
          </div>
        );
      case 'file':
        return (
          <button type="button" className="memo-file-card" title={block.name} onFocus={() => setActiveId(block.id)} onClick={() => void window.bsub.memoOpenAsset?.(block.url)}>
            <Paperclip size={13} />
            <span className="memo-file-card-name">{block.name}</span>
            <span className="memo-file-card-hint">点击打开</span>
          </button>
        );
      case 'table':
        return <TableBlock block={block} onChange={(patch) => patchAt(index, block, patch as Partial<MemoBlock>)} onFocus={() => setActiveId(block.id)} />;
      case 'columns':
        return <ColumnsBlock block={block} onChange={(columns) => patchAt(index, block, { columns } as Partial<MemoBlock>)} ctx={ctx} />;
      case 'hr':
        return <hr className="memo-hr-block" />;
      default:
        return null;
    }
  };

  return (
    <>
      {blocks.map((block, index) => (
        <div
          key={block.id}
          className={
            'memo-wysiwyg-block is-' + block.type +
            (block.type === 'heading' ? ' is-level-' + (block.level || 2) : '') +
            (activeId === block.id ? ' is-active' : '')
          }
          data-block-id={block.id}
          onMouseDown={() => setActiveId(block.id)}
          onFocusCapture={() => setActiveId(block.id)}
        >
          <div className="memo-block-body">{renderContent(block, index)}</div>
          <div className="memo-block-tools">
            <button type="button" title="上移" aria-label="上移" disabled={index === 0} onMouseDown={(event) => event.preventDefault()} onClick={() => move(index, -1)}><ArrowUp size={11} /></button>
            <button type="button" title="下移" aria-label="下移" disabled={index === blocks.length - 1} onMouseDown={(event) => event.preventDefault()} onClick={() => move(index, 1)}><ArrowDown size={11} /></button>
            <button type="button" title="删除这个块" aria-label="删除这个块" onMouseDown={(event) => event.preventDefault()} onClick={() => removeAt(index)}><Trash2 size={11} /></button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="memo-wysiwyg-add"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const created = newTextBlock('paragraph');
          onChange([...blocks, created]);
          deferFocus(rootRef, created.id, 'start');
        }}
      >
        <Plus size={12} /> 添加内容
      </button>
    </>
  );
}

export const MemoWysiwygEditor = forwardRef<MemoWysiwygHandle, Props>(function MemoWysiwygEditor(
  { value, onChange, onSelectedTextChange, onActiveBlockChange, onOutlineChange, onOpenNote, onEditDiagram },
  ref
) {
  const initial = useMemo(() => {
    const parsed = parseMemoBlocks(value);
    return parsed.length ? parsed : [newTextBlock('paragraph')];
  }, []);
  const [blocks, setBlocks] = useState<MemoBlock[]>(initial);
  const blocksRef = useRef(blocks);
  const lastEmit = useRef(value);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [activeId, setActiveId] = useState<string | null>(initial[0]?.id ?? null);
  const savedRange = useRef<Range | null>(null);
  const savedBlockId = useRef<string | null>(null);

  const commit = useCallback((next: MemoBlock[]) => {
    blocksRef.current = next;
    setBlocks(next);
    const markdown = serializeMemoBlocks(next);
    lastEmit.current = markdown;
    onChange(markdown);
  }, [onChange]);

  // 外部改动（附件、公式对话框、AI 插入等）与内部改动通过 lastEmit 区分，避免每次按键重建块。
  useEffect(() => {
    if (value === lastEmit.current) return;
    lastEmit.current = value;
    const parsed = parseMemoBlocks(value);
    const next = parsed.length ? parsed : [newTextBlock('paragraph')];
    blocksRef.current = next;
    setBlocks(next);
    setActiveId(next[0]?.id ?? null);
  }, [value]);

  useEffect(() => {
    if (activeId && !findMemoBlock(blocks, activeId)) {
      setActiveId(blocks[0]?.id ?? null);
    }
  }, [blocks, activeId]);

  const activeBlock = activeId ? findMemoBlock(blocks, activeId) : null;
  useEffect(() => {
    onActiveBlockChange?.(blockToolbarValue(activeBlock));
  }, [activeBlock, onActiveBlockChange]);

  // 大纲必须使用编辑器内部的块 id，侧栏点击才能真正定位到块。
  useEffect(() => {
    onOutlineChange?.(memoBlocksOutline(blocks));
  }, [blocks, onOutlineChange]);

  // 只监听编辑器内的选区；焦点移到侧栏 AI 输入框时保留最后一次选区文字，方便「润色选区」。
  useEffect(() => {
    const onSelection = () => {
      const selection = window.getSelection();
      const root = rootRef.current;
      if (!selection || !selection.rangeCount || !root) return;
      const anchorNode = selection.anchorNode;
      const focusNode = selection.focusNode;
      if (anchorNode && focusNode && root.contains(anchorNode) && root.contains(focusNode)) {
        onSelectedTextChange?.(selection.toString());
        const anchorEl = anchorNode.nodeType === 1
          ? (anchorNode as HTMLElement)
          : anchorNode.parentElement;
        const editable = anchorEl?.closest<HTMLElement>('.memo-editable');
        const blockId = editable?.closest<HTMLElement>('[data-block-id]')?.getAttribute('data-block-id');
        if (editable && blockId && root.contains(editable) && selection.rangeCount) {
          savedRange.current = selection.getRangeAt(0).cloneRange();
          savedBlockId.current = blockId;
          setActiveId(blockId);
        }
      }
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, [onSelectedTextChange]);

  const editableForActive = (): { el: HTMLElement; id: string } | null => {
    const root = rootRef.current;
    const id = activeId || savedBlockId.current;
    if (!root || !id) return null;
    const el = root.querySelector<HTMLElement>(`[data-block-id="${id}"] .memo-editable`);
    return el ? { el, id } : null;
  };

  const restoreSavedRange = (el: HTMLElement, id: string): void => {
    el.focus();
    const range = savedRange.current;
    if (range && savedBlockId.current === id && el.contains(range.startContainer) && el.contains(range.endContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range.cloneRange());
    } else {
      setCaret(el, 'end');
    }
  };

  const syncEditable = (el: HTMLElement): void => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const topLevelIndexFor = (list: MemoBlock[], id: string | null): number => {
    if (!id) return -1;
    const direct = list.findIndex((block) => block.id === id);
    if (direct >= 0) return direct;
    return list.findIndex((block) => block.type === 'columns' && findMemoBlock([block], id) !== null);
  };

  /**
   * 在活动块之后插入一组块，并尽量复用相邻的空段落，避免连续插入表格/分栏/流程图后堆出一串空行。
   * - 活动块是空段落：插在它前面，继续聚焦这个空段落；
   * - 活动块后面已有空段落：插在活动块和空段落之间；
   * - 否则新建一个空段落接在后面。
   */
  const insertAfterActive = (inserted: MemoBlock[], focus: 'paragraph' | 'inserted' = 'paragraph') => {
    const list = blocksRef.current;
    const index = topLevelIndexFor(list, activeId);
    const activeTop = index >= 0 ? list[index] : null;
    const trailingEmpty = Boolean(activeTop && activeTop.type === 'paragraph' && activeTop.text === '');
    let next: MemoBlock[];
    let paragraphId: string | null = null;
    if (trailingEmpty && activeTop) {
      next = [...list.slice(0, index), ...inserted, activeTop, ...list.slice(index + 1)];
      paragraphId = activeTop.id;
    } else {
      const following = index >= 0 ? list[index + 1] : list[0];
      if (following && following.type === 'paragraph' && following.text === '') {
        next = [...list.slice(0, index + 1), ...inserted, following, ...list.slice(index + 2)];
        paragraphId = following.id;
      } else {
        const created = newTextBlock('paragraph');
        next = [...list.slice(0, index + 1), ...inserted, created, ...list.slice(index + 1)];
        paragraphId = created.id;
      }
    }
    commit(next);
    if (focus === 'inserted' && inserted[0]) {
      setActiveId(inserted[0].id);
      deferFocus(rootRef, inserted[0].id, 'start');
    } else if (paragraphId) {
      setActiveId(paragraphId);
      deferFocus(rootRef, paragraphId, 'start');
    }
  };

  useImperativeHandle(ref, () => ({
    focus() {
      const activeTarget = editableForActive();
      const target = activeTarget?.el || rootRef.current?.querySelector<HTMLElement>('.memo-editable');
      target?.focus();
      if (!target) deferFocus(rootRef, blocksRef.current[0]?.id || '', 'start');
    },
    focusEnd() {
      const last = blocksRef.current[blocksRef.current.length - 1];
      if (last) { setActiveId(last.id); deferFocus(rootRef, last.id, 'end'); }
    },
    focusBlock(id) {
      setActiveId(id);
      deferFocus(rootRef, id, 'start');
    },
    saveSelection() {
      const target = editableForActive();
      if (!target) return;
      const range = currentRangeIn(target.el);
      if (!range) return;
      savedRange.current = range.cloneRange();
      savedBlockId.current = target.id;
      setActiveId(target.id);
    },
    getSelectedText() {
      const root = rootRef.current;
      const selection = window.getSelection();
      if (!root || !selection || !selection.rangeCount) return '';
      if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return '';
      return selection.toString();
    },
    applyFormat(kind) {
      const target = editableForActive();
      if (!target) return;
      if (!currentRangeIn(target.el)) restoreSavedRange(target.el, target.id);
      else if (document.activeElement !== target.el) target.el.focus();
      if (kind === 'bold') document.execCommand('bold');
      else if (kind === 'italic') document.execCommand('italic');
      else if (kind === 'strike') document.execCommand('strikeThrough');
      else {
        const selection = window.getSelection();
        const text = selection?.toString() || (kind === 'highlight' ? '高亮文字' : '代码');
        const tag = kind === 'highlight' ? 'mark' : 'code';
        document.execCommand('insertHTML', false, `<${tag}>${escapeInlineHtml(text)}</${tag}>`);
      }
      syncEditable(target.el);
    },
    setBlockType(type) {
      const list = blocksRef.current;
      const current = activeId ? findMemoBlock(list, activeId) : null;
      if (current && (isMemoTextBlock(current) || current.type === 'code')) {
        let nextBlock: MemoBlock;
        if (current.type === 'code') {
          nextBlock = type === 'code' ? current : newTextBlock(type, current.text);
          nextBlock = { ...nextBlock, id: current.id };
        } else {
          nextBlock = convertTextBlock(current, type);
        }
        const result = updateMemoBlockDeep(list, current.id, () => nextBlock);
        if (result.changed) {
          commit(result.blocks);
          setActiveId(current.id);
          deferFocus(rootRef, current.id, 'end');
        }
        return;
      }
      const created = newTextBlock(type);
      const index = topLevelIndexFor(list, activeId);
      const next = [...list.slice(0, index + 1), created, ...list.slice(index + 1)];
      commit(next);
      setActiveId(created.id);
      deferFocus(rootRef, created.id, 'start');
    },
    insertLink(text, url) {
      const label = text.trim() || '链接';
      const target = editableForActive();
      if (target) {
        restoreSavedRange(target.el, target.id);
        document.execCommand('insertHTML', false, `<a href="${escapeInlineHtml(url)}">${escapeInlineHtml(label)}</a>`);
        syncEditable(target.el);
        return;
      }
      insertAfterActive([newTextBlock('paragraph', `[${label.replace(/[[\]]/g, '')}](${url})`)]);
    },
    insertFormula(latex, display) {
      const expr = latex.trim();
      if (!expr) return;
      const target = !display ? editableForActive() : null;
      if (target) {
        restoreSavedRange(target.el, target.id);
        const html = katex.renderToString(expr, { displayMode: false, throwOnError: false, strict: 'ignore' });
        document.execCommand('insertHTML', false, `<span class="math-inline" data-latex="${escapeInlineHtml(expr)}" contenteditable="false">${html}</span>&nbsp;`);
        syncEditable(target.el);
        return;
      }
      insertAfterActive([{ id: newMemoBlockId(), type: 'formula', latex: expr }]);
    },
    insertImage(url, alt) {
      insertAfterActive([{ id: newMemoBlockId(), type: 'image', alt: alt || '图片', url }]);
    },
    insertFile(url, name) {
      insertAfterActive([{ id: newMemoBlockId(), type: 'file', name: name || '附件', url }]);
    },
    insertMarkdown(markdown) {
      const parsed = parseMemoBlocks(markdown);
      if (!parsed.length) return;
      insertAfterActive(parsed);
    },
    insertTable() {
      const table: MemoTableBlock = {
        id: newMemoBlockId(), type: 'table',
        header: ['列 1', '列 2', '列 3'],
        rows: [['', '', '']]
      };
      insertAfterActive([table], 'inserted');
    },
    insertColumns() {
      const columns: MemoColumnsBlock = {
        id: newMemoBlockId(), type: 'columns',
        columns: ['左侧内容', '右侧内容']
      };
      insertAfterActive([columns], 'inserted');
    },
    insertDiagram(source) {
      insertAfterActive([{
        id: newMemoBlockId(), type: 'diagram',
        source: source || 'flowchart LR\n  A[开始] --> B{要做吗？}\n  B -->|是| C[行动]\n  B -->|否| D[结束]'
      }]);
    },
    getActiveDiagram() {
      const current = activeId ? findMemoBlock(blocksRef.current, activeId) : null;
      return current && current.type === 'diagram' ? { id: current.id, source: current.source } : null;
    },
    updateDiagram(id, source) {
      const result = updateMemoBlockDeep(blocksRef.current, id, (block) =>
        block.type === 'diagram' ? { ...block, source } : block
      );
      if (!result.changed) return;
      commit(result.blocks);
      setActiveId(id);
      deferFocus(rootRef, id, 'start');
    },
    replaceSelection(text) {
      const body = String(text || '').trim();
      if (!body) return;
      const target = editableForActive();
      if (!target || body.includes('\n')) {
        insertAfterActive(parseMemoBlocks(body));
        return;
      }
      if (!currentRangeIn(target.el)) restoreSavedRange(target.el, target.id);
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount) return;
      const range = currentRangeIn(target.el);
      if (!range) return;
      range.deleteContents();
      document.execCommand('insertHTML', false, inlineMarkdownToHtml(body));
      syncEditable(target.el);
    }
  }), [activeId, commit, insertAfterActive]);

  return (
    <div className="memo-wysiwyg" ref={rootRef} onClick={(event) => {
      const link = (event.target as HTMLElement).closest<HTMLElement>('.md-wikilink');
      if (!link) return;
      event.preventDefault();
      const title = link.getAttribute('data-title') || link.textContent || '';
      if (title) onOpenNote?.(title);
    }} onPaste={(event) => {
      // 文本粘贴交给 contenteditable；文件粘贴由外层笔记编辑器处理。
      if (Array.from(event.clipboardData?.items || []).some((item) => item.kind === 'file')) event.preventDefault();
    }}>
      <BlockList
        blocks={blocks}
        onChange={commit}
        activeId={activeId}
        setActiveId={setActiveId}
        rootRef={rootRef}
        onEditDiagram={onEditDiagram}
      />
    </div>
  );
});
