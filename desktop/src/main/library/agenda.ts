/** 随身窗口的任务 / 倒计时：SQLite 持久化，跟 library.db 一起备份。 */
import type {
  AgendaDayStats,
  AgendaInput,
  AgendaItem,
  AgendaKind,
  AgendaPatch,
  AgendaRepeat,
  AgendaRepeatUnit,
  AgendaRepeatMode,
  AgendaStats,
  AgendaSubtask
} from '../../shared/types';
import { nextOccurrence } from '../../shared/agenda';
import { requireDb } from './db';

interface AgendaRow {
  id: number;
  kind: string;
  title: string;
  start_at: number | null;
  end_at: number;
  done: number;
  start_notified: number;
  end_notified: number;
  lead_minutes: number;
  repeat_kind: string;
  repeat_mode: string;
  repeat_interval: number;
  repeat_unit: string;
  group_name: string;
  tags: string;
  completed_at: number | null;
  created_at: number;
  updated_at: number;
}

interface SubtaskRow {
  id: number;
  task_id: number;
  title: string;
  done: number;
  parent_id: number | null;
  created_at: number;
  updated_at: number;
}

function toKind(value: unknown): AgendaKind {
  return value === 'countdown' ? 'countdown' : 'task';
}

function toRepeat(value: unknown, kind: AgendaKind): AgendaRepeat | null {
  if (kind !== 'task') return null;
  if (
    value === 'daily' ||
    value === 'weekly' ||
    value === 'weekdays' ||
    value === 'monthly' ||
    value === 'interval'
  ) {
    return value;
  }
  return null;
}

function toRepeatMode(value: unknown): AgendaRepeatMode {
  return value === 'schedule' ? 'schedule' : 'complete';
}

function toRepeatUnit(value: unknown): AgendaRepeatUnit {
  return value === 'week' || value === 'month' ? value : 'day';
}

function toTime(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizeLead(value: unknown): number {
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.min(1_440, minutes);
}

function normalizeGroup(value: unknown): string {
  return String(value ?? '').trim().slice(0, 32);
}

function normalizeTags(value: unknown): string[] {
  const source = Array.isArray(value) ? value : String(value ?? '').split(',');
  const out: string[] = [];
  for (const item of source) {
    const tag = String(item ?? '').trim().replace(/^#/, '').slice(0, 24);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= 8) break;
  }
  return out;
}

function mapSubtask(row: SubtaskRow): AgendaSubtask {
  return {
    id: Number(row.id),
    taskId: Number(row.task_id),
    title: String(row.title || ''),
    done: Number(row.done) === 1,
    parentId: row.parent_id === null ? null : Number(row.parent_id),
    children: [],
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  };
}

function subtasksFor(taskId: number): AgendaSubtask[] {
  const rows = requireDb()
    .prepare('SELECT * FROM agenda_subtasks WHERE task_id = ? ORDER BY id ASC')
    .all(Number(taskId)) as unknown as SubtaskRow[];
  return buildSubtaskTree(rows);
}

function buildSubtaskTree(rows: SubtaskRow[]): AgendaSubtask[] {
  const nodes = rows.map(mapSubtask);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const roots: AgendaSubtask[] = [];
  for (const node of nodes) {
    const parent = node.parentId !== null ? byId.get(node.parentId) : undefined;
    if (parent) parent.children.push(node);
    else roots.push(node);
  }
  return roots;
 }

function allSubtasks(): Map<number, AgendaSubtask[]> {
  const rows = requireDb()
    .prepare('SELECT * FROM agenda_subtasks ORDER BY task_id ASC, id ASC')
    .all() as unknown as SubtaskRow[];
  const map = new Map<number, AgendaSubtask[]>();
  const grouped = new Map<number, SubtaskRow[]>();
  for (const row of rows) {
    const taskId = Number(row.task_id);
    const list = grouped.get(taskId) || [];
    list.push(row);
    grouped.set(taskId, list);
  }
  for (const [taskId, list] of grouped) {
    map.set(taskId, buildSubtaskTree(list));
  }
  return map;
}

function mapRow(row: AgendaRow, subtasks: AgendaSubtask[]): AgendaItem {
  const kind = toKind(row.kind);
  return {
    id: Number(row.id),
    kind,
    title: String(row.title || ''),
    startAt: row.start_at === null ? null : toTime(row.start_at),
    endAt: Number(row.end_at),
    done: Number(row.done) === 1,
    startNotified: Number(row.start_notified) === 1,
    endNotified: Number(row.end_notified) === 1,
    leadMinutes: normalizeLead(row.lead_minutes),
    repeat: toRepeat(row.repeat_kind, kind),
    repeatInterval: Math.max(1, Math.min(365, Number(row.repeat_interval) || 1)),
    repeatUnit: toRepeatUnit(row.repeat_unit),
    repeatMode: toRepeatMode(row.repeat_mode),
    group: String(row.group_name || ''),
    tags: normalizeTags(row.tags),
    completedAt: row.completed_at === null ? null : toTime(row.completed_at),
    subtasks,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at)
  };
}

function normalizeTitle(value: unknown): string {
  const title = String(value ?? '').trim().slice(0, 120);
  if (!title) throw new Error('请填写名称');
  return title;
}

function normalizeEnd(value: unknown): number {
  const endAt = Number(value);
  if (!Number.isFinite(endAt) || endAt <= 0) throw new Error('请选择结束时间');
  return Math.round(endAt);
}

function normalizeStart(kind: AgendaKind, value: unknown, endAt: number): number | null {
  if (kind !== 'task') return null;
  if (value === null || value === undefined || value === '') return null;
  const startAt = Number(value);
  if (!Number.isFinite(startAt) || startAt <= 0) throw new Error('请选择开始时间');
  if (startAt >= endAt) throw new Error('开始时间要早于结束时间');
  return Math.round(startAt);
}

interface InsertParams {
  kind: AgendaKind;
  title: string;
  startAt: number | null;
  endAt: number;
  leadMinutes: number;
  repeat: AgendaRepeat | null;
  repeatInterval: number;
  repeatUnit: AgendaRepeatUnit;
  repeatMode: AgendaRepeatMode;
  group: string;
  tags: string[];
  done?: boolean;
  completedAt?: number | null;
  silent?: boolean;
  now: number;
}

function insertAgendaItem(params: InsertParams): AgendaItem {
  const startNotified = params.silent ? 1 : params.startAt !== null && params.startAt <= params.now ? 1 : 0;
  const endNotified = params.silent ? 1 : params.endAt <= params.now ? 1 : 0;
  const done = params.done === true;
  const completedAt = done ? (params.completedAt ?? params.now) : null;
  const result = requireDb()
    .prepare(
      `INSERT INTO agenda_items
        (kind, title, start_at, end_at, done, start_notified, end_notified,
        lead_minutes, repeat_kind, repeat_mode, group_name, tags,
         repeat_interval, repeat_unit,
        completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.kind,
      params.title,
      params.startAt,
      params.endAt,
      done ? 1 : 0,
      startNotified,
      endNotified,
      params.leadMinutes,
      params.repeat ?? '',
      params.repeatMode,
      params.group,
      params.tags.join(','),
      params.repeatInterval,
      params.repeatUnit,
      completedAt,
      params.now,
      params.now
    );
  const id = Number(result.lastInsertRowid);
  const created = getAgendaItem(id);
  if (!created) throw new Error('创建失败');
  return created;
}

export function getAgendaItem(id: number): AgendaItem | null {
  const row = requireDb()
    .prepare('SELECT * FROM agenda_items WHERE id = ?')
    .get(Number(id)) as AgendaRow | undefined;
  return row ? mapRow(row, subtasksFor(Number(row.id))) : null;
}

export function listAgendaItems(): AgendaItem[] {
  const rows = requireDb()
    .prepare('SELECT * FROM agenda_items ORDER BY end_at ASC, id ASC')
    .all() as unknown as AgendaRow[];
  const subtasks = allSubtasks();
  return rows.map((row) => mapRow(row, subtasks.get(Number(row.id)) || []));
}

export function createAgendaItem(input: AgendaInput): AgendaItem {
  const now = Date.now();
  const kind = toKind(input.kind);
  const title = normalizeTitle(input.title);
  const endAt = normalizeEnd(input.endAt);
  if (endAt <= now) throw new Error('结束时间要晚于现在');
  const startAt = normalizeStart(kind, input.startAt, endAt);
  return insertAgendaItem({
    kind,
    title,
    startAt,
    endAt,
    leadMinutes: normalizeLead(input.leadMinutes),
    repeat: toRepeat(input.repeat, kind),
    repeatInterval: Math.max(1, Math.min(365, Number(input.repeatInterval) || 1)),
    repeatUnit: toRepeatUnit(input.repeatUnit),
    repeatMode: toRepeatMode(input.repeatMode),
    group: normalizeGroup(input.group),
    tags: normalizeTags(input.tags),
    silent: input.silent,
    now
  });
}

/** 导入旧数据（桌宠待办）用：允许过去时间、已完成状态，并抑制补发提醒。 */
export function importAgendaItem(
  input: AgendaInput & { done?: boolean; completedAt?: number; silent?: boolean }
): AgendaItem {
  const now = Date.now();
  const kind = toKind(input.kind);
  const endAt = normalizeEnd(input.endAt);
  const startAt = normalizeStart(kind, input.startAt, endAt);
  const item = insertAgendaItem({
    kind,
    title: normalizeTitle(input.title),
    startAt,
    endAt,
    leadMinutes: normalizeLead(input.leadMinutes),
    repeat: toRepeat(input.repeat, kind),
    repeatInterval: Math.max(1, Math.min(365, Number(input.repeatInterval) || 1)),
    repeatUnit: toRepeatUnit(input.repeatUnit),
    repeatMode: toRepeatMode(input.repeatMode),
    group: normalizeGroup(input.group),
    tags: normalizeTags(input.tags),
    done: input.done,
    completedAt: input.completedAt,
    silent: input.silent,
    now
  });
  // 导入的历史数据不应该在启动后补发一堆通知。
  requireDb()
    .prepare('UPDATE agenda_items SET start_notified = 1, end_notified = ? WHERE id = ?')
    .run(input.silent || item.done || item.endAt <= now ? 1 : 0, item.id);
  return getAgendaItem(item.id) || item;
}

export function updateAgendaItem(id: number, patch: AgendaPatch): AgendaItem | null {
  const existing = getAgendaItem(id);
  if (!existing) return null;
  const now = Date.now();
  const title = patch.title === undefined ? existing.title : normalizeTitle(patch.title);
  const endAt = patch.endAt === undefined ? existing.endAt : normalizeEnd(patch.endAt);
  const startAt =
    existing.kind === 'task'
      ? normalizeStart(existing.kind, patch.startAt === undefined ? existing.startAt : patch.startAt, endAt)
      : null;
  const leadMinutes =
    patch.leadMinutes === undefined ? existing.leadMinutes : normalizeLead(patch.leadMinutes);
  const repeat =
    existing.kind === 'task'
      ? patch.repeat === undefined
        ? existing.repeat
        : toRepeat(patch.repeat, existing.kind)
      : null;
  const repeatMode =
    patch.repeatMode === undefined ? existing.repeatMode : toRepeatMode(patch.repeatMode);
  const repeatInterval =
    patch.repeatInterval === undefined
      ? existing.repeatInterval
      : Math.max(1, Math.min(365, Number(patch.repeatInterval) || 1));
  const repeatUnit =
    patch.repeatUnit === undefined ? existing.repeatUnit : toRepeatUnit(patch.repeatUnit);
  const group = patch.group === undefined ? existing.group : normalizeGroup(patch.group);
  const tags = patch.tags === undefined ? existing.tags : normalizeTags(patch.tags);
  const timesChanged = startAt !== existing.startAt || endAt !== existing.endAt;
  let startNotified = existing.startNotified ? 1 : 0;
  let endNotified = existing.endNotified ? 1 : 0;
  if (timesChanged) {
    startNotified = startAt !== null && startAt <= now ? 1 : 0;
    endNotified = endAt <= now ? 1 : 0;
  }
  const done = patch.done === undefined ? existing.done : patch.done === true;
  let completedAt = existing.completedAt;
  if (done !== existing.done) {
    // 完成即视为已提醒；重新打开时按当前时间决定是否还要提醒。
    endNotified = done || endAt <= now ? 1 : 0;
    completedAt = done ? now : null;
  }
  requireDb()
    .prepare(
      `UPDATE agenda_items
       SET title = ?, start_at = ?, end_at = ?, done = ?, start_notified = ?, end_notified = ?,
          lead_minutes = ?, repeat_kind = ?, repeat_mode = ?, group_name = ?, tags = ?,
           repeat_interval = ?, repeat_unit = ?,
          completed_at = ?, updated_at = ?
       WHERE id = ?`
    )
    .run(
      title,
      startAt,
      endAt,
      done ? 1 : 0,
      startNotified,
      endNotified,
      leadMinutes,
      repeat ?? '',
      repeatMode,
      group,
      tags.join(','),
      repeatInterval,
      repeatUnit,
      completedAt,
      now,
      Number(id)
    );
  if (done && !existing.done) {
    requireDb()
      .prepare('UPDATE agenda_subtasks SET done = 1, updated_at = ? WHERE task_id = ?')
      .run(now, Number(id));
    if (repeat) {
      const next = nextOccurrence(startAt, endAt, repeat, now, repeatInterval, repeatUnit);
      if (next.endAt > now && !hasOccurrence(title, next.startAt, next.endAt, repeat)) {
        insertAgendaItem({
          kind: 'task',
          title,
          startAt: next.startAt,
          endAt: next.endAt,
          leadMinutes,
          repeat,
          repeatInterval,
          repeatUnit,
          repeatMode,
          group,
          tags,
          now
        });
      }
    }
  }
  return getAgendaItem(id);
}

function hasOccurrence(
  title: string,
  startAt: number | null,
  endAt: number,
  repeat: AgendaRepeat
): boolean {
  const row = requireDb()
    .prepare(
      "SELECT id FROM agenda_items WHERE kind = 'task' AND title = ? AND repeat_kind = ?" +
        ' AND start_at IS ? AND end_at = ? AND done = 0 LIMIT 1'
    )
    .get(title, repeat, startAt, endAt) as { id: number } | undefined;
  return Boolean(row);
}

/** 到点自动推进：repeat_mode = 'schedule' 的任务结束后生成下一段并保留旧记录。 */
export function advanceScheduledAgenda(now = Date.now()): number {
  const rows = requireDb()
    .prepare(
      `SELECT * FROM agenda_items
       WHERE kind = 'task' AND done = 0 AND repeat_kind != '' AND repeat_mode = 'schedule' AND end_at <= ?`
    )
    .all(now) as unknown as AgendaRow[];
  let count = 0;
  for (const row of rows) {
    const repeat = toRepeat(row.repeat_kind, 'task');
    if (!repeat) continue;
    const next = nextOccurrence(
      row.start_at,
      row.end_at,
      repeat,
      now,
      Math.max(1, Number(row.repeat_interval) || 1),
      toRepeatUnit(row.repeat_unit)
    );
    if (next.endAt <= now) continue;
    requireDb()
      .prepare('UPDATE agenda_items SET done = 1, updated_at = ? WHERE id = ?')
      .run(now, Number(row.id));
    if (!hasOccurrence(String(row.title), next.startAt, next.endAt, repeat)) {
      insertAgendaItem({
        kind: 'task',
        title: String(row.title),
        startAt: next.startAt,
        endAt: next.endAt,
        leadMinutes: normalizeLead(row.lead_minutes),
        repeat,
        repeatInterval: Math.max(1, Number(row.repeat_interval) || 1),
        repeatUnit: toRepeatUnit(row.repeat_unit),
        repeatMode: 'schedule',
        group: String(row.group_name || ''),
        tags: normalizeTags(row.tags),
        now
      });
    }
    count += 1;
  }
  return count;
}

export function removeAgendaItem(id: number): boolean {
  const db = requireDb();
  db.prepare('DELETE FROM agenda_subtasks WHERE task_id = ?').run(Number(id));
  const result = db.prepare('DELETE FROM agenda_items WHERE id = ?').run(Number(id));
  return Number(result.changes) > 0;
}

export function clearCompletedAgenda(kind: AgendaKind): number {
  const db = requireDb();
  const rows = db
    .prepare('SELECT id FROM agenda_items WHERE kind = ? AND done = 1')
    .all(toKind(kind)) as unknown as Array<{ id: number }>;
  for (const row of rows) {
    db.prepare('DELETE FROM agenda_subtasks WHERE task_id = ?').run(Number(row.id));
  }
  const result = db
    .prepare('DELETE FROM agenda_items WHERE kind = ? AND done = 1')
    .run(toKind(kind));
  return Number(result.changes);
}

export function markAgendaNotified(id: number, reason: 'start' | 'end'): void {
  const column = reason === 'start' ? 'start_notified' : 'end_notified';
  requireDb()
    .prepare(`UPDATE agenda_items SET ${column} = 1, updated_at = ? WHERE id = ?`)
    .run(Date.now(), Number(id));
}

export function addAgendaSubtask(taskId: number, title: unknown, parentId?: number | null): AgendaSubtask {
  const parent = getAgendaItem(Number(taskId));
  if (!parent) throw new Error('任务不存在');
  const text = normalizeTitle(title);
  let parentSubtask: number | null = null;
  if (parentId !== undefined && parentId !== null) {
    const row = requireDb()
      .prepare('SELECT id, task_id FROM agenda_subtasks WHERE id = ?')
      .get(Number(parentId)) as { id: number; task_id: number } | undefined;
    if (!row || Number(row.task_id) !== Number(taskId)) throw new Error('父任务不存在');
    parentSubtask = Number(row.id);
  }
  const now = Date.now();
  const result = requireDb()
    .prepare(
      'INSERT INTO agenda_subtasks (task_id, parent_id, title, done, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?)'
    )
    .run(Number(taskId), parentSubtask, text, now, now);
  const id = Number(result.lastInsertRowid);
  const row = requireDb()
    .prepare('SELECT * FROM agenda_subtasks WHERE id = ?')
    .get(id) as SubtaskRow | undefined;
  if (!row) throw new Error('创建子任务失败');
  return mapSubtask(row);
}

export function updateAgendaSubtask(
  id: number,
  patch: { title?: string; done?: boolean }
): AgendaSubtask | null {
  const row = requireDb()
    .prepare('SELECT * FROM agenda_subtasks WHERE id = ?')
    .get(Number(id)) as SubtaskRow | undefined;
  if (!row) return null;
  const title = patch.title === undefined ? row.title : normalizeTitle(patch.title);
  const done = patch.done === undefined ? Number(row.done) === 1 : patch.done === true;
  requireDb()
    .prepare('UPDATE agenda_subtasks SET title = ?, done = ?, updated_at = ? WHERE id = ?')
    .run(title, done ? 1 : 0, Date.now(), Number(id));
  const next = requireDb()
    .prepare('SELECT * FROM agenda_subtasks WHERE id = ?')
    .get(Number(id)) as SubtaskRow | undefined;
  return next ? mapSubtask(next) : null;
}

export function removeAgendaSubtask(id: number): boolean {
  const db = requireDb();
  const rows = db.prepare('SELECT id, parent_id FROM agenda_subtasks').all() as unknown as Array<{
    id: number;
    parent_id: number | null;
  }>;
  const byParent = new Map<number | null, number[]>();
  for (const row of rows) {
    const parent = row.parent_id === null ? null : Number(row.parent_id);
    const list = byParent.get(parent) || [];
    list.push(Number(row.id));
    byParent.set(parent, list);
  }
  const target = Number(id);
  const ids: number[] = [];
  const queue = [target];
  while (queue.length) {
    const current = queue.shift() as number;
    ids.push(current);
    for (const child of byParent.get(current) || []) queue.push(child);
  }
  const statement = db.prepare('DELETE FROM agenda_subtasks WHERE id = ?');
  for (const item of ids) statement.run(item);
  return ids.length > 0;
}

function dayKey(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export function agendaStats(now = Date.now()): AgendaStats {
  const today = new Date(now);
  const days: AgendaDayStats[] = [];
  const index = new Map<string, AgendaDayStats>();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = dayKey(date.getTime());
      const entry = {
        date: key,
        tasksDone: 0,
        countdownsDone: 0,
        countdownSeconds: 0,
        focusSeconds: 0
      };
    days.push(entry);
    index.set(key, entry);
  }
  const doneRows = requireDb()
    .prepare('SELECT kind, completed_at FROM agenda_items WHERE done = 1 AND completed_at IS NOT NULL')
    .all() as unknown as Array<{ kind: string; completed_at: number }>;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6).getTime();
  for (const row of doneRows) {
    const entry = index.get(dayKey(Number(row.completed_at)));
    if (!entry) continue;
    if (toKind(row.kind) === 'countdown') entry.countdownsDone += 1;
    else entry.tasksDone += 1;
  }
  const sessions = requireDb()
    .prepare('SELECT ended_at, seconds FROM focus_sessions WHERE ended_at >= ?')
    .all(start) as unknown as Array<{ ended_at: number; seconds: number }>;
    for (const row of sessions) {
    const entry = index.get(dayKey(Number(row.ended_at)));
    if (entry) entry.focusSeconds += Math.max(0, Number(row.seconds) || 0);
    }
    const countdownRows = requireDb()
      .prepare(
        "SELECT created_at, end_at FROM agenda_items WHERE kind = 'countdown'"
      )
      .all() as unknown as Array<{
      created_at: number;
      end_at: number;
    }>;
    let totalCountdownSeconds = 0;
    for (const row of countdownRows) {
      const seconds = Math.max(0, Number(row.end_at) - Number(row.created_at)) / 1000;
      totalCountdownSeconds += seconds;
      const entry = index.get(dayKey(Number(row.created_at)));
      if (entry) entry.countdownSeconds += seconds;
    }
  const openRow = requireDb()
    .prepare("SELECT COUNT(*) AS count FROM agenda_items WHERE kind = 'task' AND done = 0")
    .get() as { count: number } | undefined;
  const totalRow = requireDb()
    .prepare("SELECT COUNT(*) AS count FROM agenda_items WHERE kind = 'task' AND done = 1")
    .get() as { count: number } | undefined;
  const todayEntry = index.get(dayKey(now));
  return {
    days,
    openTasks: Number(openRow?.count || 0),
    totalTasksDone: Number(totalRow?.count || 0),
      todayFocusSeconds: todayEntry?.focusSeconds || 0,
      weekFocusSeconds: days.reduce((total, day) => total + day.focusSeconds, 0),
      todayCountdownSeconds: todayEntry?.countdownSeconds || 0,
      weekCountdownSeconds: days.reduce((total, day) => total + day.countdownSeconds, 0),
      totalCountdownSeconds
    };
}
