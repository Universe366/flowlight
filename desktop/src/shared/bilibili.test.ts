import { describe, expect, it } from 'vitest';
import { BILIBILI_HOME, bilibiliUrlFromInput, isBilibiliVideoInput } from './bilibili';

describe('Bilibili 适配层', () => {
  it('识别 BV/av 视频号并生成地址', () => {
    expect(isBilibiliVideoInput('BV1xx411c7mD')).toBe(true);
    expect(isBilibiliVideoInput('av12345')).toBe(true);
    expect(bilibiliUrlFromInput('BV1xx411c7mD')).toBe(
      'https://www.bilibili.com/video/BV1xx411c7mD'
    );
  });

  it('补全省略协议的 B 站域名', () => {
    expect(bilibiliUrlFromInput('www.bilibili.com/video/BV1xx411c7mD')).toBe(
      'https://www.bilibili.com/video/BV1xx411c7mD'
    );
    expect(bilibiliUrlFromInput('bilibili.com')).toBe('https://bilibili.com');
  });

  it('普通输入不当作 B 站地址', () => {
    expect(bilibiliUrlFromInput('example.com')).toBeNull();
    expect(bilibiliUrlFromInput('hello')).toBeNull();
    expect(BILIBILI_HOME).toBe('https://www.bilibili.com/');
  });
});
