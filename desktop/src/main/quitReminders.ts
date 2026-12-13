/** 完全退出后的提醒助手：主进程退出前派生一个无窗口 Electron 进程，按时间弹系统通知。 */
import { app, Notification, shell } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AgendaItem } from '../shared/types';
import { agendaEndRemindAt, agendaStartRemindAt, formatClock } from '../shared/agenda';
import { listAgendaItems } from './library/agenda';
import { getFocusState } from './library/focus';

export const REMINDER_HELPER_ARG = '--reminder-helper';
const PID_FILE = 'quit-reminders.pid';
const DATA_FILE = 'quit-reminders.json';
const HORIZON_MS = 30 * 86_400_000;

interface QuitReminder {
  at: number;
  title: string;
  body: string;
}

function dataPath(): string {
  return path.join(app.getPath('userData'), DATA_FILE);
}

function pidPath(): string {
  return path.join(app.getPath('userData'), PID_FILE);
}

export function isReminderHelper(): boolean {
  return process.argv.includes(REMINDER_HELPER_ARG);
}

export function reminderHelperFile(): string | null {
  const index = process.argv.indexOf(REMINDER_HELPER_ARG);
  return index >= 0 ? process.argv[index + 1] || null : null;
}

export function stopQuitReminderHelper(): void {
  try {
    const pid = Number(fs.readFileSync(pidPath(), 'utf8'));
    if (Number.isFinite(pid) && pid > 0) process.kill(pid);
  } catch {
    // 没有旧助手或已经退出
  }
  for (const file of [pidPath(), dataPath()]) {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      // ignore
    }
  }
}

function notificationText(item: AgendaItem, reason: 'start' | 'end'): { title: string; body: string } {
  const isCountdown = item.kind === 'countdown';
  const atTarget = Date.now() >= item.endAt;
  const started = item.startAt !== null && Date.now() >= item.startAt;
  const title =
    reason === 'start'
      ? item.leadMinutes > 0 && !started
        ? '任务即将开始'
        : '任务开始'
      : isCountdown
        ? item.leadMinutes > 0 && !atTarget
          ? '倒计时即将结束'
          : '倒计时结束'
        : '任务到点';
  const body =
    item.kind === 'task' && reason === 'start'
      ? `${item.title}（${formatClock(item.endAt)} 结束）`
      : item.title;
  return { title, body };
}

function collectReminders(now: number): QuitReminder[] {
  const horizon = now + HORIZON_MS;
  const out: QuitReminder[] = [];
  const push = (at: number, title: string, body: string) => {
    if (at <= now || at > horizon) return;
    out.push({ at, title: title.slice(0, 80), body: body.slice(0, 160) });
  };
  for (const item of listAgendaItems()) {
    if (item.done) continue;
    if (item.kind === 'countdown') {
      if (item.endNotified) continue;
      const at = agendaEndRemindAt(item);
      const text = notificationText(item, 'end');
      push(at, text.title, text.body);
      continue;
    }
    const startAt = agendaStartRemindAt(item);
    if (startAt !== null && !item.startNotified) {
      const text = notificationText(item, 'start');
      push(startAt, text.title, text.body);
    }
    if (!item.endNotified) {
      const endText = notificationText(item, 'end');
      push(item.endAt, endText.title, endText.body);
    }
  }
  const focus = getFocusState(now);
  if (focus.running && focus.remainingMs > 0) {
    const at = now + focus.remainingMs;
    if (focus.mode === 'timer') {
      push(at, '计时结束', '计时完成，回来看看。');
    } else if (focus.phase === 'work') {
      push(at, '专注结束', '该休息一下了。');
    } else {
      push(at, '休息结束', '继续下一轮专注。');
    }
  }
  return out.sort((left, right) => left.at - right.at).slice(0, 120);
}

export function prepareQuitReminders(now = Date.now()): number {
  const reminders = collectReminders(now);
  stopQuitReminderHelper();
  if (!reminders.length) return 0;
  const data = dataPath();
  fs.mkdirSync(path.dirname(data), { recursive: true });
  fs.writeFileSync(data, JSON.stringify(reminders), 'utf8');
  const args = app.isPackaged
    ? [REMINDER_HELPER_ARG, data]
    : [app.getAppPath(), REMINDER_HELPER_ARG, data];
  // 打包后 app.getAppPath() 是 resources/app.asar（文件，不是目录）。
  // 把它当 cwd 会让 spawn 异步抛 ENOENT；没有 error 监听时就是一个未捕获异常，
  // Electron 会弹出“主进程发生 JavaScript 错误”的报错窗口。
  const cwd = app.getPath('userData');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(process.execPath, args, {
    cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env
  });
  child.on('error', (error) => {
    console.warn('[quit-reminder] 助手启动失败:', (error as Error).message);
    for (const file of [dataPath(), pidPath()]) {
      try {
        fs.rmSync(file, { force: true });
      } catch {
        // ignore
      }
    }
  });
  child.unref();
  return reminders.length;
}

function show(reminder: QuitReminder): void {
  if (!Notification.isSupported()) return;
  try {
    new Notification({ title: reminder.title, body: reminder.body }).show();
    [0, 450, 900].forEach((delay) => {
      const timer = setTimeout(() => {
        try {
          shell.beep();
        } catch {
          // 忽略：系统不支持提示音
        }
      }, delay);
      timer.unref?.();
    });
  } catch (error) {
    console.warn('[quit-reminder] 通知失败:', (error as Error).message);
  }
}

/** 无窗口助手：只负责在退出后按时间弹通知，最后一个提醒结束后自己退出。 */
export async function runReminderHelper(file: string): Promise<void> {
  app.setAppUserModelId('com.shizi.desktop');
  let reminders: QuitReminder[] = [];
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (Array.isArray(raw)) {
      reminders = raw
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({
          at: Number((item as QuitReminder).at),
          title: String((item as QuitReminder).title || '拾字提醒'),
          body: String((item as QuitReminder).body || '')
        }))
        .filter((item) => Number.isFinite(item.at) && item.at > 0);
    }
  } catch (error) {
    console.warn('[quit-reminder] 读取失败:', (error as Error).message);
  }
  try {
    fs.writeFileSync(pidPath(), String(process.pid), 'utf8');
  } catch {
    // ignore
  }
  const cleanup = () => {
    try {
      fs.rmSync(pidPath(), { force: true });
      fs.rmSync(file, { force: true });
    } catch {
      // ignore
    }
  };
  app.on('will-quit', cleanup);
  const pending = reminders.filter((item) => item.at > Date.now() - 5 * 60_000);
  if (!pending.length) {
    cleanup();
    app.quit();
    return;
  }
    let quitting = false;
    const check = () => {
    const now = Date.now();
    for (const reminder of [...pending]) {
      if (reminder.at > now) continue;
      show(reminder);
      const index = pending.indexOf(reminder);
      if (index >= 0) pending.splice(index, 1);
    }
      if (!pending.length) {
        if (!quitting) {
          quitting = true;
          setTimeout(() => {
            cleanup();
            app.quit();
          }, 1200);
        }
      }
  };
  check();
  if (pending.length) setInterval(check, 10_000);
}
