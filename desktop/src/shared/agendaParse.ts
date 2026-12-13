/** 自然语言快速添加：从一句话里识别时间段、目标时间、重复、标签与分组。 */
import type { AgendaInput, AgendaRepeat, AgendaRepeatMode, AgendaRepeatUnit } from './types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export interface ParsedAgendaQuickAdd extends AgendaInput {
  /** 是否识别到可用的时间 */
  matched: boolean;
  repeat: AgendaRepeat | null;
  repeatMode: AgendaRepeatMode;
  group: string;
  tags: string[];
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function atTime(date: Date, minutes: number): number {
  const next = new Date(date);
  next.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return next.getTime();
}

function weekdayIndex(text: string): number {
  const map: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
  return map[text] ?? 1;
}

/** 把「今天 / 明天 / 周三 / 12月20日 / 12/20」解析成当天 0 点。 */
function resolveDate(text: string, now: Date): Date | null {
  const today = startOfDay(now);
  if (!text) return today;
  if (text === '今天') return today;
  if (text === '明天') return addDays(today, 1);
  if (text === '后天') return addDays(today, 2);
  if (text === '大后天') return addDays(today, 3);
  const nextWeek = /^下周([一二三四五六日天])$/.exec(text);
  if (nextWeek) {
    const target = weekdayIndex(nextWeek[1]);
    let delta = target - today.getDay();
    if (delta <= 0) delta += 7;
    return addDays(today, delta + 7);
  }
  const week = /^周([一二三四五六日天])$/.exec(text);
  if (week) {
    const target = weekdayIndex(week[1]);
    let delta = target - today.getDay();
    if (delta < 0) delta += 7;
    return addDays(today, delta);
  }
  const monthDay = /^(\d{1,2})月(\d{1,2})日$/.exec(text);
  if (monthDay) {
    const date = new Date(today.getFullYear(), Number(monthDay[1]) - 1, Number(monthDay[2]));
    if (date.getTime() < today.getTime()) date.setFullYear(date.getFullYear() + 1);
    return date;
  }
  const slash = /^(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (slash) {
    const date = new Date(today.getFullYear(), Number(slash[1]) - 1, Number(slash[2]));
    if (date.getTime() < today.getTime()) date.setFullYear(date.getFullYear() + 1);
    return date;
  }
  return null;
}

function cleanTitle(value: string): string {
  return value
    .replace(/[，,。.;；]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseAgendaQuickAdd(raw: string, now = Date.now()): ParsedAgendaQuickAdd | null {
  const source = String(raw || '').trim();
  if (!source) return null;
  const base = new Date(now);
  let rest = source;

  const tags = [...rest.matchAll(/#([^\s#]+)/g)].map((match) => match[1].slice(0, 24));
  rest = rest.replace(/#[^\s#]+/g, ' ');

  const groupMatch = /@([^\s@]+)/.exec(rest);
  const group = groupMatch ? groupMatch[1].slice(0, 32) : '';
  if (groupMatch) rest = rest.replace(groupMatch[0], ' ');

  const repeatMatch = /(每个工作日|工作日|每天|每日|每周|每星期)/.exec(rest);
  let repeat: AgendaRepeat | null = null;
  let repeatInterval = 1;
  let repeatUnit: AgendaRepeatUnit = 'day';
  if (repeatMatch) {
    repeat =
      repeatMatch[1] === '每周' || repeatMatch[1] === '每星期'
        ? 'weekly'
        : repeatMatch[1] === '每个工作日' || repeatMatch[1] === '工作日'
          ? 'weekdays'
          : 'daily';
    rest = rest.replace(repeatMatch[0], ' ');
  } else if (/每月/.test(rest)) {
    repeat = 'monthly';
    rest = rest.replace(/每月/, ' ');
  } else if (/每\s*1\s*月/.test(rest)) {
    repeat = 'monthly';
    rest = rest.replace(/每\s*1\s*月/, ' ');
  } else {
    const interval = /每\s*(\d{1,3})?\s*(天|周|月)/.exec(rest);
    if (interval) {
      repeat = 'interval';
      repeatInterval = Math.max(1, Math.min(365, Number(interval[1]) || 1));
      repeatUnit = interval[2] === '周' ? 'week' : interval[2] === '月' ? 'month' : 'day';
      rest = rest.replace(interval[0], ' ');
    }
  }

  const datePart = '(今天|明天|后天|大后天|下周[一二三四五六日天]|周[一二三四五六日天]|\\d{1,2}月\\d{1,2}日|\\d{1,2}/\\d{1,2})?';
  const rangeRe = new RegExp(
    `${datePart}\\s*(\\d{1,2})(?::|：|点)(\\d{1,2})?\\s*(?:-|–|—|~|～|到|至)\\s*(\\d{1,2})(?::|：|点)(\\d{1,2})?`
  );
  const range = rangeRe.exec(rest);
  if (range) {
    const dateText = range[1] || '';
    const date = resolveDate(dateText, base) || startOfDay(base);
    const startMinutes = Number(range[2]) * 60 + Number(range[3] || 0);
    const endMinutes = Number(range[4]) * 60 + Number(range[5] || 0);
    let startAt = atTime(date, startMinutes);
    let endAt = atTime(date, endMinutes);
    if (!dateText && startAt <= now) {
      startAt = addDays(new Date(startAt), 1).getTime();
      endAt = addDays(new Date(endAt), 1).getTime();
    }
    if (dateText === '今天' && startAt <= now) {
      startAt = addDays(new Date(startAt), 1).getTime();
      endAt = addDays(new Date(endAt), 1).getTime();
    }
    if (endAt <= startAt) {
      endAt = addDays(new Date(endAt), 1).getTime();
    }
    const title = cleanTitle(rest.replace(range[0], ' ')) || '新任务';
    return {
      kind: 'task',
      title,
      startAt,
      endAt,
      leadMinutes: 0,
      repeat,
      repeatMode: 'complete',
      repeatInterval,
      repeatUnit,
      group,
      tags,
      matched: true
    };
  }

  const relative = /(\d{1,3})\s*(分钟|小时)后/.exec(rest);
  if (relative) {
    const amount = Number(relative[1]) * (relative[2] === '小时' ? HOUR : MINUTE);
    const title = cleanTitle(rest.replace(relative[0], ' ')) || '倒计时';
    return {
      kind: 'countdown',
      title,
      startAt: null,
      endAt: now + amount,
      leadMinutes: 0,
      repeat: null,
      repeatMode: 'complete',
      repeatInterval,
      repeatUnit,
      group,
      tags,
      matched: true
    };
  }

  const singleRe = new RegExp(`${datePart}\\s*(\\d{1,2})(?::|：|点)(\\d{1,2})?`);
  const single = singleRe.exec(rest);
  if (single) {
    const dateText = single[1] || '';
    const date = resolveDate(dateText, base) || startOfDay(base);
    const minutes = Number(single[2]) * 60 + Number(single[3] || 0);
    let endAt = atTime(date, minutes);
    if ((!dateText || dateText === '今天') && endAt <= now) {
      endAt = addDays(new Date(endAt), 1).getTime();
    }
    const title = cleanTitle(rest.replace(single[0], ' ')) || '倒计时';
    if (repeat) {
      // 「每天 9:00 喝水」这类只有时间点的重复任务，给一个 30 分钟的默认段。
      return {
        kind: 'task',
        title,
        startAt: endAt,
        endAt: endAt + 30 * MINUTE,
        leadMinutes: 0,
        repeat,
        repeatMode: 'complete',
        repeatInterval,
        repeatUnit,
        group,
        tags,
        matched: true
      };
    }
    return {
      kind: 'countdown',
      title,
      startAt: null,
      endAt,
      leadMinutes: 0,
      repeat: null,
      repeatMode: 'complete',
      repeatInterval,
      repeatUnit,
      group,
      tags,
      matched: true
    };
  }

  return null;
}
