import { describe, expect, it } from 'vitest';
import type { AgendaItem } from './types';
import {
  agendaNotifications,
  agendaPhase,
  formatClock,
  formatRange,
  formatRemaining,
  formatSpan,
  leadLabel,
  nextOccurrence,
  orderAgenda,
  repeatLabel
} from './agenda';

function item(overrides: Partial<AgendaItem>): AgendaItem {
  return {
    id: 1,
    kind: 'task',
    title: '任务',
    startAt: null,
    endAt: 0,
    done: false,
    startNotified: false,
    endNotified: false,
    leadMinutes: 0,
    repeat: null,
    repeatInterval: 1,
    repeatUnit: 'day',
    repeatMode: 'complete',
    group: '',
    tags: [],
    completedAt: null,
    subtasks: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  };
}

describe('formatRemaining', () => {
  it('按天 / 小时 / 分钟给出倒计时读数', () => {
    expect(formatRemaining(0)).toBe('00:00');
    expect(formatRemaining(-5000)).toBe('00:00');
    expect(formatRemaining(65_000)).toBe('01:05');
    expect(formatRemaining(3_661_000)).toBe('01:01:01');
    expect(formatRemaining(2 * 86_400_000 + 3 * 3_600_000 + 12 * 60_000)).toBe('2 天 03:12');
  });
});

describe('formatSpan', () => {
  it('任务剩余时间用中文短句', () => {
    expect(formatSpan(30_000)).toBe('不到 1 分钟');
    expect(formatSpan(25 * 60_000)).toBe('25 分钟');
    expect(formatSpan(80 * 60_000)).toBe('1 小时 20 分');
    expect(formatSpan(50 * 3_600_000)).toBe('2 天 2 小时');
  });
});

describe('formatClock / formatRange', () => {
  it('今天、明天与跨年标签', () => {
    const now = new Date(2026, 11, 13, 19, 30).getTime();
    expect(formatClock(new Date(2026, 11, 13, 21, 0).getTime(), now)).toBe('今天 21:00');
    expect(formatClock(new Date(2026, 11, 14, 9, 0).getTime(), now)).toBe('明天 09:00');
    expect(formatClock(new Date(2026, 11, 12, 8, 5).getTime(), now)).toBe('昨天 08:05');
    expect(formatClock(new Date(2027, 0, 2, 9, 0).getTime(), now)).toBe('2027年1月2日 09:00');
    expect(
      formatRange(new Date(2026, 11, 13, 14, 0).getTime(), new Date(2026, 11, 13, 16, 0).getTime(), now)
    ).toBe('今天 14:00 – 16:00');
  });
});

describe('agendaPhase', () => {
  it('任务按开始与结束分阶段，倒计时只看目标时间', () => {
    const task = item({ startAt: 1000, endAt: 2000 });
    expect(agendaPhase(task, 500)).toBe('upcoming');
    expect(agendaPhase(task, 1500)).toBe('active');
    expect(agendaPhase(task, 2500)).toBe('overdue');
    expect(agendaPhase({ ...task, done: true }, 1500)).toBe('done');
    const countdown = item({ kind: 'countdown', startAt: null, endAt: 2000 });
    expect(agendaPhase(countdown, 1500)).toBe('upcoming');
    expect(agendaPhase(countdown, 2500)).toBe('overdue');
  });
});

describe('agendaNotifications', () => {
  it('任务开始与结束各提醒一次，错过开始只补结束', () => {
    const task = item({ id: 1, startAt: 1000, endAt: 2000 });
    expect(agendaNotifications([task], 1500)).toEqual([{ id: 1, reason: 'start' }]);
    expect(agendaNotifications([{ ...task, startNotified: true }], 1500)).toEqual([]);
    expect(agendaNotifications([{ ...task, startNotified: true }], 2500)).toEqual([
      { id: 1, reason: 'end' }
    ]);
    expect(agendaNotifications([task], 2500)).toEqual([{ id: 1, reason: 'end' }]);
    expect(agendaNotifications([{ ...task, endNotified: true }], 2500)).toEqual([]);
  });

  it('倒计时只在到点时提醒，已完成或已提醒的跳过', () => {
    const countdown = item({ id: 2, kind: 'countdown', startAt: null, endAt: 2000 });
    expect(agendaNotifications([countdown], 1500)).toEqual([]);
    expect(agendaNotifications([countdown], 2000)).toEqual([{ id: 2, reason: 'end' }]);
    expect(agendaNotifications([{ ...countdown, done: true }], 2000)).toEqual([]);
  });

  it('提前提醒：任务在开始前，倒计时在目标前', () => {
    const task = item({ id: 1, startAt: 10 * 60_000, endAt: 20 * 60_000, leadMinutes: 5 });
    expect(agendaNotifications([task], 4 * 60_000)).toEqual([]);
    expect(agendaNotifications([task], 5 * 60_000)).toEqual([{ id: 1, reason: 'start' }]);
    const countdown = item({
      id: 2,
      kind: 'countdown',
      startAt: null,
      endAt: 10 * 60_000,
      leadMinutes: 5
    });
    expect(agendaNotifications([countdown], 4 * 60_000)).toEqual([]);
    expect(agendaNotifications([countdown], 5 * 60_000)).toEqual([{ id: 2, reason: 'end' }]);
  });
});

describe('leadLabel', () => {
  it('准时 / 分钟 / 小时', () => {
    expect(leadLabel(0)).toBe('准时提醒');
    expect(leadLabel(15)).toBe('提前 15 分钟');
    expect(leadLabel(60)).toBe('提前 1 小时');
  });
});

describe('nextOccurrence', () => {
  it('每天保留墙钟时间，并把过去的那一段滚到未来', () => {
    const start = new Date(2026, 11, 13, 9, 0).getTime();
    const end = new Date(2026, 11, 13, 10, 0).getTime();
    const next = nextOccurrence(start, end, 'daily', new Date(2026, 11, 13, 11, 0).getTime());
    expect(next.startAt).toBe(new Date(2026, 11, 14, 9, 0).getTime());
    expect(next.endAt).toBe(new Date(2026, 11, 14, 10, 0).getTime());
  });

  it('工作日跳过周末，周五的下一段是周一', () => {
    const friday = new Date(2026, 11, 18, 9, 0).getTime();
    const next = nextOccurrence(
      friday,
      friday + 3_600_000,
      'weekdays',
      new Date(2026, 11, 18, 10, 0).getTime()
    );
    expect(new Date(next.startAt as number).getDay()).toBe(1);
    expect(new Date(next.startAt as number).getDate()).toBe(21);
  });

  it('跨天任务按同一天数平移，结束时间仍在开始之后', () => {
    const start = new Date(2026, 11, 13, 22, 0).getTime();
    const end = new Date(2026, 11, 14, 2, 0).getTime();
    const next = nextOccurrence(start, end, 'daily', new Date(2026, 11, 14, 12, 0).getTime());
    expect(next.startAt).toBe(new Date(2026, 11, 14, 22, 0).getTime());
    expect(next.endAt).toBe(new Date(2026, 11, 15, 2, 0).getTime());
  });

  it('每月按日历推进，1 月 31 日夹到 2 月最后一天', () => {
    const start = new Date(2026, 0, 31, 9, 0).getTime();
    const end = new Date(2026, 0, 31, 10, 0).getTime();
    const next = nextOccurrence(start, end, 'monthly', new Date(2026, 0, 31, 11, 0).getTime());
    expect(next.startAt).toBe(new Date(2026, 1, 28, 9, 0).getTime());
    expect(next.endAt).toBe(new Date(2026, 1, 28, 10, 0).getTime());
  });

  it('每 N 天 / 每 N 周按间隔推进', () => {
    const start = new Date(2026, 11, 13, 9, 0).getTime();
    const end = start + 3_600_000;
    const everyTwoDays = nextOccurrence(
      start,
      end,
      'interval',
      start + 1,
      2,
      'day'
    );
    expect(everyTwoDays.startAt).toBe(new Date(2026, 11, 15, 9, 0).getTime());
    const everyThreeWeeks = nextOccurrence(
      start,
      end,
      'interval',
      start + 1,
      3,
      'week'
    );
    expect(new Date(everyThreeWeeks.startAt as number).getDate()).toBe(3);
  });
});

describe('repeatLabel', () => {
  it('每月与自定义间隔', () => {
    expect(repeatLabel('monthly')).toBe('每月');
    expect(repeatLabel('interval', 2, 'week')).toBe('每 2 周');
    expect(repeatLabel('interval', 5, 'month')).toBe('每 5 月');
  });
});

describe('orderAgenda', () => {
  it('进行中 → 未开始 → 已结束 → 已完成', () => {
    const now = 10_000;
    const active = item({ id: 1, startAt: 9_000, endAt: 20_000 });
    const upcoming = item({ id: 2, startAt: 30_000, endAt: 40_000 });
    const overdue = item({ id: 3, startAt: 1_000, endAt: 5_000 });
    const done = item({ id: 4, startAt: 1_000, endAt: 2_000, done: true });
    expect(orderAgenda([done, overdue, upcoming, active], now).map((one) => one.id)).toEqual([
      1, 2, 3, 4
    ]);
  });

  it('进行中的任务按结束时间先到先排，已完成按最近结束在前', () => {
    const now = 10_000;
    const later = item({ id: 1, startAt: 9_000, endAt: 30_000 });
    const sooner = item({ id: 2, startAt: 9_000, endAt: 15_000 });
    expect(orderAgenda([later, sooner], now).map((one) => one.id)).toEqual([2, 1]);
    const oldDone = item({ id: 3, startAt: 1_000, endAt: 2_000, done: true });
    const newDone = item({ id: 4, startAt: 1_000, endAt: 8_000, done: true });
    expect(orderAgenda([oldDone, newDone], now).map((one) => one.id)).toEqual([4, 3]);
  });
});
