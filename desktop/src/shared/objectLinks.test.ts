import { describe, expect, it } from 'vitest';
import { buildObjectLink, parseObjectLink } from './objectLinks';

describe('objectLinks', () => {
  it('生成并解析内部对象链接', () => {
    const memo = buildObjectLink('memo', 12);
    expect(memo).toBe('shizi://memo/12');
    expect(parseObjectLink(memo)).toEqual({ kind: 'memo', id: '12' });
  });

  it('支持 URL 作为网页对象 id 并正确编码', () => {
    const link = buildObjectLink('web', 'https://example.com/a?b=1&c=2');
    expect(parseObjectLink(link)).toEqual({ kind: 'web', id: 'https://example.com/a?b=1&c=2' });
  });

  it('拒绝非本程序链接与未知类型', () => {
    expect(parseObjectLink('https://example.com')).toBeNull();
    expect(parseObjectLink('shizi://unknown/1')).toBeNull();
    expect(parseObjectLink('shizi://memo/')).toBeNull();
  });
});
