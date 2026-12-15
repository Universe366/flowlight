import { buildSearchUrl, type SearchEngineId } from '../shared/searchEngines';
import { BILIBILI_HOME, bilibiliUrlFromInput } from '../shared/bilibili';

export type SearchEngine = SearchEngineId;

export interface SearchPreference {
  engine?: SearchEngine;
  customUrl?: string;
}

function searchUrl(raw: string, pref?: SearchPreference): string {
  return buildSearchUrl(pref?.engine || 'bing', raw, pref?.customUrl || '');
}

export function normalizeUrl(input: string, pref?: SearchPreference): string {
  const raw = (input || '').trim();
  if (!raw) return BILIBILI_HOME;
  if (/^https?:\/\//i.test(raw)) return raw;
  // about:blank 是内部空标签页（起始页/新标签页的宿主），不能被当成搜索词。
  if (/^about:/i.test(raw)) return raw;
  const bili = bilibiliUrlFromInput(raw);
  if (bili) return bili;
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(raw)) return `https://${raw}`;
  return searchUrl(raw, pref);
}
