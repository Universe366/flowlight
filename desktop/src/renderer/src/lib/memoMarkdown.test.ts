import { describe, expect, it } from 'vitest';
import {
  insertMemoFormula,
  insertMemoImage,
  insertMemoLink,
  memoCharCount,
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
});
