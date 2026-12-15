import { buildSearchUrl, type SearchEngineId } from './searchEngines';
import { bilibiliUrlFromInput } from './bilibili';

export interface BrowserInputOptions {
  engine: SearchEngineId;
  customUrl?: string;
}

export interface BrowserInputResolution {
  kind: 'url' | 'search';
  target: string;
}

/**
 * 地址栏输入统一解析：主窗口与随身窗口共用，B 站适配层也在这里汇合。
 * 返回 null 表示空输入。
 */
export function resolveBrowserInput(
  input: string,
  options: BrowserInputOptions
): BrowserInputResolution | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^about:/i.test(raw)) return { kind: 'url', target: raw };
  if (/^https?:\/\//i.test(raw)) return { kind: 'url', target: raw };
  const bili = bilibiliUrlFromInput(raw);
  if (bili) return { kind: 'url', target: bili };
  if (
    /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(raw) ||
    /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|:|$)/i.test(raw)
  ) {
    return { kind: 'url', target: 'https://' + raw };
  }
  return {
    kind: 'search',
    target: buildSearchUrl(options.engine, raw, options.customUrl || '')
  };
}
