import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { WhiteboardMeta, WhiteboardRecord } from '../shared/types';

interface WhiteboardFile {
  version: number;
  boards: WhiteboardRecord[];
}

const MAX_DATA_LENGTH = 40 * 1024 * 1024;

function storeFile(): string {
  return path.join(app.getPath('userData'), 'whiteboards.json');
}

function readStore(): WhiteboardFile {
  try {
    const raw = fs.readFileSync(storeFile(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<WhiteboardFile>;
    if (parsed && Array.isArray(parsed.boards)) {
      return {
        version: 1,
        boards: parsed.boards.filter((item): item is WhiteboardRecord =>
          Boolean(item && typeof item.id === 'string' && typeof item.data === 'string')
        )
      };
    }
  } catch {
    // 文件不存在或损坏时从空白开始
  }
  return { version: 1, boards: [] };
}

function writeStore(store: WhiteboardFile): void {
  const target = storeFile();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = target + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(store), 'utf8');
  fs.renameSync(temp, target);
}

function toMeta(record: WhiteboardRecord): WhiteboardMeta {
  return { id: record.id, name: record.name, updatedAt: record.updatedAt };
}

export function listWhiteboards(): WhiteboardMeta[] {
  return readStore().boards
    .map(toMeta)
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

export function loadWhiteboard(id: string): WhiteboardRecord | null {
  const record = readStore().boards.find((item) => item.id === id);
  return record ? { ...record } : null;
}

export function saveWhiteboard(input: Partial<WhiteboardRecord> & { data: string }): WhiteboardMeta {
  const data = String(input.data || '');
  if (!data.trim()) throw new Error('白板内容为空');
  if (data.length > MAX_DATA_LENGTH) throw new Error('白板内容过大');
  const store = readStore();
  const existing = typeof input.id === 'string' ? store.boards.find((item) => item.id === input.id) : undefined;
  const record: WhiteboardRecord = {
    id: existing?.id || (typeof input.id === 'string' && input.id ? input.id : `wb-${crypto.randomUUID()}`),
    name: String(input.name || existing?.name || '未命名白板').trim().slice(0, 80) || '未命名白板',
    updatedAt: Date.now(),
    data
  };
  if (existing) {
    store.boards = store.boards.map((item) => (item.id === record.id ? record : item));
  } else {
    store.boards.unshift(record);
  }
  writeStore(store);
  return toMeta(record);
}

export function deleteWhiteboard(id: string): boolean {
  const store = readStore();
  const next = store.boards.filter((item) => item.id !== id);
  if (next.length === store.boards.length) return false;
  store.boards = next;
  writeStore(store);
  return true;
}
