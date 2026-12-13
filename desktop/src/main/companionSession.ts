import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

/** 随身窗口的标签会话：只记 http(s) URL 与活动下标，和主窗口 session.json 分开。 */
export interface CompanionSession {
  urls: string[];
  activeIndex: number;
}

let saveTimer: NodeJS.Timeout | null = null;
let pending: CompanionSession | null = null;

function filePath(): string {
  return path.join(app.getPath('userData'), 'companion-session.json');
}

export function loadCompanionSession(): CompanionSession {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath(), 'utf8')) as Partial<CompanionSession>;
    const urls = Array.isArray(raw.urls)
      ? raw.urls.filter((url): url is string => typeof url === 'string' && /^https?:\/\//i.test(url))
      : [];
    const index = Number(raw.activeIndex);
    return {
      urls: urls.slice(0, 12),
      activeIndex: Number.isFinite(index) ? Math.max(0, Math.min(urls.length - 1, Math.round(index))) : 0
    };
  } catch {
    return { urls: [], activeIndex: 0 };
  }
}

export function scheduleCompanionSessionSave(session: CompanionSession): void {
  pending = { urls: session.urls.slice(0, 12), activeIndex: session.activeIndex };
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushCompanionSession();
  }, 1200);
  saveTimer.unref?.();
}

export function flushCompanionSession(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const session = pending;
  pending = null;
  if (!session) return;
  try {
    fs.writeFileSync(
      filePath(),
      JSON.stringify({ ...session, updatedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );
  } catch {
    // 会话落盘失败不影响浏览
  }
}
