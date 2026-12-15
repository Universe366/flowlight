import React, { useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Check, Copy } from 'lucide-react';
import type { WebReference } from '../../../shared/types';
import { openCitation } from '../lib/openCitation';
import { openObjectLink } from '../lib/objectNavigation';
import { languageLabel, tokenizeCode } from '../lib/memoCode';
import { MemoDiagram } from './MemoDiagram';

interface InlineOptions {
  citations?: WebReference[];
  citePrefix?: string;
  onOpenNote?: (title: string) => void;
}

interface MarkdownProps extends InlineOptions {
  content: string;
}

/** Markdown 图片只允许这些来源，避免 javascript:/file: 进入 <img>。 */
export function isSafeImageUrl(url: string): boolean {
  const value = url.trim();
  if (!value) return false;
  if (/^data:image\/[a-z0-9.+-]+(?:;[a-z0-9=+-]+)*,/i.test(value)) return true;
  if (/^blob:/i.test(value)) return true;
  if (/^https:\/\/[^\s]+$/i.test(value)) return true;
  if (/^shizi-memo:\/\/asset\/[^\s]+$/i.test(value)) return true;
  return false;
}

function safeLinkUrl(url: string): boolean {
  return (
    /^https?:\/\//i.test(url) ||
    /^mailto:/i.test(url) ||
    /^shizi-memo:\/\/asset\/[^\s]+$/i.test(url) ||
    /^shizi:\/\/(memo|agenda|whiteboard|transfer|video|web)\//i.test(url)
  );
}

function fileLabelFromUrl(url: string): string {
  try {
    return decodeURIComponent(url.split('/').pop() || '附件');
  } catch {
    return '附件';
  }
}

function inline(text: string, keyPrefix: string, options: InlineOptions = {}): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern =
    /(!\[[^\]]*\]\([^)\s]+\)|\$\$[^$]+\$\$|\$[^$\n]+\$|\\\([^)]+\\\)|`[^`\n]+`|\[\[[^\]\n]+\]\]|\[[^\]\n]+\]\([^)\s]+\)|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|==[^=\n]+==|\*[^*\n]+\*|_[^_\n]+_|\[\d{1,2}\])/g;
  let last = 0;
  let index = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];

    if (token.startsWith('![')) {
      const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(token);
      if (image && isSafeImageUrl(image[2])) {
        nodes.push(
          <img
            key={`${keyPrefix}-img-${index++}`}
            className="md-image"
            src={image[2]}
            alt={image[1]}
            loading="lazy"
          />
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('$$') || token.startsWith('$') || token.startsWith('\\(')) {
      const display = token.startsWith('$$');
      const expr = display
        ? token.slice(2, -2)
        : token.startsWith('$')
          ? token.slice(1, -1)
          : token.slice(2, -2);
      // 中文句子里的 $5 到 $10 会被误判成公式；含中文的就不当公式。
      if (!display && /[\u4e00-\u9fff]/.test(expr)) {
        nodes.push(token);
        last = match.index + token.length;
        continue;
      }
      nodes.push(
        <span
          key={`${keyPrefix}-math-${index++}`}
          className={display ? 'math-block-inline' : 'math-inline'}
          data-latex={expr}
          data-display={display ? '1' : undefined}
          dangerouslySetInnerHTML={{
            __html: katex.renderToString(expr, {
              displayMode: display,
              throwOnError: false,
              strict: 'ignore'
            })
          }}
        />
      );
    } else if (token.startsWith('`')) {
      nodes.push(<code key={`${keyPrefix}-c-${index++}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('[[')) {
      const title = token.slice(2, -2).split('|')[0].trim();
      if (options.onOpenNote && title) {
        nodes.push(
          <button
            key={`${keyPrefix}-wiki-${index++}`}
            type="button"
            className="md-wikilink"
            data-title={title}
            title={'打开笔记：' + title}
            onClick={() => options.onOpenNote?.(title)}
          >
            {token.slice(2, -2).split('|').pop() || title}
          </button>
        );
      } else {
        nodes.push(title);
      }
    } else if (token.startsWith('***')) {
      nodes.push(
        <strong key={`${keyPrefix}-bi-${index++}`}>
          <em>{token.slice(3, -3)}</em>
        </strong>
      );
    } else if (token.startsWith('**') || token.startsWith('__')) {
      nodes.push(<strong key={`${keyPrefix}-b-${index++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('~~')) {
      nodes.push(<del key={`${keyPrefix}-del-${index++}`}>{token.slice(2, -2)}</del>);
    } else if (token.startsWith('==')) {
      nodes.push(<mark key={`${keyPrefix}-mark-${index++}`}>{token.slice(2, -2)}</mark>);
    } else if (token.startsWith('*') || token.startsWith('_')) {
      nodes.push(<em key={`${keyPrefix}-i-${index++}`}>{token.slice(1, -1)}</em>);
    } else {
      const cite = /^\[(\d{1,2})\]$/.exec(token);
      const reference = cite ? options.citations?.[Number(cite[1]) - 1] : undefined;
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (cite && reference) {
        const marker = cite[1];
        let host = '';
        try {
          host = new URL(reference.url).hostname.replace(/^www\./i, '');
        } catch {
          host = reference.site || '';
        }
        nodes.push(
          <sup key={`${keyPrefix}-cite-${index++}`} className="cite-sup">
            <button
              type="button"
              className="cite-ref"
              aria-label={`来源 ${marker}：${reference.title || reference.url}`}
              onClick={() => {
                const id = `cite-${options.citePrefix || 'default'}-${marker}`;
                const target = document.getElementById(id);
                if (target) {
                  target.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                  target.classList.add('is-flash');
                  window.setTimeout(() => target.classList.remove('is-flash'), 1200);
                  return;
                }
                void openCitation(reference.url);
              }}
            >
              {marker}
            </button>
            <span className="cite-ref-pop" role="tooltip">
              <span className="cite-ref-pop-title">{reference.title || reference.url}</span>
              <span className="cite-ref-pop-meta">
                {reference.site || host}
                {reference.date ? ` · ${String(reference.date).slice(0, 10)}` : ''}
              </span>
              {reference.snippet && (
                <span className="cite-ref-pop-snippet">{reference.snippet.slice(0, 140)}</span>
              )}
              <span className="cite-ref-pop-hint">点击跳转到来源</span>
            </span>
          </sup>
        );
      } else if (link && safeLinkUrl(link[2])) {
        const url = link[2];
        if (url.startsWith('shizi://')) {
          nodes.push(
            <button
              key={`${keyPrefix}-object-${index++}`}
              type="button"
              className="md-wikilink md-object-link"
              data-url={url}
              title={'打开对象：' + (link[1] || url)}
              onClick={() => openObjectLink(url)}
            >
              {link[1] || url}
            </button>
          );
        } else if (url.startsWith('shizi-memo://')) {
          nodes.push(
            <button
              key={`${keyPrefix}-file-${index++}`}
              type="button"
              className="md-file"
              data-url={url}
              data-name={link[1] || fileLabelFromUrl(url)}
              title={'打开附件：' + (link[1] || fileLabelFromUrl(url))}
              onClick={() => void window.bsub.memoOpenAsset?.(url)}
            >
              <span className="md-file-icon" aria-hidden>📎</span>
              <span className="md-file-name">{link[1] || fileLabelFromUrl(url)}</span>
              <span className="md-file-hint">打开附件</span>
            </button>
          );
        } else {
          nodes.push(
            <a
              key={`${keyPrefix}-a-${index++}`}
              href={url}
              onClick={(event) => {
                event.preventDefault();
                if (url.toLowerCase().startsWith('mailto:')) void window.bsub.openExternal?.(url);
                else void window.bsub.newTab(url);
              }}
            >
              {link[1]}
            </a>
          );
        }
      } else {
        nodes.push(token);
      }
    }
    last = match.index + token.length;
  }

  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/** 只渲染行内 Markdown（供所见即所得编辑器把一行文本转成可编辑 HTML）。 */
export function InlineMarkdown({ content }: { content: string }) {
  // 编辑器需要把 [[笔记标题]] 渲染成可点击的链接节点；点击由编辑器根节点统一代理。
  return <>{inline(content, 'inline', { onOpenNote: () => undefined })}</>;
}

function splitTableRow(line: string): string[] {
  const text = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return text.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

/** 代码块：语言标签、复制按钮与轻量语法高亮。 */
function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);
  const tokens = tokenizeCode(code, lang);
  const copy = () => {
    void navigator.clipboard
      ?.writeText(code)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1400);
      })
      .catch(() => undefined);
  };
  return (
    <div className="md-code-block">
      <div className="md-code-head">
        <span>{languageLabel(lang)}</span>
        <button type="button" className="md-code-copy" title="复制代码" onClick={copy}>
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="md-code">
        <code>
          {tokens.map((token, index) =>
            token.kind === 'plain' ? (
              <React.Fragment key={index}>{token.text}</React.Fragment>
            ) : (
              <span key={index} className={'tok-' + token.kind}>
                {token.text}
              </span>
            )
          )}
        </code>
      </pre>
    </div>
  );
}

export function Markdown({ content, citations, citePrefix, onOpenNote }: MarkdownProps) {
  const renderInline = (text: string, keyPrefix: string) =>
    inline(text, keyPrefix, { citations, citePrefix, onOpenNote });
  // 模型偶尔输出 <br> 或单独的 CR；先归一化，避免整段渲染成一行。
  const lines = content
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .split('\n');
  const blocks: React.ReactNode[] = [];
  let list: {
    ordered: boolean;
    items: Array<{ text: string; task?: boolean; checked?: boolean }>;
  } | null = null;
  let code: { lang: string; fence: string; lines: string[] } | null = null;
  let key = 0;

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => (
      <li key={`li-${key}-${index}`} className={item.task ? 'md-task' : undefined}>
        {item.task ? (
          <input type="checkbox" checked={Boolean(item.checked)} readOnly disabled aria-label={item.checked ? '已完成' : '未完成'} />
        ) : null}
        {renderInline(item.text, `li-${key}-${index}`)}
      </li>
    ));
    blocks.push(
      list.ordered ? (
        <ol key={`list-${key++}`}>{items}</ol>
      ) : (
        <ul key={`list-${key++}`}>{items}</ul>
      )
    );
    list = null;
  };

  const flushCode = () => {
    if (!code) return;
    const source = code.lines.join('\n');
    if (code.lang === 'mermaid') {
      blocks.push(<MemoDiagram key={`diagram-${key++}`} source={source} />);
    } else {
      blocks.push(<CodeBlock key={`code-${key++}`} code={source} lang={code.lang} />);
    }
    code = null;
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const rawLine = lines[lineIndex];
    const line = rawLine.trimEnd();

    const fence = /^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)?/.exec(line);
    if (fence) {
      if (code) {
        flushCode();
      } else {
        flushList();
        code = { lang: (fence[2] || '').toLowerCase(), fence: fence[1], lines: [] };
      }
      continue;
    }
    if (code) {
      code.lines.push(rawLine);
      continue;
    }
    if (!line.trim()) {
      flushList();
      continue;
    }

    // ::: columns ... ||| ... ::: —— 笔记分栏，内部仍按 Markdown 渲染。
    if (/^:::\s*columns\s*$/i.test(line.trim())) {
      flushList();
      const columns: string[][] = [[]];
      let depth = 0;
      let cursor = lineIndex + 1;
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
      blocks.push(
        <div
          className={'md-columns md-cols-' + Math.min(3, columns.length)}
          key={`columns-${key++}`}
          style={{ ['--md-cols' as string]: Math.min(3, columns.length) }}
        >
          {columns.map((column, columnIndex) => (
            <div className="md-column" key={columnIndex}>
              <Markdown
                content={column.join('\n').trim()}
                citations={citations}
                citePrefix={citePrefix}
                onOpenNote={onOpenNote}
              />
            </div>
          ))}
        </div>
      );
      lineIndex = cursor < lines.length ? cursor : lines.length - 1;
      continue;
    }

    if (line.trim().startsWith('$$')) {
      flushList();
      let expr = line.trim().slice(2);
      if (expr.endsWith('$$')) {
        expr = expr.slice(0, -2);
      } else {
        let cursor = lineIndex + 1;
        const parts = [expr];
        while (cursor < lines.length) {
          const current = lines[cursor].trim();
          if (current.endsWith('$$')) {
            parts.push(current.slice(0, -2));
            lineIndex = cursor;
            break;
          }
          parts.push(lines[cursor]);
          cursor += 1;
        }
        expr = parts.join('\n');
      }
      blocks.push(
        <div
          className="math-block"
          key={`math-${key++}`}
          dangerouslySetInnerHTML={{
            __html: katex.renderToString(expr, {
              displayMode: true,
              throwOnError: false,
              strict: 'ignore'
            })
          }}
        />
      );
      continue;
    }

    if (line.includes('|') && isTableSeparator(lines[lineIndex + 1] || '')) {
      flushList();
      const header = splitTableRow(line);
      const rows: string[][] = [];
      let cursor = lineIndex + 2;
      while (cursor < lines.length && lines[cursor].includes('|') && lines[cursor].trim()) {
        rows.push(splitTableRow(lines[cursor]));
        cursor += 1;
      }
      blocks.push(
        <div className="md-table-wrap" key={`table-${key++}`}>
          <table>
            <thead>
              <tr>
                {header.map((cell, index) => (
                  <th key={`th-${index}`}>{renderInline(cell, `th-${key}-${index}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={`tr-${rowIndex}`}>
                  {header.map((_, cellIndex) => (
                    <td key={`td-${rowIndex}-${cellIndex}`}>
                      {renderInline(row[cellIndex] || '', `td-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      lineIndex = cursor - 1;
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flushList();
      const body = renderInline(heading[2], `h-${key}`);
      const level = Math.min(6, heading[1].length);
      const tag = `h${level}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
      blocks.push(React.createElement(tag, { key: `h-${key++}` }, body));
      continue;
    }

    const bullet = /^[-*+]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!list || list.ordered) {
        flushList();
        list = { ordered: false, items: [] };
      }
      const task = /^\[([ xX])\]\s+(.*)$/.exec(bullet[1]);
      list.items.push(
        task ? { text: task[2], task: true, checked: task[1].toLowerCase() === 'x' } : { text: bullet[1] }
      );
      continue;
    }

    const ordered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      if (!list || !list.ordered) {
        flushList();
        list = { ordered: true, items: [] };
      }
      list.items.push({ text: ordered[1] });
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      flushList();
      blocks.push(<blockquote key={`quote-${key++}`}>{renderInline(quote[1], `q-${key}`)}</blockquote>);
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushList();
      blocks.push(<hr key={`hr-${key++}`} />);
      continue;
    }

    flushList();
    blocks.push(<p key={`p-${key++}`}>{renderInline(line, `p-${key}`)}</p>);
  }

  flushList();
  flushCode();

  return <div className="markdown">{blocks}</div>;
}
