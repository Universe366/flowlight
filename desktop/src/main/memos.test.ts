import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateSchema } from './migrations';
import { bindLibraryDatabase, releaseLibraryDatabase } from './library/db';
import { createMemo, listMemos, removeMemo, updateMemo } from './library/memos';

let db: DatabaseSync;

beforeEach(() => {
  releaseLibraryDatabase();
  db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE IF NOT EXISTS videos (id INTEGER PRIMARY KEY, title TEXT, url TEXT NOT NULL DEFAULT '');");
  migrateSchema(db);
  bindLibraryDatabase(db, '');
});

describe('便签', () => {
  it('创建、更新、置顶排序与删除', () => {
    const first = createMemo({ title: '第一条', content: 'hello' });
    const second = createMemo({ title: '第二条', content: 'world' });
    expect(listMemos().map((memo) => memo.title)).toEqual(['第二条', '第一条']);

    updateMemo(first.id, { pinned: true, color: 'pink' });
    const rows = listMemos();
    expect(rows[0].id).toBe(first.id);
    expect(rows[0]).toMatchObject({ pinned: true, color: 'pink', content: 'hello' });

    const edited = updateMemo(second.id, { title: '改过', content: 'new body' });
    expect(edited).toMatchObject({ title: '改过', content: 'new body' });

    expect(removeMemo(first.id)).toBe(true);
    expect(listMemos().map((memo) => memo.id)).toEqual([second.id]);
  });

  it('标题/内容长度受限，颜色非法时回退为黄色', () => {
    const memo = createMemo({ title: 'x'.repeat(300), content: 'y'.repeat(10), color: 'space' as never });
    expect(memo.title).toHaveLength(200);
    expect(memo.color).toBe('yellow');
  });
});
