/** 随身窗口便签：SQLite 持久化，跟 library.db 一起备份。 */
import type { MemoColor, MemoInput, MemoItem, MemoPatch } from '../../shared/types';
import { requireDb } from './db';

interface MemoRow {
  id: number;
  title: string;
  content: string;
  color: string;
  pinned: number;
  created_at: number;
  updated_at: number;
}

const COLORS: MemoColor[] = ['yellow', 'pink', 'blue', 'green', 'purple', 'gray'];
const MAX_TITLE = 200;
const MAX_CONTENT = 200_000;

function toColor(value: unknown): MemoColor {
  return COLORS.includes(value as MemoColor) ? (value as MemoColor) : 'yellow';
}

function toMemo(row: MemoRow): MemoItem {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    color: toColor(row.color),
    pinned: row.pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function getRow(id: number): MemoRow {
  const row = requireDb().prepare('SELECT * FROM memos WHERE id = ?').get(id) as MemoRow | undefined;
  if (!row) throw new Error('这条便签已经不在了');
  return row;
}

export function listMemos(): MemoItem[] {
  const rows = requireDb()
    .prepare('SELECT * FROM memos ORDER BY pinned DESC, updated_at DESC, id DESC')
    .all() as unknown as MemoRow[];
  return rows.map(toMemo);
}

export function createMemo(input: MemoInput = {}): MemoItem {
  const now = Date.now();
  const title = String(input.title ?? '').slice(0, MAX_TITLE);
  const content = String(input.content ?? '').slice(0, MAX_CONTENT);
  const color = toColor(input.color);
  const pinned = input.pinned === true ? 1 : 0;
  const result = requireDb()
    .prepare(
      'INSERT INTO memos (title, content, color, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(title, content, color, pinned, now, now);
  const id = Number(result.lastInsertRowid);
  return toMemo(getRow(id));
}

export function updateMemo(id: number, patch: MemoPatch): MemoItem {
  const current = getRow(id);
  const title =
    patch.title === undefined
      ? current.title
      : String(patch.title).slice(0, MAX_TITLE);
  const content =
    patch.content === undefined
      ? current.content
      : String(patch.content).slice(0, MAX_CONTENT);
  const color = patch.color === undefined ? toColor(current.color) : toColor(patch.color);
  const pinned = patch.pinned === undefined ? current.pinned : patch.pinned ? 1 : 0;
  const now = Date.now();
  requireDb()
    .prepare(
      'UPDATE memos SET title = ?, content = ?, color = ?, pinned = ?, updated_at = ? WHERE id = ?'
    )
    .run(title, content, color, pinned, now, id);
  return toMemo(getRow(id));
}

export function removeMemo(id: number): boolean {
  const result = requireDb().prepare('DELETE FROM memos WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}
