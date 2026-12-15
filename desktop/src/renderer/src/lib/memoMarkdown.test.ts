import { describe, expect, it } from 'vitest';
import {
  insertMemoCodeBlock,
  insertMemoColumns,
  insertMemoDiagram,
  insertMemoFile,
  insertMemoFormula,
  insertMemoImage,
  insertMemoLink,
  insertMemoLinkText,
  insertMemoTable,
  insertMemoText,
  memoCharCount,
  memoHeadings,
  memoLineOffset,
  memoPreviewText,
  toggleMemoLinePrefix,
  wrapMemoSelection
} from './memoMarkdown';

describe('便签 Markdown 辅助', () => {
  it('列表摘要把图片和公式换成提示词，不暴露 base64', () => {
    const raw = '![截图](data:image/png;base64,AAAA) 和 $E=mc^2$';
    const preview = memoPreviewText(raw);
    expect(preview).toContain('[图片]');
    expect(preview).toContain('[公式]');
    expect(preview).not.toContain('base64');
    expect(preview).not.toContain('data:image');
  });

  it('剥掉标题、列表、引用、粗体与链接标记', () => {
    const preview = memoPreviewText('## 标题\n\n- **重点**\n> 引用 [链接](https://example.com)');
    expect(preview).toBe('标题 重点 引用 链接');
  });

  it('字数按可见字符统计，不把 Markdown 标记和图片算进去', () => {
    expect(memoCharCount('**粗体**')).toBe(2);
    expect(memoCharCount('![图](shizi-memo://asset/a.png)')).toBe(0);
    expect(memoCharCount('## 标题')).toBe(2);
  });

  it('包裹选区并在没有选区时使用占位文字', () => {
    expect(wrapMemoSelection('hello', 0, 5, '**', '**')).toMatchObject({
      value: '**hello**',
      start: 2,
      end: 7
    });
    expect(wrapMemoSelection('', 0, 0, '**', '**', '粗体')).toMatchObject({
      value: '**粗体**',
      start: 2,
      end: 4
    });
  });

  it('标题/列表前缀可以再次点击取消', () => {
    const heading = toggleMemoLinePrefix('标题', 0, 0, '## ', /^#{1,6}\s+/);
    expect(heading.value).toBe('## 标题');
    const plain = toggleMemoLinePrefix(heading.value, heading.start, heading.end, '## ', /^#{1,6}\s+/);
    expect(plain.value).toBe('标题');

    const listed = toggleMemoLinePrefix('甲\n乙', 0, 3, '- ', /^\s{0,3}[-*+]\s+/);
    expect(listed.value).toBe('- 甲\n- 乙');
  });

  it('插入行内/独立公式与图片', () => {
    expect(insertMemoFormula('', 0, 0, 'E=mc^2', false)).toMatchObject({
      value: '$E=mc^2$',
      start: 1,
      end: 7
    });
    expect(insertMemoFormula('', 0, 0, 'E=mc^2', true).value).toBe('$$\nE=mc^2\n$$');
    expect(insertMemoImage('正文', 2, 2, 'shizi-memo://asset/a.png').value).toContain(
      '![图片](shizi-memo://asset/a.png)'
    );
  });

  it('插入链接后光标落在 URL 上', () => {
    const edit = insertMemoLink('看这里', 0, 3);
    expect(edit.value).toBe('[看这里](https://)');
    expect(edit.value.slice(edit.start, edit.end)).toBe('https://');
  });

  it('链接对话框支持自定义文字与地址，并清理方括号', () => {
    const edit = insertMemoLinkText('看这里', 0, 3, '文档[一]', 'example.com');
    expect(edit.value).toBe('[文档一](example.com)');
  });

  it('插入代码块、表格、分栏、流程图与附件', () => {
    const code = insertMemoCodeBlock('正文', 2, 2, 'python');
    expect(code.value).toContain('```python\n在这里写代码\n```');
    expect(insertMemoTable('', 0, 0).value).toContain('| 列 1 | 列 2 | 列 3 |');
    expect(insertMemoColumns('', 0, 0).value).toContain('::: columns');
    expect(insertMemoColumns('', 0, 0).value).toContain('|||');
    const diagram = insertMemoDiagram('', 0, 0).value;
    expect(diagram).toContain('```mermaid');
    expect(diagram).toContain('flowchart LR');
    expect(insertMemoFile('', 0, 0, 'shizi-memo://asset/a.pdf', '说明.pdf').value).toBe(
      '[说明.pdf](shizi-memo://asset/a.pdf)'
    );
    expect(insertMemoText('', 0, 0, 'AI 回答').value).toBe('AI 回答');
  });

  it('摘要去掉新语法标记，流程图/任务/分栏占位可读', () => {
    const preview = memoPreviewText(
      '==高亮== ~~旧~~\n\n- [x] 完成\n\n::: columns\n左\n|||\n右\n:::\n\n```mermaid\nflowchart LR\nA-->B\n```'
    );
    expect(preview).toContain('高亮');
    expect(preview).toContain('旧');
    expect(preview).toContain('完成');
    expect(preview).not.toContain('==');
    expect(preview).not.toContain(':::');
  });

  it('提纲只收集代码块外的标题，并给出行号偏移', () => {
    const source = '# 一级\n\n```md\n## 代码里的假标题\n```\n\n## 二级\n### 三级';
    expect(memoHeadings(source)).toEqual([
      { level: 1, text: '一级', line: 0 },
      { level: 2, text: '二级', line: 6 },
      { level: 3, text: '三级', line: 7 }
    ]);
    expect(memoLineOffset(source, 6)).toBe(source.indexOf('## 二级'));
  });
});
