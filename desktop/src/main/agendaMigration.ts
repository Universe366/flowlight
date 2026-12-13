/** 一次性把桌宠旧待办（settings.general.petTodos）合并进 agenda_items。 */
import { loadSettings, saveSettings } from './settings';
import { importAgendaItem } from './library/agenda';

function endOfToday(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 0, 0).getTime();
}

export function migratePetTodosToAgenda(): number {
  const settings = loadSettings();
  const todos = Array.isArray(settings.general.petTodos) ? settings.general.petTodos : [];
  if (!todos.length) return 0;
  const now = Date.now();
  let count = 0;
  for (const todo of todos) {
    const title = String(todo?.text || '').trim();
    if (!title) continue;
    const dueAt = Number(todo?.dueAt);
    const done = todo?.done === true;
    const due = Number.isFinite(dueAt) && dueAt > 0 ? dueAt : 0;
    // 没有截止时间的旧待办归到今天 23:59；已经过期的也收口到今天，避免一启动就满屏超时。
    const endAt = due > now ? due : endOfToday(now);
    importAgendaItem({
      kind: 'task',
      title,
      endAt,
      done,
      completedAt: done ? (due > 0 && due < now ? due : now) : undefined,
      // 没有截止时间/已过期/已完成的旧待办不补发；未来截止的保留提醒。
      silent: done || !(due > now)
    });
    count += 1;
  }
  settings.general.petTodos = [];
  saveSettings(settings);
  return count;
}
