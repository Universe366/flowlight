/** 随身窗口「任务 / 倒计时」的纯函数：排序、阶段、剩余时间与到点提醒。 */
import type { AgendaItem, AgendaRepeat, AgendaRepeatUnit, FocusPhase } from './types';

const MINUTE = 60_000;

/** 与表单里的下拉选项共用，顺序即显示顺序。 */
export const AGENDA_LEAD_OPTIONS = [0, 5, 10, 15, 30, 60];

export const FOCUS_PHASE_SECONDS: Record<FocusPhase, number> = {
  work: 25 * 60,
  short: 5 * 60,
  long: 15 * 60
};

export const FOCUS_PHASE_LABELS: Record<FocusPhase, string> = {
  work: '专注',
  short: '短休',
  long: '长休'
};

export function nextFocusPhase(phase: FocusPhase, rounds: number): FocusPhase {
  if (phase !== 'work') return 'work';
  return rounds > 0 && rounds % 4 === 0 ? 'long' : 'short';
}

export function formatFocusClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`;
}

export type AgendaPhase = 'upcoming' | 'active' | 'overdue' | 'done';

export interface AgendaNotification {
  id: number;
  reason: 'start' | 'end';
}

/** 任务：未开始 / 进行中 / 已结束；倒计时：未到点 / 时间到。 */
export function agendaPhase(item: AgendaItem, now = Date.now()): AgendaPhase {
  if (item.done) return 'done';
  if (item.kind === 'task') {
    if (item.startAt !== null && now < item.startAt) return 'upcoming';
    return now < item.endAt ? 'active' : 'overdue';
  }
  return now < item.endAt ? 'upcoming' : 'overdue';
}

/** 倒计时的大号读数：`03:12:45`，超过一天显示 `2 天 03:12`。 */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  if (days > 0) return `${days} 天 ${pad(hours)}:${pad(minutes)}`;
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

/** 任务卡片里的一句话剩余时间：`25 分钟` / `1 小时 20 分` / `3 天 4 小时`。 */
export function formatSpan(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 60_000));
  if (total < 1) return '不到 1 分钟';
  const days = Math.floor(total / 1_440);
  const hours = Math.floor((total % 1_440) / 60);
  const minutes = total % 60;
  if (days > 0) return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  if (hours > 0) return minutes > 0 ? `${hours} 小时 ${minutes} 分` : `${hours} 小时`;
  return `${minutes} 分钟`;
}

/** 本地时间标签：今天 / 明天 / 昨天 / 6月18日 / 2027年1月2日。 */
export function formatClock(ts: number, now = Date.now()): string {
  const date = new Date(ts);
  const base = new Date(now);
  const pad = (value: number) => String(value).padStart(2, '0');
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const dayStart = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((dayStart(date) - dayStart(base)) / 86_400_000);
  if (days === 0) return `今天 ${time}`;
  if (days === 1) return `明天 ${time}`;
  if (days === -1) return `昨天 ${time}`;
  if (date.getFullYear() === base.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
  }
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${time}`;
}

export function formatRange(startAt: number | null, endAt: number, now = Date.now()): string {
  if (startAt === null) return formatClock(endAt, now);
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (start.toDateString() === end.toDateString()) {
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${formatClock(startAt, now)} – ${pad(end.getHours())}:${pad(end.getMinutes())}`;
  }
  return `${formatClock(startAt, now)} – ${formatClock(endAt, now)}`;
}

export function repeatLabel(
  repeat: AgendaRepeat | null,
  interval = 1,
  unit: AgendaRepeatUnit = 'day'
): string {
  if (repeat === 'daily') return '每天';
  if (repeat === 'weekly') return '每周';
  if (repeat === 'weekdays') return '工作日';
  if (repeat === 'monthly') return '每月';
  if (repeat === 'interval') {
    const label = unit === 'week' ? '周' : unit === 'month' ? '月' : '天';
    return `每 ${Math.max(1, Math.round(interval))} ${label}`;
  }
  return '';
}

export function leadLabel(minutes: number): string {
  if (minutes <= 0) return '准时提醒';
  if (minutes >= 60) return '提前 1 小时';
  return `提前 ${minutes} 分钟`;
}

/** 任务在开始前提醒；倒计时在目标时间前提醒。 */
export function agendaStartRemindAt(item: AgendaItem): number | null {
  if (item.kind !== 'task' || item.startAt === null) return null;
  return item.startAt - item.leadMinutes * MINUTE;
}

export function agendaEndRemindAt(item: AgendaItem): number {
  return item.kind === 'countdown' ? item.endAt - item.leadMinutes * MINUTE : item.endAt;
}

/**
 * 当前该发的提醒。同一任务同时越过开始与结束时间时只发“结束”，
 * 避免应用关了一夜后一次弹出两条。
 */
export function agendaNotifications(items: AgendaItem[], now = Date.now()): AgendaNotification[] {
  const out: AgendaNotification[] = [];
  for (const item of items) {
    if (item.done) continue;
    if (item.kind === 'countdown') {
      if (!item.endNotified && now >= agendaEndRemindAt(item)) {
        out.push({ id: item.id, reason: 'end' });
      }
      continue;
    }
    if (now >= item.endAt) {
      if (!item.endNotified) out.push({ id: item.id, reason: 'end' });
      continue;
    }
    const remindAt = agendaStartRemindAt(item);
    if (remindAt !== null && !item.startNotified && now >= remindAt) {
      out.push({ id: item.id, reason: 'start' });
    }
  }
  return out;
}

function addDays(ts: number, days: number): number {
  const date = new Date(ts);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** 加月份并把日期夹到目标月最后一天（1/31 + 1 月 = 2/28 或 2/29）。 */
function addMonths(ts: number, months: number): number {
  const date = new Date(ts);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, last));
  return date.getTime();
}

function stepDays(from: number, repeat: AgendaRepeat): number {
  if (repeat === 'daily') return 1;
  if (repeat === 'weekly') return 7;
  // 工作日：周五跳到下周一，周末也回到周一。
  const day = new Date(from).getDay();
  if (day === 5) return 3;
  if (day === 6) return 2;
  return 1;
}

/**
 * 重复任务的下一段。保留原有墙钟时间与跨天时长；如果下一次仍在过去，
 * 继续往后滚，直到结束时间晚于 now。
 */
export function nextOccurrence(
  startAt: number | null,
  endAt: number,
  repeat: AgendaRepeat,
  now = Date.now(),
  interval = 1,
  unit: AgendaRepeatUnit = 'day'
): { startAt: number | null; endAt: number } {
  let nextStart = startAt;
  let nextEnd = endAt;
  let step = 0;
  do {
    if (repeat === 'monthly') {
      if (nextStart !== null) nextStart = addMonths(nextStart, 1);
      nextEnd = addMonths(nextEnd, 1);
    } else if (repeat === 'interval') {
      const count = Math.max(1, Math.min(365, Math.round(interval) || 1));
      if (unit === 'month') {
        if (nextStart !== null) nextStart = addMonths(nextStart, count);
        nextEnd = addMonths(nextEnd, count);
      } else {
        const days = count * (unit === 'week' ? 7 : 1);
        if (nextStart !== null) nextStart = addDays(nextStart, days);
        nextEnd = addDays(nextEnd, days);
      }
    } else {
      const base = nextStart ?? nextEnd;
      const days = stepDays(base, repeat);
      if (nextStart !== null) nextStart = addDays(nextStart, days);
      nextEnd = addDays(nextEnd, days);
    }
    if (nextStart !== null && nextEnd <= nextStart) {
      nextEnd = nextStart + (endAt - (startAt ?? endAt));
    }
    step += 1;
  } while (nextEnd <= now && step < 2_000);
  return { startAt: nextStart, endAt: nextEnd };
}

/** 列表顺序：进行中 → 未开始 → 已结束 → 已完成；已结束按最近结束在前。 */
export function orderAgenda(items: AgendaItem[], now = Date.now()): AgendaItem[] {
  const rank: Record<AgendaPhase, number> = { active: 0, upcoming: 1, overdue: 2, done: 3 };
  return [...items].sort((left, right) => {
    const leftPhase = agendaPhase(left, now);
    const rightPhase = agendaPhase(right, now);
    const byPhase = rank[leftPhase] - rank[rightPhase];
    if (byPhase !== 0) return byPhase;
    if (leftPhase === 'done' || leftPhase === 'overdue') return right.endAt - left.endAt;
    const leftTime = leftPhase === 'active' ? left.endAt : (left.startAt ?? left.endAt);
    const rightTime = rightPhase === 'active' ? right.endAt : (right.startAt ?? right.endAt);
    return leftTime - rightTime || left.id - right.id;
  });
}
