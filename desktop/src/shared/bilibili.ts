/** B 站集成适配层：浏览器核心只通过这里识别 B 站地址/视频号与默认首页。 */
export const BILIBILI_HOME = 'https://www.bilibili.com/';

export function isBilibiliVideoInput(text: string): boolean {
  return /^(BV[0-9A-Za-z]{10}|av\d+)$/i.test(String(text || '').trim());
}

export function bilibiliVideoUrl(input: string): string {
  return 'https://www.bilibili.com/video/' + String(input || '').trim();
}

export function isBilibiliHost(raw: string): boolean {
  return /^(www\.)?bilibili\.com(\/|$)/i.test(String(raw || '').trim());
}

/** 把 B 站输入（BV/av 号或省略协议的 bilibili.com）转成完整 URL；不是 B 站输入返回 null。 */
export function bilibiliUrlFromInput(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (isBilibiliVideoInput(raw)) return bilibiliVideoUrl(raw);
  if (isBilibiliHost(raw)) return 'https://' + raw;
  return null;
}
