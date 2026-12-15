/** 任务/倒计时选择器的纯函数：人类可读的时间标签、月历网格与时长换算。 */

const MINUTE = 60_000;
const DAY = 86_400_000;
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function startOfLocalDay(ts: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function addLocalDays(ts: number, days: number): number {
  const date = new Date(ts);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** 在指定日期的本地 hour:minute；dayOffset 相对 now 的自然日。 */
export function atLocalTime(now: number, dayOffset: number, hour: number, minute = 0): number {
  const base = new Date(startOfLocalDay(now));
  base.setDate(base.getDate() + dayOffset);
  base.setHours(hour, minute, 0, 0);
  return base.getTime();
}

/** 下一个周一（今天就是周一则取 7 天后），用于「下周一」快捷按钮。 */
export function nextMonday(now: number): number {
  const date = new Date(now);
  const weekday = date.getDay();
  const delta = ((1 - weekday + 7) % 7) || 7;
  return atLocalTime(now, delta, 0, 0);
}

/** 友好时间：今天 14:30 / 明天 09:00 / 12月20日 周六 09:00 / 跨年带年份。 */
export function friendlyDateTime(ts: number, now = Date.now()): string {
  if (!Number.isFinite(ts)) return '未设置';
  const date = new Date(ts);
  const current = new Date(now);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const dayDiff = Math.round((startOfLocalDay(ts) - startOfLocalDay(now)) / DAY);
  if (dayDiff === 0) return `今天 ${time}`;
  if (dayDiff === 1) return `明天 ${time}`;
  if (dayDiff === 2) return `后天 ${time}`;
  if (dayDiff === -1) return `昨天 ${time}`;
  const monthDay = `${date.getMonth() + 1}月${date.getDate()}日 周${WEEKDAYS[date.getDay()]}`;
  if (date.getFullYear() === current.getFullYear()) return `${monthDay} ${time}`;
  return `${date.getFullYear()}年${monthDay} ${time}`;
}

/** 只显示日期（不含时间），用于快捷按钮的辅助文案。 */
export function friendlyDate(ts: number, now = Date.now()): string {
  const text = friendlyDateTime(ts, now);
  return text.replace(/ \d{2}:\d{2}$/, '');
}

export interface MonthCell {
  ts: number;
  day: number;
  inMonth: boolean;
  weekday: number;
}

/** 以周一为一周开始，生成 6×7 月历网格；每格是本地零点时间戳。 */
export function buildMonthGrid(year: number, month: number): MonthCell[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const cells: MonthCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(year, month, 1 - offset + index);
    cells.push({
      ts: new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(),
      day: date.getDate(),
      inMonth: date.getMonth() === month,
      weekday: date.getDay()
    });
  }
  return cells;
}

/** 只换日期，保留当前时分。 */
export function setDateKeepTime(ts: number, year: number, month: number, day: number): number {
  const current = new Date(ts);
  const next = new Date(year, month, day, current.getHours(), current.getMinutes(), 0, 0);
  return next.getTime();
}

/** 只换时分，保留当前日期。 */
export function setTimeKeepDate(ts: number, hours: number, minutes: number): number {
  const next = new Date(ts);
  next.setHours(hours, minutes, 0, 0);
  return next.getTime();
}

/** 从现在起的时长（天/小时/分钟）→ 目标时间戳。 */
export function durationTarget(now: number, days: number, hours: number, minutes: number): number {
  return now + (Math.max(0, days) * 1440 + Math.max(0, hours) * 60 + Math.max(0, minutes)) * MINUTE;
}

/** 分钟总数 → 天/小时/分钟，用于「指定时间」切到「按持续时长」时尽量保留时长。 */
export function splitDuration(totalMinutes: number): { days: number; hours: number; minutes: number } {
  const total = Math.max(0, Math.round(Number(totalMinutes) || 0));
  return {
    days: Math.floor(total / 1440),
    hours: Math.floor((total % 1440) / 60),
    minutes: total % 60
  };
}

/** 分钟内选项：每 5 分钟一档，并保留当前值，避免打开面板时时间被悄悄改掉。 */
export function minuteChoices(current: number): number[] {
  const set = new Set<number>();
  for (let value = 0; value < 60; value += 5) set.add(value);
  if (Number.isFinite(current) && current >= 0 && current < 60) set.add(Math.round(current));
  return [...set].sort((a, b) => a - b);
}
