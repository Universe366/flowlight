import { renderToStaticMarkup } from 'react-dom/server';
import { InlineMarkdown } from '../components/Markdown';

/** 行内 Markdown → 可编辑 HTML；复用主 Markdown 渲染器，公式/高亮/删除线等与预览完全一致。 */
export function inlineMarkdownToHtml(markdown: string): string {
  return renderToStaticMarkup(<InlineMarkdown content={String(markdown || '')} />);
}

function codeFence(text: string): string {
  const runs = text.match(/`+/g) || [];
  const max = runs.reduce((longest, run) => Math.max(longest, run.length), 0);
  const fence = '`'.repeat(Math.max(1, max + 1));
  return fence + text + fence;
}

function walk(node: Node): string {
  if (node.nodeType === 3) return (node.textContent || '').replace(/\u00a0/g, ' ');
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') return '\n';
  if (el.classList.contains('math-inline') || el.classList.contains('math-block-inline')) {
    const latex = el.getAttribute('data-latex') || '';
    if (!latex) return (el.textContent || '').trim();
    return el.classList.contains('math-block-inline') ? `$$${latex}$$` : `$${latex}$`;
  }
  if (tag === 'img') {
    const src = el.getAttribute('src') || '';
    const alt = el.getAttribute('alt') || '';
    return src ? `![${alt}](${src})` : '';
  }
  if (tag === 'button' && el.classList.contains('md-file')) {
    const url = el.getAttribute('data-url') || '';
    const name = el.getAttribute('data-name') || (el.textContent || '').trim();
    return url ? `[${name}](${url})` : name;
  }
  if (tag === 'button' && el.classList.contains('md-wikilink')) {
    const title = el.getAttribute('data-title') || (el.textContent || '').trim();
    const label = (el.textContent || '').trim() || title;
    return title ? (label === title ? `[[${title}]]` : `[[${title}|${label}]]`) : '';
  }
  const inner = Array.from(el.childNodes).map(walk).join('');
  if (tag === 'strong' || tag === 'b') return inner ? `**${inner}**` : '';
  if (tag === 'em' || tag === 'i') return inner ? `*${inner}*` : '';
  if (tag === 'del' || tag === 's' || tag === 'strike') return inner ? `~~${inner}~~` : '';
  if (tag === 'mark') return inner ? `==${inner}==` : '';
  if (tag === 'code') return inner ? codeFence(inner) : '';
  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    if (!href) return inner;
    return `[${inner || href}](${href})`;
  }
  if (tag === 'div' || tag === 'p') return '\n' + inner;
  return inner;
}

/** contenteditable 产出的 HTML → 行内 Markdown；未知标签只保留文字内容。 */
export function inlineHtmlToMarkdown(html: string): string {
  if (typeof document === 'undefined') return String(html || '');
  const holder = document.createElement('div');
  holder.innerHTML = String(html || '');
  return Array.from(holder.childNodes)
    .map(walk)
    .join('')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');
}

/** 把纯文本转义成可以放进 innerHTML 的安全片段。 */
export function escapeInlineHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
