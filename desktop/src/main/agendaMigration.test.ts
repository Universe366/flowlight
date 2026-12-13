import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { migrateSchema } from './migrations';
import { bindLibraryDatabase, releaseLibraryDatabase } from './library/db';
import { listAgendaItems } from './library/agenda';

const state = vi.hoisted(() => ({
  settings: { general: { petTodos: [] as Array<Record<string, unknown>> } }
}));

vi.mock('./settings', () => ({
  loadSettings: () => state.settings,
  saveSettings: (next: unknown) => {
    state.settings = next as typeof state.settings;
  }
}));

import { migratePetTodosToAgenda } from './agendaMigration';

let db: DatabaseSync;

beforeEach(() => {
  releaseLibraryDatabase();
  db = new DatabaseSync(':memory:');
  db.exec(
    "CREATE TABLE IF NOT EXISTS videos (id INTEGER PRIMARY KEY, title TEXT, url TEXT NOT NULL DEFAULT '');"
  );
  migrateSchema(db);
  bindLibraryDatabase(db, '');
});

describe('桌宠待办合并', () => {
  it('把旧待办导入任务并清空设置', () => {
    const now = Date.now();
    state.settings = {
      general: {
        petTodos: [
          { id: 1, text: '旧待办一', done: false, dueAt: now + 3_600_000 },
          { id: 2, text: '旧待办二', done: true }
        ]
      }
    };
    expect(migratePetTodosToAgenda()).toBe(2);
    const rows = listAgendaItems();
    expect(rows.map((item) => item.title)).toEqual(['旧待办一', '旧待办二']);
    expect(rows[0]).toMatchObject({ done: false, kind: 'task' });
    expect(rows[0].endNotified).toBe(false);
    expect(rows[1].done).toBe(true);
    expect(rows[1].endNotified).toBe(true);
    expect(state.settings.general.petTodos).toEqual([]);
  });

  it('没有旧待办时什么都不做', () => {
    state.settings = { general: { petTodos: [] } };
    expect(migratePetTodosToAgenda()).toBe(0);
    expect(listAgendaItems()).toHaveLength(0);
  });
});
