/**
 * 便签的 Markdown 编辑辅助：全是纯函数，便于单测，也避免组件里堆字符串拼接。
 * 旧便签本来就是纯文本；这里只负责把工具栏动作转换成 Markdown 文本。
 */

export interface MemoEdit {
  value: string;
  start: number;
  end: number;
}

function clampRange(value: string, start: number, end: number): [number, number] {
  const length = value.length;
  const from = Math.max(0, Math.min(start, length));
  const to = Math.max(from, Math.min(end, length));
  return [from, to];
}

function lineBounds(value: string, start: number, end: number): [number, number] {
  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEnd = end <= start ? value.indexOf('\n', start) : value.indexOf('\n', end);
  return [lineStart, lineEnd === -1 ? value.length : lineEnd];
}

/** 用 Markdown 标记包裹选区；没有选区时插入占位文字并选中它。 */
export function wrapMemoSelection(
  value: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder = ''
): MemoEdit {
  const [from, to] = clampRange(value, start, end);
  const selected = value.slice(from, to) || placeholder;
  const next = value.slice(0, from) + before + selected + after + value.slice(to);
  const caretStart = from + before.length;
  return { value: next, start: caretStart, end: caretStart + selected.length };
}

/** 逐行加/去前缀（标题、列表、引用）：所有行都已带前缀时视为取消。 */
export function toggleMemoLinePrefix(
  value: string,
  start: number,
  end: number,
  prefix: string,
  existing: RegExp
): MemoEdit {
  const [from, to] = clampRange(value, start, end);
  const [lineStart, lineEnd] = lineBounds(value, from, to);
  const block = value.slice(lineStart, lineEnd);
  const lines = block.split('\n');
  const allPrefixed = lines.every((line) => line.startsWith(prefix));
  let firstDelta = 0;
  let lastDelta = 0;
  const nextLines = lines.map((line, index) => {
    let nextLine: string;
    let delta: number;
    if (allPrefixed) {
      nextLine = line.slice(prefix.length);
      delta = -prefix.length;
    } else {
      const stripped = line.replace(existing, '');
      nextLine = prefix + stripped;
      delta = nextLine.length - line.length;
    }
    if (index === 0) firstDelta = delta;
    lastDelta = delta;
    return nextLine;
  });
  const replacement = nextLines.join('\n');
  const next = value.slice(0, lineStart) + replacement + value.slice(lineEnd);
  if (from === to) {
    const caret = Math.max(lineStart, from + firstDelta);
    return { value: next, start: caret, end: caret };
  }
  return { value: next, start: lineStart + firstDelta, end: lineEnd + lastDelta };
}

/** 插入链接：有选区时作为文字，光标停在 URL 上方便直接覆盖。 */
export function insertMemoLink(value: string, start: number, end: number): MemoEdit {
  const [from, to] = clampRange(value, start, end);
  const text = value.slice(from, to) || '链接文字';
  const url = 'https://';
  const snippet = `[${text}](${url})`;
  const next = value.slice(0, from) + snippet + value.slice(to);
  const urlStart = from + text.length + 3;
  return { value: next, start: urlStart, end: urlStart + url.length };
}

/** 对话框插入链接：空选区时插入完整链接，覆盖选区时替换为链接文字。 */
export function insertMemoLinkText(
  value: string,
  start: number,
  end: number,
  text: string,
  url: string
): MemoEdit {
  const [from, to] = clampRange(value, start, end);
  const label = String(text || '').trim() || '链接';
  const href = String(url || '').trim() || 'https://';
  const snippet = `[${label.replace(/[[\]]/g, '')}](${href})`;
  const next = value.slice(0, from) + snippet + value.slice(to);
  return { value: next, start: from + snippet.length, end: from + snippet.length };
}

function blockInsert(value: string, start: number, end: number, snippet: string): MemoEdit {
  const [from, to] = clampRange(value, start, end);
  const needsLead = from > 0 && value[from - 1] !== '\n';
  const needsTrail = to < value.length && value[to] !== '\n';
  const lead = needsLead ? '\n\n' : '';
  const trail = needsTrail ? '\n\n' : '';
  const next = value.slice(0, from) + lead + snippet + trail + value.slice(to);
  const caret = from + lead.length + snippet.length + trail.length;
  return { value: next, start: caret, end: caret };
}

/** 图片单独成段，避免和正文挤在同一行。 */
export function insertMemoImage(
  value: string,
  start: number,
  end: number,
  url: string,
  alt = '图片'
): MemoEdit {
  return blockInsert(value, start, end, `![${alt}](${url})`);
}

/** 附件用普通 Markdown 链接表示；预览层会把 shizi-memo 链接渲染成文件卡片。 */
export function insertMemoFile(
  value: string,
  start: number,
  end: number,
  url: string,
  name: string
): MemoEdit {
  const label = String(name || '附件').replace(/[[\]\r\n]/g, '').slice(0, 80) || '附件';
  return blockInsert(value, start, end, `[${label}](${url})`);
}

/** 代码块：没有选区时插入带语言标记的占位代码。 */
export function insertMemoCodeBlock(
  value: string,
  start: number,
  end: number,
  language = 'text'
): MemoEdit {
  const [from, to] = clampRange(value, start, end);
  const selected = value.slice(from, to) || '在这里写代码';
  return blockInsert(value, from, to, `\`\`\`${language}\n${selected}\n\`\`\``);
}

/** 三列表格模板；表头后光标停在第一行第一列。 */
export function insertMemoTable(value: string, start: number, end: number): MemoEdit {
  const snippet = '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n|  |  |  |';
  return blockInsert(value, start, end, snippet);
}

/** 两栏容器；用 ||| 分隔左右栏，渲染层会并排显示。 */
export function insertMemoColumns(value: string, start: number, end: number): MemoEdit {
  const snippet = '::: columns\n左侧内容\n\n|||\n\n右侧内容\n:::';
  return blockInsert(value, start, end, snippet);
}

/** Mermaid 流程图模板：预览层内置轻量流程图渲染器。 */
export function insertMemoDiagram(value: string, start: number, end: number): MemoEdit {
  const snippet = '```mermaid\nflowchart LR\n  A[开始] --> B{要做吗？}\n  B -->|是| C[行动]\n  B -->|否| D[结束]\n```';
  return blockInsert(value, start, end, snippet);
}

/** AI 回答/引用等文本作为独立块插入，避免和正文粘在同一行。 */
export function insertMemoText(
  value: string,
  start: number,
  end: number,
  text: string
): MemoEdit {
  const body = String(text || '').trim();
  if (!body) return { value, start, end };
  return blockInsert(value, start, end, body);
}

/** 独立公式用 $$ 包成块；行内公式保持在同一行。 */
export function insertMemoFormula(
  value: string,
  start: number,
  end: number,
  latex: string,
  display: boolean
): MemoEdit {
  const expr = latex.trim();
  if (!expr) return { value, start, end };
  if (!display) return wrapMemoSelection(value, start, end, '$', '$', expr);
  return blockInsert(value, start, end, `$$\n${expr}\n$$`);
}

/** 列表卡片/字数统计用：剥掉 Markdown 标记，图片和公式换成可读提示词。 */
export function stripMemoMarkdown(source: string, placeholders = true): string {
  const image = placeholders ? '[图片]' : '';
  const formula = placeholders ? '[公式]' : '';
  const diagram = placeholders ? '[流程图]' : '';
  const text = source
    .replace(/```mermaid[^\n]*\n[\s\S]*?```/g, diagram)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, image)
    .replace(/\$\$([\s\S]*?)\$\$/g, formula)
    // 和 Markdown 组件保持一致：中文句子里的 $5 不当公式。
    .replace(/\$([^$\n]+)\$/g, (match, expr: string) =>
      /[\u4e00-\u9fff]/.test(expr) ? match : formula
    )
    .replace(/\\\(([^)]*)\\\)/g, formula)
    .replace(/```[^\n]*\n?/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s*:::.*$/gm, '')
    .replace(/^\s*\|\|\|\s*$/gm, ' ')
    .replace(/^\s*\|?\s*:?-{3,}:?\s*\|.*$/gm, '')
    .replace(/^\s*\|(.*)\|\s*$/gm, '$1')
    .replace(/\|/g, ' ')
    .replace(/^\s{0,3}[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}[-*+]\s+/gm, '')
    .replace(/^\s{0,3}\d+[.)]\s+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '')
    .replace(/==([^=\n]+)==/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1');
  return text.replace(/\s+/g, ' ').trim();
}

/** 卡片摘要：空内容返回空串，由调用方决定占位文案。 */
export function memoPreviewText(content: string): string {
  return stripMemoMarkdown(content, true);
}

/** 字数：按可见字符算，Markdown 标记与图片/公式占位不计数。 */
export function memoCharCount(content: string): number {
  return stripMemoMarkdown(content, false).length;
}

export interface MemoHeading {
  level: number;
  text: string;
  /** 标题所在行（从 0 开始），用于大致定位。 */
  line: number;
}

/** 提纲：只收集代码块之外的 Markdown 标题，跳过 ::: 容器里的内容仍正常收集。 */
export function memoHeadings(content: string): MemoHeading[] {
  const lines = String(content || '').replace(/\r\n?/g, '\n').split('\n');
  const headings: MemoHeading[] = [];
  let inFence = false;
  lines.forEach((line, index) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    const match = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) return;
    headings.push({ level: match[1].length, text: match[2].trim(), line: index });
  });
  return headings;
}

/** 去掉标题行，返回内容；用于提纲点击后的大致行号定位。 */
export function memoLineOffset(content: string, line: number): number {
  const lines = String(content || '').split('\n');
  let offset = 0;
  for (let index = 0; index < Math.min(line, lines.length); index += 1) {
    offset += lines[index].length + 1;
  }
  return offset;
}
