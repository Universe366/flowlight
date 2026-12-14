import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateSchema } from '../migrations';
import { bindLibraryDatabase, releaseLibraryDatabase } from './db';
import {
  addAgendaSubtask,
  advanceScheduledAgenda,
  agendaStats,
  clearCompletedAgenda,
  createAgendaItem,
  getAgendaItem,
  importAgendaItem,
  listAgendaItems,
  markAgendaNotified,
  removeAgendaItem,
  removeAgendaSubtask,
  updateAgendaSubtask,
  updateAgendaItem
} from './agenda';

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

describe('任务与倒计时', () => {
  it('创建任务保存起止时间，创建倒计时只存目标时间', () => {
    const start = Date.now() + 60_000;
    const end = start + 3_600_000;
    const task = createAgendaItem({ kind: 'task', title: '写周报', startAt: start, endAt: end });
    expect(task).toMatchObject({
      kind: 'task',
      title: '写周报',
      startAt: start,
      endAt: end,
      done: false,
      startNotified: false,
      endNotified: false
    });

    const countdown = createAgendaItem({ kind: 'countdown', title: '泡茶', endAt: end });
    expect(countdown).toMatchObject({ kind: 'countdown', startAt: null, endAt: end });
    expect(listAgendaItems()).toHaveLength(2);
  });

  it('拒绝空名称、过去时间与倒置的时间段', () => {
    const future = Date.now() + 3_600_000;
    expect(() => createAgendaItem({ kind: 'task', title: '  ', startAt: future, endAt: future + 1000 })).toThrow(
      '请填写名称'
    );
    expect(() => createAgendaItem({ kind: 'countdown', title: '过去', endAt: Date.now() - 1000 })).toThrow(
      '结束时间要晚于现在'
    );
    expect(() =>
      createAgendaItem({ kind: 'task', title: '倒置', startAt: future + 1000, endAt: future })
    ).toThrow('开始时间要早于结束时间');
  });

  it('已完成的任务不会再补发到点提醒', () => {
    const end = Date.now() + 60_000;
    const task = createAgendaItem({ kind: 'task', title: '完成它', endAt: end });
    const done = updateAgendaItem(task.id, { done: true });
    expect(done).toMatchObject({ done: true, endNotified: true });
    const reopened = updateAgendaItem(task.id, { done: false });
    expect(reopened).toMatchObject({ done: false, endNotified: false });
  });

  it('改时间会重置提醒标记，开始时间已过则直接视为已提醒', () => {
    const start = Date.now() + 60_000;
    const end = start + 60_000;
    const task = createAgendaItem({ kind: 'task', title: '改期', startAt: start, endAt: end });
    markAgendaNotified(task.id, 'start');
    markAgendaNotified(task.id, 'end');
    const moved = updateAgendaItem(task.id, { startAt: Date.now() - 60_000, endAt: Date.now() + 120_000 });
    expect(moved).toMatchObject({ startNotified: true, endNotified: false });
    expect(moved?.startAt).toBeLessThan(Date.now());
    expect(moved?.endAt).toBeGreaterThan(Date.now());
  });

  it('改标题不影响提醒标记，删除后查不到', () => {
    const future = Date.now() + 3_600_000;
    const task = createAgendaItem({ kind: 'task', title: '旧标题', startAt: future, endAt: future + 1000 });
    const renamed = updateAgendaItem(task.id, { title: '新标题' });
    expect(renamed).toMatchObject({ title: '新标题', startNotified: false, endNotified: false });
    expect(removeAgendaItem(task.id)).toBe(true);
    expect(getAgendaItem(task.id)).toBeNull();
    expect(listAgendaItems()).toHaveLength(0);
  });

  it('更新不存在的条目返回 null', () => {
    expect(updateAgendaItem(999, { title: '不存在' })).toBeNull();
  });

  it('提前提醒与重复规则会落库，倒计时不保存重复', () => {
    const future = Date.now() + 3_600_000;
    const task = createAgendaItem({
      kind: 'task',
      title: '每日站会',
      startAt: future,
      endAt: future + 900_000,
      leadMinutes: 10,
      repeat: 'daily'
    });
    expect(task).toMatchObject({ leadMinutes: 10, repeat: 'daily' });
    const countdown = createAgendaItem({
      kind: 'countdown',
      title: '泡茶',
      endAt: future,
      leadMinutes: 5,
      repeat: 'daily'
    });
    expect(countdown).toMatchObject({ leadMinutes: 5, repeat: null });
  });

  it('倒计时目标落在提前提醒窗口内时，不会把提醒直接吞掉', () => {
    const countdown = createAgendaItem({
      kind: 'countdown',
      title: '三分钟后',
      endAt: Date.now() + 3 * 60_000,
      leadMinutes: 5
    });
    expect(countdown.endNotified).toBe(false);
  });

  it('重复任务完成后生成下一段，旧记录保留为已完成', () => {
    const start = Date.now() + 24 * 3_600_000;
    const end = start + 3_600_000;
    const task = createAgendaItem({
      kind: 'task',
      title: '每日复盘',
      startAt: start,
      endAt: end,
      repeat: 'daily'
    });
    const done = updateAgendaItem(task.id, { done: true });
    expect(done).toMatchObject({ done: true });
    const rows = listAgendaItems().filter((item) => item.title === '每日复盘');
    expect(rows).toHaveLength(2);
    const next = rows.find((item) => !item.done);
    const expectedStart = new Date(start);
    expectedStart.setDate(expectedStart.getDate() + 1);
    expect(next).toMatchObject({
      startAt: expectedStart.getTime(),
      endAt: expectedStart.getTime() + 3_600_000,
      repeat: 'daily'
    });
  });

  it('重复任务完成/取消/再完成不会生成多份下一段', () => {
    const start = Date.now() + 24 * 3_600_000;
    const end = start + 3_600_000;
    const task = createAgendaItem({
      kind: 'task',
      title: '不重复生成',
      startAt: start,
      endAt: end,
      repeat: 'daily'
    });
    updateAgendaItem(task.id, { done: true });
    updateAgendaItem(task.id, { done: false });
    updateAgendaItem(task.id, { done: true });
    const rows = listAgendaItems().filter((item) => item.title === '不重复生成');
    expect(rows).toHaveLength(2);
  });

  it('清除已完成只影响当前类型', () => {
    const future = Date.now() + 3_600_000;
    const task = createAgendaItem({ kind: 'task', title: '已完成任务', endAt: future });
    const countdown = createAgendaItem({ kind: 'countdown', title: '已完成倒计时', endAt: future });
    createAgendaItem({ kind: 'task', title: '未完成任务', endAt: future + 1_000 });
    updateAgendaItem(task.id, { done: true });
    updateAgendaItem(countdown.id, { done: true });
    expect(clearCompletedAgenda('task')).toBe(1);
    expect(listAgendaItems().map((item) => item.title)).toEqual([
      '已完成倒计时',
      '未完成任务'
    ]);
  });

  it('分组、标签与重复方式随条目保存', () => {
    const future = Date.now() + 3_600_000;
    const task = createAgendaItem({
      kind: 'task',
      title: '带分组标签',
      endAt: future,
      group: '工作',
      tags: ['周报', '重要', '周报'],
      repeat: 'daily',
      repeatMode: 'schedule'
    });
    expect(task).toMatchObject({ repeatInterval: 1, repeatUnit: 'day' });
    expect(task).toMatchObject({
      group: '工作',
      tags: ['周报', '重要'],
      repeat: 'daily',
      repeatMode: 'schedule'
    });
    const silent = createAgendaItem({ kind: 'task', title: '静默任务', endAt: future, silent: true });
    expect(silent).toMatchObject({ startNotified: true, endNotified: true });
  });

  it('子任务可增删改，父任务完成时一并勾选', () => {
    const future = Date.now() + 3_600_000;
    const task = createAgendaItem({ kind: 'task', title: '父任务', endAt: future });
    const first = addAgendaSubtask(task.id, '第一步');
    const second = addAgendaSubtask(task.id, '第二步');
    expect(getAgendaItem(task.id)?.subtasks).toHaveLength(2);
    expect(updateAgendaSubtask(first.id, { done: true })?.done).toBe(true);
    expect(updateAgendaSubtask(second.id, { title: '改过的第二步' })?.title).toBe('改过的第二步');
    updateAgendaItem(task.id, { done: true });
    expect(getAgendaItem(task.id)?.subtasks.every((item) => item.done)).toBe(true);
    expect(removeAgendaSubtask(first.id)).toBe(true);
    expect(getAgendaItem(task.id)?.subtasks).toHaveLength(1);
  });

  it('到点自动重复会生成下一段并保留旧记录', () => {
    const now = Date.now();
    const oldStart = now - 2 * 86_400_000;
    const oldEnd = oldStart + 3_600_000;
    importAgendaItem({
      kind: 'task',
      title: '每日自动',
      startAt: oldStart,
      endAt: oldEnd,
      repeat: 'daily',
      repeatMode: 'schedule'
    });
    expect(advanceScheduledAgenda(now)).toBe(1);
    const rows = listAgendaItems().filter((item) => item.title === '每日自动');
    expect(rows).toHaveLength(2);
    expect(rows.some((item) => item.done)).toBe(true);
    expect(rows.some((item) => !item.done && item.endAt > now)).toBe(true);
    // 再扫一次不应该继续生成。
    expect(advanceScheduledAgenda(now)).toBe(0);
  });

  it('子任务支持多层嵌套并级联删除', () => {
    const future = Date.now() + 3_600_000;
    const task = createAgendaItem({ kind: 'task', title: '多层', endAt: future });
    const root = addAgendaSubtask(task.id, '第一层');
    const child = addAgendaSubtask(task.id, '第二层', root.id);
    addAgendaSubtask(task.id, '第三层', child.id);
    const tree = getAgendaItem(task.id)?.subtasks || [];
    expect(tree[0].title).toBe('第一层');
    expect(tree[0].children[0].title).toBe('第二层');
    expect(tree[0].children[0].children[0].title).toBe('第三层');
    expect(removeAgendaSubtask(root.id)).toBe(true);
    expect(getAgendaItem(task.id)?.subtasks).toHaveLength(0);
  });

  it('统计按本地日期汇总完成数与专注秒数', () => {
    const now = Date.now();
    const task = createAgendaItem({ kind: 'task', title: '今天完成', endAt: now + 60_000 });
    updateAgendaItem(task.id, { done: true });
    const countdown = createAgendaItem({
      kind: 'countdown',
      title: '倒计时',
      endAt: Date.now() + 10 * 60_000
    });
    updateAgendaItem(countdown.id, { done: true });
    db.prepare(
      'INSERT INTO focus_sessions (mode, phase, started_at, ended_at, seconds, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('timer', 'work', now - 60_000, now, 300, now);
    const stats = agendaStats(now);
    const today = stats.days[stats.days.length - 1];
    expect(today.tasksDone).toBe(1);
    expect(today.countdownsDone).toBe(1);
    expect(today.countdownSeconds).toBeGreaterThanOrEqual(590);
    expect(stats.todayCountdownSeconds).toBeGreaterThanOrEqual(590);
    expect(today.focusSeconds).toBe(300);
    expect(stats.todayFocusSeconds).toBe(300);
  });
});
