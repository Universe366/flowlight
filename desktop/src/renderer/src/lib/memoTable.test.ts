import { describe, expect, it } from 'vitest';
import { parseMemoBlocks, serializeMemoBlocks } from './memoBlocks';

describe('memo 表格与多栏', () => {
  it('表格对齐方式可解析并写回 Markdown', () => {
    const markdown = '| 名称 | 数量 | 备注 |\n| :--- | :---: | ---: |\n| A | 2 | 好 |';
    const blocks = parseMemoBlocks(markdown);
    expect(blocks[0].type).toBe('table');
    if (blocks[0].type !== 'table') return;
    expect(blocks[0].align).toEqual(['left', 'center', 'right']);
    expect(serializeMemoBlocks(blocks)).toBe('| 名称 | 数量 | 备注 |\n| --- | :---: | ---: |\n| A | 2 | 好 |');
  });

  it('分栏支持三栏及更多栏位', () => {
    const markdown = '::: columns\nA\n\n|||\n\nB\n\n|||\n\nC\n:::';
    const blocks = parseMemoBlocks(markdown);
    expect(blocks[0].type).toBe('columns');
    if (blocks[0].type !== 'columns') return;
    expect(blocks[0].columns).toEqual(['A', 'B', 'C']);
    expect(serializeMemoBlocks(blocks)).toContain('|||');
  });
});
