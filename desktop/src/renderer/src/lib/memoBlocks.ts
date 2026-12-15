import { stripMemoMarkdown } from './memoMarkdown';

/**
 * 笔记的块模型：Markdown ↔ 所见即所得块。
 * 正文仍以 Markdown 存在 SQLite 里，编辑器只把 Markdown 拆成可编辑的块；
 * 行内格式由 memoInline 负责，本文件只管块级语法。
 */

export type TextBlockType = 'paragraph' | 'heading' | 'bullet' | 'ordered' | 'task' | 'quote';

export interface MemoTextBlock {
  id: string;
  type: TextBlockType;
  text: string;
  level?: number;
  checked?: boolean;
}

export interface MemoCodeBlock { id: string; type: 'code'; lang: string; text: string }
export interface MemoFormulaBlock { id: string; type: 'formula'; latex: string }
export interface MemoDiagramBlock { id: string; type: 'diagram'; source: string }
export interface MemoImageBlock { id: string; type: 'image'; alt: string; url: string }
export interface MemoFileBlock { id: string; type: 'file'; name: string; url: string }
export type MemoTableAlign = 'left' | 'center' | 'right';

export interface MemoTableBlock {
  id: string;
  type: 'table';
  header: string[];
  rows: string[][];
  /** 每列对齐方式；缺省按 left 处理，兼容旧数据。 */
  align?: MemoTableAlign[];
}
export interface MemoColumnsBlock { id: string; type: 'columns'; columns: string[] }
export interface MemoHrBlock { id: string; type: 'hr' }

export type MemoBlock =
  | MemoTextBlock
  | MemoCodeBlock
  | MemoFormulaBlock
  | MemoDiagramBlock
  | MemoImageBlock
  | MemoFileBlock
  | MemoTableBlock
  | MemoColumnsBlock
  | MemoHrBlock;

export type MemoTextBlockType = 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'ordered' | 'task' | 'quote' | 'code';

export interface MemoOutlineItem { id: string; level: number; text: string }

let blockSeq = 0;

export function newMemoBlockId(): string {
  blockSeq += 1;
  return `mb-${blockSeq}`;
}

export function isMemoTextBlock(block: MemoBlock): block is MemoTextBlock {
  return (
    block.type === 'paragraph' ||
    block.type === 'heading' ||
    block.type === 'bullet' ||
    block.type === 'ordered' ||
    block.type === 'task' ||
    block.type === 'quote'
  );
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function fileCardOf(line: string): { name: string; url: string } | null {
  const match = /^\[([^\]]+)\]\((shizi-memo:\/\/asset\/[^)\s]+)\)$/.exec(line.trim());
  return match ? { name: match[1], url: match[2] } : null;
}

function imageOf(line: string): { alt: string; url: string } | null {
  const match = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line.trim());
  return match ? { alt: match[1], url: match[2] } : null;
}

/** Markdown → 块数组；无法识别的行按普通段落保留，不丢内容。 */
export function parseMemoBlocks(markdown: string, idPrefix = ''): MemoBlock[] {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: MemoBlock[] = [];
  let index = 0;
  let localSeq = 0;
  const nextId = () => (idPrefix ? `${idPrefix}-${localSeq++}` : newMemoBlockId());

  while (index < lines.length) {
    const raw = lines[index];
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) {
      index += 1;
      continue;
    }

    const fence = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)?/.exec(line);
    if (fence) {
      const marker = fence[1];
      const lang = (fence[2] || '').toLowerCase();
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith(marker)) {
        body.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      const source = body.join('\n');
      blocks.push(
        lang === 'mermaid'
          ? { id: nextId(), type: 'diagram', source }
          : { id: nextId(), type: 'code', lang, text: source }
      );
      continue;
    }

    if (/^:::\s*columns\s*$/i.test(trimmed)) {
      const columns: string[][] = [[]];
      let depth = 0;
      let cursor = index + 1;
      for (; cursor < lines.length; cursor += 1) {
        const current = lines[cursor].trim();
        if (/^:::\s*columns\s*$/i.test(current)) {
          depth += 1;
          columns[columns.length - 1].push(lines[cursor]);
          continue;
        }
        if (current === ':::') {
          if (depth > 0) {
            depth -= 1;
            columns[columns.length - 1].push(lines[cursor]);
          } else {
            break;
          }
          continue;
        }
        if (depth === 0 && /^\s*\|\|\|\s*$/.test(lines[cursor])) {
          columns.push([]);
          continue;
        }
        columns[columns.length - 1].push(lines[cursor]);
      }
      blocks.push({
        id: nextId(),
        type: 'columns',
        columns: columns.map((column) => column.join('\n').trim())
      });
      index = cursor < lines.length ? cursor + 1 : lines.length;
      continue;
    }

    if (trimmed.startsWith('$$')) {
      let latex = trimmed.slice(2);
      let cursor = index;
      if (latex.endsWith('$$')) {
        latex = latex.slice(0, -2);
      } else {
        const parts = [latex];
        cursor += 1;
        while (cursor < lines.length) {
          const current = lines[cursor].trim();
          if (current.endsWith('$$')) {
            parts.push(current.slice(0, -2));
            break;
          }
          parts.push(lines[cursor]);
          cursor += 1;
        }
        latex = parts.join('\n');
      }
      blocks.push({ id: nextId(), type: 'formula', latex: latex.trim() });
      index = Math.min(lines.length, cursor + 1);
      continue;
    }

    const image = imageOf(line);
    if (image) {
      blocks.push({ id: nextId(), type: 'image', alt: image.alt, url: image.url });
      index += 1;
      continue;
    }

    const file = fileCardOf(line);
    if (file) {
      blocks.push({ id: nextId(), type: 'file', name: file.name, url: file.url });
      index += 1;
      continue;
    }

    if (line.includes('|') && isTableSeparator(lines[index + 1] || '')) {
      const header = splitTableRow(line);
      const align = splitTableRow(lines[index + 1] || '').map((cell): MemoTableAlign => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        return 'left';
      });
      const rows: string[][] = [];
      let cursor = index + 2;
      while (cursor < lines.length && lines[cursor].includes('|') && lines[cursor].trim()) {
        const row = splitTableRow(lines[cursor]);
        rows.push(header.map((_, cellIndex) => row[cellIndex] || ''));
        cursor += 1;
      }
      blocks.push({
        id: nextId(),
        type: 'table',
        header,
        rows,
        ...(align.some((item) => item !== 'left') ? { align: header.map((_, i) => align[i] || 'left') } : {})
      });
      index = cursor;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({
        id: nextId(),
        type: 'heading',
        level: Math.min(6, heading[1].length),
        text: heading[2]
      });
      index += 1;
      continue;
    }

    const task = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (task) {
      blocks.push({
        id: nextId(),
        type: 'task',
        checked: task[1].toLowerCase() === 'x',
        text: task[2]
      });
      index += 1;
      continue;
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      blocks.push({ id: nextId(), type: 'bullet', text: bullet[1] });
      index += 1;
      continue;
    }

    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      blocks.push({ id: nextId(), type: 'ordered', text: ordered[1] });
      index += 1;
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      blocks.push({ id: nextId(), type: 'quote', text: quote[1] });
      index += 1;
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ id: nextId(), type: 'hr' });
      index += 1;
      continue;
    }

    blocks.push({ id: nextId(), type: 'paragraph', text: line });
    index += 1;
  }

  return blocks;
}

function memoBlockToMarkdown(block: MemoBlock): string {
  switch (block.type) {
    case 'paragraph':
      return block.text;
    case 'heading':
      return '#'.repeat(block.level || 2) + ' ' + block.text;
    case 'bullet':
      return '- ' + block.text;
    case 'ordered':
      return '1. ' + block.text;
    case 'task':
      return `- [${block.checked ? 'x' : ' '}] ${block.text}`;
    case 'quote':
      return '> ' + block.text;
    case 'code':
      return '```' + (block.lang || '') + '\n' + block.text + '\n```';
    case 'formula':
      return '$$\n' + block.latex + '\n$$';
    case 'diagram':
      return '```mermaid\n' + block.source + '\n```';
    case 'image':
      return `![${block.alt}](${block.url})`;
    case 'file':
      return `[${block.name}](${block.url})`;
    case 'table': {
      const header = '| ' + block.header.join(' | ') + ' |';
      const separator = '| ' + block.header.map((_, i) => {
        const align = block.align?.[i] || 'left';
        if (align === 'center') return ':---:';
        if (align === 'right') return '---:';
        return '---';
      }).join(' | ') + ' |';
      const rows = block.rows.map((row) => '| ' + block.header.map((_, i) => row[i] || '').join(' | ') + ' |');
      return [header, separator, ...rows].join('\n');
    }
    case 'columns':
      return '::: columns\n' + block.columns.join('\n\n|||\n\n') + '\n:::';
    case 'hr':
      return '---';
  }
}

function isListLike(type: MemoBlock['type']): boolean {
  return type === 'bullet' || type === 'ordered' || type === 'task';
}

/** 块数组 → Markdown；连续列表项/引用只隔一个换行，其余块之间空一行。 */
export function serializeMemoBlocks(blocks: MemoBlock[]): string {
  const parts: string[] = [];
  blocks.forEach((block, index) => {
    const markdown = memoBlockToMarkdown(block);
    if (index === 0) {
      parts.push(markdown);
      return;
    }
    const previous = blocks[index - 1];
    const tight =
      (isListLike(previous.type) && isListLike(block.type)) ||
      (previous.type === 'quote' && block.type === 'quote');
    parts.push(tight ? '\n' : '\n\n', markdown);
  });
  return parts.join('').replace(/\n+$/, '');
}

function sameMemoBlock(a: MemoBlock, b: MemoBlock): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 递归查找块（包括分栏里的子块）。 */
export function findMemoBlock(blocks: MemoBlock[], id: string): MemoBlock | null {
  for (const block of blocks) {
    if (block.id === id) return block;
    if (block.type === 'columns') {
      for (const [columnIndex, column] of block.columns.entries()) {
        const found = findMemoBlock(parseMemoBlocks(column, `${block.id}-c${columnIndex}`), id);
        if (found) return found;
      }
    }
  }
  return null;
}

/** 递归更新块；分栏里的子块更新后会重新序列化回对应栏。 */
export function updateMemoBlockDeep(
  blocks: MemoBlock[],
  id: string,
  updater: (block: MemoBlock) => MemoBlock
): { blocks: MemoBlock[]; changed: boolean } {
  let changed = false;
  const next = blocks.map((block) => {
    if (block.id === id) {
      const updated = updater(block);
      if (!sameMemoBlock(block, updated)) changed = true;
      return updated;
    }
    if (block.type === 'columns') {
      let columnChanged = false;
      const columns = block.columns.map((column, columnIndex) => {
        const result = updateMemoBlockDeep(parseMemoBlocks(column, `${block.id}-c${columnIndex}`), id, updater);
        if (result.changed) {
          columnChanged = true;
          return serializeMemoBlocks(result.blocks);
        }
        return column;
      });
      if (columnChanged) {
        changed = true;
        return { ...block, columns };
      }
    }
    return block;
  });
  return { blocks: next, changed };
}

/** 提取大纲；分栏里的标题也会列出，点击可定位到对应块。 */
export function memoBlocksOutline(blocks: MemoBlock[]): MemoOutlineItem[] {
  const items: MemoOutlineItem[] = [];
  for (const block of blocks) {
    if (block.type === 'heading') {
      items.push({ id: block.id, level: block.level || 2, text: stripMemoMarkdown(block.text, false) || block.text });
    } else if (block.type === 'columns') {
      for (const [columnIndex, column] of block.columns.entries()) {
        items.push(...memoBlocksOutline(parseMemoBlocks(column, `${block.id}-c${columnIndex}`)));
      }
    }
  }
  return items;
}

/** 当前块对应的工具栏下拉选项；非文本块返回空串。 */
export function blockToolbarValue(block: MemoBlock | null): MemoTextBlockType | '' {
  if (!block) return 'paragraph';
  switch (block.type) {
    case 'paragraph': return 'paragraph';
    case 'heading': return block.level === 1 ? 'h1' : block.level === 3 ? 'h3' : 'h2';
    case 'bullet': return 'bullet';
    case 'ordered': return 'ordered';
    case 'task': return 'task';
    case 'quote': return 'quote';
    case 'code': return 'code';
    default: return '';
  }
}

/** 作用于当前块的「段落样式」转换；返回新块。 */
export function convertTextBlock(block: MemoTextBlock, type: MemoTextBlockType): MemoBlock {
  if (type === 'code') {
    return { id: block.id, type: 'code', lang: 'text', text: block.text };
  }
  if (type === 'h1' || type === 'h2' || type === 'h3') {
    return { id: block.id, type: 'heading', level: Number(type.slice(1)), text: block.text };
  }
  if (type === 'task') {
    return { id: block.id, type: 'task', checked: block.checked === true, text: block.text };
  }
  return { id: block.id, type, text: block.text };
}

export function newTextBlock(type: MemoTextBlockType = 'paragraph', text = ''): MemoBlock {
  if (type === 'h1' || type === 'h2' || type === 'h3') {
    return { id: newMemoBlockId(), type: 'heading', level: Number(type.slice(1)), text };
  }
  if (type === 'code') return { id: newMemoBlockId(), type: 'code', lang: 'text', text };
  if (type === 'task') return { id: newMemoBlockId(), type: 'task', checked: false, text };
  return { id: newMemoBlockId(), type, text };
}
