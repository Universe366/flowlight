import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { LocalUsageEvent, LocalUsageStats } from '../shared/types';

/**
 * 本机使用计数：只用来判断“用户到底更常从主窗口还是随身窗口进来”，
 * 只写 userData/usage-counters.json，不上传、不进设置文件。
 */

const MAX_DAYS = 30;
const SAVE_DELAY_MS = 1500;

interface StoredStats {
  version: 1;
  firstSeenAt: string;
  updatedAt: string;
  totals: Record<string, number>;
  days: Record<string, Record<string, number>>;
  meta: { startSurface: 'main' | 'companion'; packaged: boolean };
}

let stats: StoredStats | null = null;
let saveTimer: NodeJS.Timeout | null = null;

function filePath(): string {
  return path.join(app.getPath('userData'), 'usage-counters.json');
}

function dayKey(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function read(): StoredStats | null {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Partial<StoredStats>;
    if (!raw || typeof raw !== 'object') return null;
    const totals = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
    const days = raw.days && typeof raw.days === 'object' ? raw.days : {};
    return {
      version: 1,
      firstSeenAt: typeof raw.firstSeenAt === 'string' ? raw.firstSeenAt : new Date().toISOString(),
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
      totals,
      days,
      meta: {
        startSurface: raw.meta?.startSurface === 'companion' ? 'companion' : 'main',
        packaged: raw.meta?.packaged === true
      }
    };
  } catch {
    return null;
  }
}

function trimDays(input: Record<string, Record<string, number>>): Record<string, Record<string, number>> {
  const keys = Object.keys(input).sort();
  while (keys.length > MAX_DAYS) {
    const oldest = keys.shift();
    if (oldest) delete input[oldest];
  }
  return input;
}

function persist(): void {
  if (!stats) return;
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    fs.mkdirSync(path.dirname(filePath()), { recursive: true });
    fs.writeFileSync(filePath(), JSON.stringify(stats, null, 2), 'utf8');
  } catch {
    // 统计失败不影响主功能
  }
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, SAVE_DELAY_MS);
  saveTimer.unref?.();
}

export function initUsageStats(meta: { startSurface: 'main' | 'companion' }): void {
  if (stats) return;
  stats = read();
  if (!stats) {
    stats = {
      version: 1,
      firstSeenAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      totals: {},
      days: {},
      meta: { startSurface: meta.startSurface, packaged: app.isPackaged }
    };
  } else {
    stats.meta = { startSurface: meta.startSurface, packaged: app.isPackaged };
  }
  recordUsage('app.launch');
}

export function recordUsage(event: LocalUsageEvent, amount = 1): void {
  if (!stats) return;
  const day = dayKey();
  stats.totals[event] = (stats.totals[event] || 0) + amount;
  stats.days[day] = stats.days[day] || {};
  stats.days[day][event] = (stats.days[day][event] || 0) + amount;
  stats.days = trimDays(stats.days);
  stats.updatedAt = new Date().toISOString();
  scheduleSave();
}

export function usageStatsSnapshot(): LocalUsageStats {
  if (!stats) {
    return {
      firstSeenAt: '',
      updatedAt: '',
      totals: {},
      days: [],
      meta: { startSurface: 'main', packaged: false }
    };
  }
  const current = stats;
  return {
    firstSeenAt: current.firstSeenAt,
    updatedAt: current.updatedAt,
    totals: { ...current.totals },
    days: Object.keys(current.days)
      .sort()
      .reverse()
      .map((day) => ({ day, totals: { ...current.days[day] } })),
    meta: { ...current.meta }
  };
}

export function flushUsageStats(): void {
  persist();
}
