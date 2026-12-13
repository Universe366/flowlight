/** 任务 / 倒计时的到点提醒：主进程每 15 秒扫一次，窗口收起时也能收到系统通知。 */
import { Notification, shell } from 'electron';
import { agendaNotifications, formatClock } from '../shared/agenda';
import type { AgendaItem } from '../shared/types';
import { getCompanionWindow, showCompanionAgenda, showCompanionFocus } from './companion';
import { advanceScheduledAgenda, listAgendaItems, markAgendaNotified } from './library/agenda';
import { checkFocus, type FocusFinish } from './library/focus';
import { loadSettings } from './settings';

let timer: NodeJS.Timeout | null = null;

/** 提醒音：优先让随身窗口播放三音提示；窗口不可用时退回系统蜂鸣三连。 */
function playReminderSound(): void {
  try {
    if (loadSettings().general.reminderSound === false) return;
    const win = getCompanionWindow();
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed() && !win.webContents.isLoading()) {
      win.webContents.send('agenda:reminder-sound');
      return;
    }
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
  } catch {
    // 忽略：读设置或播放失败不影响提醒本身
  }
}

function notify(item: AgendaItem, reason: 'start' | 'end'): boolean {
  if (!Notification.isSupported()) return false;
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
  try {
      const notification = new Notification({ title, body: body.slice(0, 160) });
      notification.on('click', () => showCompanionAgenda());
      notification.show();
      playReminderSound();
      return true;
  } catch (error) {
    console.warn('[agenda] 通知失败:', (error as Error).message);
    return false;
  }
}

/** 扫描一次到点条目；返回本次实际发出的提醒数量（测试与诊断用）。 */
export function checkAgenda(now = Date.now()): number {
  const items = listAgendaItems();
  const byId = new Map(items.map((item) => [item.id, item]));
  let sent = 0;
  for (const due of agendaNotifications(items, now)) {
    const item = byId.get(due.id);
    if (!item) continue;
    if (!notify(item, due.reason)) continue;
    markAgendaNotified(due.id, due.reason);
    sent += 1;
  }
  advanceScheduledAgenda(now);
  const focus = checkFocus(now);
  if (focus) notifyFocus(focus);
  return sent;
}

function notifyFocus(finish: FocusFinish): void {
  if (!Notification.isSupported()) return;
  const title =
    finish.mode === 'timer'
      ? '计时结束'
      : finish.phase === 'work'
        ? '专注结束'
        : '休息结束';
  const body =
    finish.mode === 'timer'
      ? `${Math.round(finish.seconds / 60)} 分钟完成。`
      : finish.phase === 'work'
        ? finish.nextPhase === 'long'
          ? '长休 15 分钟'
          : '短休 5 分钟'
        : '继续专注 25 分钟';
  const suffix = finish.autoStarted ? '' : '（已暂停）';
  try {
      const notification = new Notification({ title, body: `${body}${suffix}`.slice(0, 160) });
      notification.on('click', () => showCompanionFocus());
      notification.show();
      playReminderSound();
  } catch (error) {
    console.warn('[focus] 通知失败:', (error as Error).message);
  }
}

export function startAgendaNotifier(): NodeJS.Timeout {
  if (timer) return timer;
  timer = setInterval(() => checkAgenda(), 15_000);
  timer.unref?.();
  checkAgenda();
  return timer;
}
