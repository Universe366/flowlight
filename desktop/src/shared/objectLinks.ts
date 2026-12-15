export type ObjectLinkKind = 'memo' | 'agenda' | 'whiteboard' | 'transfer' | 'video' | 'web';

export interface ParsedObjectLink {
  kind: ObjectLinkKind;
  id: string;
}

export const OBJECT_LINK_KINDS: Record<ObjectLinkKind, string> = {
  memo: '笔记',
  agenda: '任务与倒计时',
  whiteboard: '白板',
  transfer: '中转站',
  video: '资料库视频',
  web: '网页'
};

const KIND_SET = new Set<string>(Object.keys(OBJECT_LINK_KINDS));

/** 生成内部对象链接（用于笔记、对话、任务之间互相引用；宿主按 kind + id 打开）。 */
export function buildObjectLink(kind: ObjectLinkKind, id: string | number): string {
  return 'shizi://' + kind + '/' + encodeURIComponent(String(id));
}

export function parseObjectLink(uri: string): ParsedObjectLink | null {
  try {
    const parsed = new URL(String(uri || '').trim());
    if (parsed.protocol !== 'shizi:') return null;
    const kind = parsed.hostname.toLowerCase();
    if (!KIND_SET.has(kind)) return null;
    const id = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
    if (!id) return null;
    return { kind: kind as ObjectLinkKind, id };
  } catch {
    return null;
  }
}
