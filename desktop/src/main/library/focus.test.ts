import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateSchema } from '../migrations';
import { bindLibraryDatabase, releaseLibraryDatabase } from './db';
import {
  checkFocus,
  getFocusState,
  pauseFocus,
  resetFocus,
  setFocusMode,
  setFocusPhases,
  setFocusTimer,
  startFocus
} from './focus';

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

describe('计时器与番茄钟', () => {
  it('计时器可开始、暂停、重置', () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const start = noon.getTime();
    setFocusTimer(5, start);
    expect(getFocusState(start)).toMatchObject({ mode: 'timer', remainingMs: 300_000, running: false });
    startFocus(start);
    expect(getFocusState(start + 60_000).remainingMs).toBe(240_000);
    const paused = pauseFocus(start + 60_000);
    expect(paused).toMatchObject({ running: false, remainingMs: 240_000 });
    expect(resetFocus(start + 60_000).remainingMs).toBe(300_000);
  });

  it('计时结束写入专注记录并停下', () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const start = noon.getTime();
    setFocusTimer(1, start);
    startFocus(start);
    const finish = checkFocus(start + 60_000);
    expect(finish).toMatchObject({ mode: 'timer', seconds: 60, nextPhase: null });
    expect(getFocusState(start + 60_000)).toMatchObject({ running: false, remainingMs: 0 });
    const row = db.prepare('SELECT COUNT(*) AS count FROM focus_sessions').get() as { count: number };
    expect(row.count).toBe(1);
  });

  it('番茄钟工作结束进入短休，四轮后进入长休', () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const start = noon.getTime();
    setFocusMode('pomodoro', start);
    startFocus(start);
    const finish = checkFocus(start + 25 * 60_000);
    expect(finish).toMatchObject({ mode: 'pomodoro', phase: 'work', nextPhase: 'short' });
    const state = getFocusState(start + 25 * 60_000);
    expect(state).toMatchObject({ phase: 'short', rounds: 1, running: true });
    expect(state.todayFocusSeconds).toBe(25 * 60);
  });

  it('自定义番茄钟的工作 / 短休时长会用于下一阶段', () => {
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const start = noon.getTime();
    setFocusPhases(50, 10, 20, start);
    expect(getFocusState(start)).toMatchObject({ workMinutes: 50, shortMinutes: 10, longMinutes: 20 });
    setFocusMode('pomodoro', start);
    startFocus(start);
    const finish = checkFocus(start + 50 * 60_000);
    expect(finish).toMatchObject({ phase: 'work', nextPhase: 'short' });
    expect(getFocusState(start + 50 * 60_000).remainingMs).toBe(10 * 60_000);
  });
});
