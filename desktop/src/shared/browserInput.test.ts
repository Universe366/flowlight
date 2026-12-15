import { describe, expect, it } from 'vitest';
import { resolveBrowserInput } from './browserInput';

describe('browserInput 统一输入解析', () => {
  it('B 站视频号/域名转 URL', () => {
    expect(resolveBrowserInput('BV1xx411c7mD', { engine: 'bing' })).toEqual({
      kind: 'url',
      target: 'https://www.bilibili.com/video/BV1xx411c7mD'
    });
    expect(resolveBrowserInput('www.bilibili.com/video/1', { engine: 'bing' })?.target).toBe(
      'https://www.bilibili.com/video/1'
    );
  });

  it('普通域名补 https，非网址走搜索', () => {
    expect(resolveBrowserInput('example.com/a', { engine: 'bing' })?.target).toBe('https://example.com/a');
    expect(resolveBrowserInput('你好', { engine: 'custom', customUrl: 'https://s.test/?q={q}' })).toEqual({
      kind: 'search',
      target: 'https://s.test/?q=%E4%BD%A0%E5%A5%BD'
    });
    expect(resolveBrowserInput('   ', { engine: 'bing' })).toBeNull();
  });
});
