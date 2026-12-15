import type { SearchEngineId } from '../shared/searchEngines';
import { BILIBILI_HOME } from '../shared/bilibili';
import { resolveBrowserInput } from '../shared/browserInput';

export type SearchEngine = SearchEngineId;

export interface SearchPreference {
  engine?: SearchEngine;
  customUrl?: string;
}

export function normalizeUrl(input: string, pref?: SearchPreference): string {
  const raw = (input || '').trim();
  if (!raw) return BILIBILI_HOME;
  return resolveBrowserInput(raw, {
    engine: pref?.engine || 'bing',
    customUrl: pref?.customUrl || ''
  })?.target || raw;
}
