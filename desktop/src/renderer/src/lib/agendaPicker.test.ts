import { describe, expect, it } from 'vitest';
import {
  addLocalDays, atLocalTime, buildMonthGrid, durationTarget, friendlyDate, friendlyDateTime, minuteChoices,
  nextMonday, setDateKeepTime, setTimeKeepDate, splitDuration, startOfLocalDay
} from './agendaPicker';

const NOW = new Date(2026, 11, 15, 10, 30, 0, 0).getTime(); // 2026-12-15 周二 10:30（本地时间）

describe('任务/倒计时友好时间', () => {
  it('今天/明天/后天/本周内与跨年标签', () => {
    expect(friendlyDateTime(NOW, NOW)).toBe('今天 10:30');
    expect(friendlyDateTime(atLocalTime(NOW, 1, 9), NOW)).toBe('明天 09:00');
    expect(friendlyDateTime(atLocalTime(NOW, 2, 9), NOW)).toBe('后天 09:00');
    expect(friendlyDateTime(atLocalTime(NOW, 5, 9), NOW)).toBe('12月20日 周日 09:00');
    expect(friendlyDateTime(new Date(2027, 0, 2, 9, 5).getTime(), NOW)).toBe('2027年1月2日 周六 09:05');
    expect(friendlyDateTime(NaN)).toBe('未设置');
    expect(friendlyDate(atLocalTime(NOW, 1, 9), NOW)).toBe('明天');
  });

  it('月历以周一开头并覆盖 42 格', () => {
    const cells = buildMonthGrid(2026, 11);
    expect(cells).toHaveLength(42);
    expect(cells[0].day).toBe(30); // 2026-11-30 周一
    expect(cells[0].inMonth).toBe(false);
    expect(cells[1].day).toBe(1);
    expect(cells[1].inMonth).toBe(true);
    expect(cells[1].weekday).toBe(2); // 周二
    expect(cells.filter((cell) => cell.inMonth)).toHaveLength(31);
  });

  it('只换日期或只换时间时另一部分保持不变', () => {
    const next = setDateKeepTime(NOW, 2027, 0, 5);
    const date = new Date(next);
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes()])
      .toEqual([2027, 0, 5, 10, 30]);
    const later = new Date(setTimeKeepDate(next, 21, 5));
    expect([later.getFullYear(), later.getMonth(), later.getDate(), later.getHours(), later.getMinutes()])
      .toEqual([2027, 0, 5, 21, 5]);
  });

  it('时长换算：分钟 ↔ 天/小时/分钟', () => {
    expect(durationTarget(NOW, 0, 1, 30)).toBe(NOW + 90 * 60_000);
    expect(durationTarget(NOW, 2, 3, 4)).toBe(NOW + (2 * 1440 + 3 * 60 + 4) * 60_000);
    expect(splitDuration(1500)).toEqual({ days: 1, hours: 1, minutes: 0 });
    expect(splitDuration(0)).toEqual({ days: 0, hours: 0, minutes: 0 });
  });

  it('下周一与快捷时间、分钟选项', () => {
    expect(friendlyDate(nextMonday(NOW), NOW)).toBe('12月21日 周一');
    expect(nextMonday(nextMonday(NOW))).toBeGreaterThan(nextMonday(NOW));
    expect(atLocalTime(NOW, 1, 9)).toBe(new Date(2026, 11, 16, 9, 0, 0, 0).getTime());
    expect(minuteChoices(30)).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]);
    expect(minuteChoices(32)).toContain(32);
    expect(startOfLocalDay(NOW)).toBe(new Date(2026, 11, 15, 0, 0, 0, 0).getTime());
    expect(addLocalDays(NOW, 1)).toBe(new Date(2026, 11, 16, 10, 30, 0, 0).getTime());
  });
});
