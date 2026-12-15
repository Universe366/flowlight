// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { escapeInlineHtml, inlineHtmlToMarkdown, inlineMarkdownToHtml } from './memoInline';

describe('行内 Markdown 与可编辑 HTML 互转', () => {
  it('Markdown → HTML：高亮、粗体、删除线、代码、链接、公式', () => {
    const html = inlineMarkdownToHtml('==重点== **粗** ~~旧~~ `code` [链接](https://example.com) $x^2$');
    expect(html).toContain('<mark>重点</mark>');
    expect(html).toContain('<strong>粗</strong>');
    expect(html).toContain('<del>旧</del>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('class="math-inline"');
    expect(html).toContain('data-latex="x^2"');
  });

  it('HTML → Markdown：还原工具栏与公式插入的结果', () => {
    const html = '<mark>重点</mark> <strong>粗体</strong> <em>斜体</em> <del>旧</del> <code>a`b</code> <a href="https://example.com">链接</a> <span class="math-inline" data-latex="x^2"><span>x</span></span>';
    const markdown = inlineHtmlToMarkdown(html);
    expect(markdown).toContain('==重点==');
    expect(markdown).toContain('**粗体**');
    expect(markdown).toContain('*斜体*');
    expect(markdown).toContain('~~旧~~');
    expect(markdown).toContain('``a`b``');
    expect(markdown).toContain('[链接](https://example.com)');
    expect(markdown).toContain('$x^2$');
  });

  it('往返稳定：Markdown → HTML → Markdown', () => {
    const source = '正文 **粗体** ==高亮== ~~删除~~ `code` [链接](https://example.com) $x^2$';
    expect(inlineHtmlToMarkdown(inlineMarkdownToHtml(source))).toBe(source);
  });

  it('保留附件与笔记链接卡片', () => {
    const file = inlineHtmlToMarkdown('<button class="md-file" data-url="shizi-memo://asset/a.pdf" data-name="说明.pdf">说明.pdf</button>');
    expect(file).toBe('[说明.pdf](shizi-memo://asset/a.pdf)');
    const wiki = inlineHtmlToMarkdown('<button class="md-wikilink" data-title="另一篇">另一篇</button>');
    expect(wiki).toBe('[[另一篇]]');
    expect(inlineMarkdownToHtml('[[另一篇]]')).toContain('md-wikilink');
  });

  it('div/br 转成换行，空内容与转义安全', () => {
    expect(inlineHtmlToMarkdown('第一行<div>第二行</div><div><br></div>')).toBe('第一行\n第二行');
    expect(inlineHtmlToMarkdown('')).toBe('');
    expect(escapeInlineHtml('<a href="x">&')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;');
  });
});
