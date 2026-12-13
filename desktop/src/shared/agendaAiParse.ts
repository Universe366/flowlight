/** 校验大模型返回的任务 JSON，避免把不确定的字段直接写进库。 */
import type {
  AgendaInput,
  AgendaRepeat,
  AgendaRepeatMode,
  AgendaRepeatUnit
} from './types';

function parseTime(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? Math.round(value) : value > 1e9 ? Math.round(value * 1000) : null;
  }
  if (typeof value === 'string' && value.trim()) {
    const time = new Date(value.trim()).getTime();
    return Number.isFinite(time) ? time : null;
  }
  return null;
}

function repeatOf(value: unknown): AgendaRepeat | null {
  return value === 'daily' ||
    value === 'weekdays' ||
    value === 'weekly' ||
    value === 'monthly' ||
    value === 'interval'
    ? value
    : null;
}

function unitOf(value: unknown): AgendaRepeatUnit {
  return value === 'week' || value === 'month' ? value : 'day';
}

export function parseAgendaAiJson(raw: string, now = Date.now()): AgendaInput | null {
  const source = String(raw || '').trim();
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(source.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const kind = data.kind === 'countdown' ? 'countdown' : 'task';
  const title = String(data.title || '').trim().slice(0, 120);
  if (!title) return null;
  const endAt = parseTime(data.endAt);
  if (endAt === null || endAt <= now) return null;
  const startRaw = parseTime(data.startAt);
  const startAt = kind === 'task' && startRaw !== null && startRaw < endAt ? startRaw : null;
  if (kind === 'task' && startAt === null) return null;
  const repeat = kind === 'task' ? repeatOf(data.repeat) : null;
  const repeatInterval = Math.max(1, Math.min(365, Math.round(Number(data.repeatInterval) || 1)));
  const repeatUnit = unitOf(data.repeatUnit);
  const repeatMode: AgendaRepeatMode = data.repeatMode === 'schedule' ? 'schedule' : 'complete';
  const leadMinutes = Math.max(0, Math.min(1440, Math.round(Number(data.leadMinutes) || 0)));
  const tags = Array.isArray(data.tags)
    ? data.tags
        .map((tag) => String(tag || '').replace(/^#/, '').trim().slice(0, 24))
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const group = String(data.group || '').replace(/^@/, '').trim().slice(0, 32);
  return {
    kind,
    title,
    startAt,
    endAt,
    leadMinutes,
    repeat,
    repeatInterval,
    repeatUnit,
    repeatMode,
    group,
    tags
  };
}
