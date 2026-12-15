import { describe, expect, it } from 'vitest';
import {
  blockToolbarValue, convertTextBlock, findMemoBlock, memoBlocksOutline, parseMemoBlocks, serializeMemoBlocks,
  updateMemoBlockDeep
} from './memoBlocks';
import type { MemoBlock } from './memoBlocks';

const SAMPLE = [
  '# 一级标题',
  '',
  '正文 **粗体** 与 ==高亮==',
  '',
  '- 列表项',
  '- [x] 已完成',
  '- [ ] 待办',
  '',
  '```js',
  'const answer = 42;',
  '```',
  '',
  '$$',
  'E = mc^2',
  '$$',
  '',
  '::: columns',
  '左侧 **内容**',
  '',
  '|||',
  '',
  '## 右侧标题',
  '右侧正文',
  ':::',
  '',
  '| A | B |',
  '| --- | --- |',
  '| 1 | 2 |',
  '',
  '![图片](shizi-memo://asset/a.png)',
  '',
  '[说明.pdf](shizi-memo://asset/b.pdf)',
  '',
  '```mermaid',
  'flowchart LR',
  '  A --> B',
  '```',
  '',
  '---'
].join('\n');

function signature(blocks: MemoBlock[]): unknown {
  return blocks.map((block) => {
    if (block.type === 'columns') {
      return { type: block.type, columns: block.columns.map((column) => signature(parseMemoBlocks(column))) };
    }
    const { id: _id, ...rest } = block;
    return rest;
  });
}

describe('笔记块模型', () => {
  it('Markdown → 块 → Markdown → 块语义不变', () => {
    const blocks = parseMemoBlocks(SAMPLE);
    expect(blocks.map((block) => block.type)).toEqual([
      'heading', 'paragraph', 'bullet', 'task', 'task', 'code', 'formula', 'columns', 'table', 'image', 'file', 'diagram', 'hr'
    ]);
    const markdown = serializeMemoBlocks(blocks);
    expect(markdown).toContain('::: columns');
    expect(markdown).toContain('|||');
    expect(markdown).toContain('```mermaid');
    expect(markdown).toContain('$$\nE = mc^2\n$$');
    expect(signature(parseMemoBlocks(markdown))).toEqual(signature(blocks));
  });

  it('分栏拆成两栏并保留内部 Markdown', () => {
    const columns = parseMemoBlocks(SAMPLE).find((block) => block.type === 'columns');
    expect(columns?.type).toBe('columns');
    if (columns?.type === 'columns') {
      expect(columns.columns).toHaveLength(2);
      expect(columns.columns[0]).toContain('左侧 **内容**');
      expect(columns.columns[1]).toContain('## 右侧标题');
    }
  });

  it('空文档/无法识别的行不会丢失内容', () => {
    expect(parseMemoBlocks('')).toEqual([]);
    const blocks = parseMemoBlocks('普通一行\n::: weird\n> 引用');
    expect(blocks.map((block) => block.type)).toEqual(['paragraph', 'paragraph', 'quote']);
    expect(serializeMemoBlocks(blocks)).toContain('普通一行');
  });

  it('递归更新分栏内的子块，并可提取大纲', () => {
    const blocks = parseMemoBlocks('::: columns\n左栏\n|||\n## 右栏标题\n右栏正文\n:::');
    const columns = blocks[0];
    expect(columns.type).toBe('columns');
    const outline = memoBlocksOutline(blocks);
    expect(outline).toHaveLength(1);
    expect(outline[0].text).toBe('右栏标题');
    const target = findMemoBlock(blocks, outline[0].id);
    expect(target?.type).toBe('heading');
    const result = updateMemoBlockDeep(blocks, outline[0].id, (block) => ({ ...block, text: '改过的标题' } as MemoBlock));
    expect(result.changed).toBe(true);
    expect(memoBlocksOutline(result.blocks)[0].text).toBe('改过的标题');
  });

  it('段落样式下拉返回值与转换结果正确', () => {
    const paragraph = parseMemoBlocks('正文')[0];
    if (paragraph.type !== 'paragraph') throw new Error('expected paragraph');
    expect(blockToolbarValue(paragraph)).toBe('paragraph');
    expect(convertTextBlock(paragraph, 'h2')).toMatchObject({ type: 'heading', level: 2, text: '正文' });
    const h1 = convertTextBlock(paragraph, 'h1');
    expect(blockToolbarValue(h1)).toBe('h1');
    const task = convertTextBlock(paragraph, 'task');
    expect(blockToolbarValue(task)).toBe('task');
    expect(task).toMatchObject({ type: 'task', checked: false });
    const code = convertTextBlock(paragraph, 'code');
    expect(code).toMatchObject({ type: 'code', text: '正文' });
    expect(blockToolbarValue(code)).toBe('code');
    const image = parseMemoBlocks('![a](shizi-memo://asset/a.png)')[0];
    expect(blockToolbarValue(image)).toBe('');
  });
});
