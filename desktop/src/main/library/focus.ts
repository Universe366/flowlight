/** 计时器 / 番茄钟：状态落在 library.db，主进程负责到点切换与通知。 */
import type { FocusMode, FocusPhase, FocusState } from '../../shared/types';
import { FOCUS_PHASE_SECONDS, nextFocusPhase } from '../../shared/agenda';
import { requireDb } from './db';

interface FocusRow {
  mode: string;
  timer_minutes: number;
  running: number;
  phase: string;
  rounds: number;
  remaining_ms: number;
  started_at: number | null;
  work_minutes: number;
  short_minutes: number;
  long_minutes: number;
  updated_at: number;
}

export interface FocusFinish {
  mode: FocusMode;
  phase: FocusPhase;
  seconds: number;
  nextPhase: FocusPhase | null;
  autoStarted: boolean;
}

function toMode(value: unknown): FocusMode {
  return value === 'pomodoro' ? 'pomodoro' : 'timer';
}

function toPhase(value: unknown): FocusPhase {
  return value === 'short' || value === 'long' ? value : 'work';
}

function readRow(): FocusRow {
  const row = requireDb().prepare('SELECT * FROM focus_state WHERE id = 1').get() as
    | FocusRow
    | undefined;
  return (
    row || {
      mode: 'timer',
      timer_minutes: 25,
      running: 0,
      phase: 'work',
      rounds: 0,
      remaining_ms: 25 * 60_000,
      started_at: null,
      work_minutes: 25,
      short_minutes: 5,
      long_minutes: 15,
      updated_at: 0
    }
  );
}

function phaseDuration(row: FocusRow): number {
  return row.mode === 'timer'
    ? Math.max(1, Number(row.timer_minutes) || 25) * 60_000
    : phaseMinutes(row, toPhase(row.phase)) * 60_000;
}

function phaseMinutes(row: FocusRow, phase: FocusPhase): number {
  const value =
    phase === 'work'
      ? Number(row.work_minutes)
      : phase === 'short'
        ? Number(row.short_minutes)
        : Number(row.long_minutes);
  return Math.max(1, Math.min(180, Number.isFinite(value) ? value : FOCUS_PHASE_SECONDS[phase] / 60));
}

function remainingOf(row: FocusRow, now = Date.now()): number {
  if (row.running === 1 && row.started_at !== null) {
    return Math.max(0, Number(row.remaining_ms) - (now - Number(row.started_at)));
  }
  return Math.max(0, Number(row.remaining_ms));
}

function writeRow(patch: Partial<FocusRow>): void {
  const current = readRow();
  const next = { ...current, ...patch, updated_at: Date.now() };
  requireDb()
    .prepare(
      `UPDATE focus_state SET mode = ?, timer_minutes = ?, running = ?, phase = ?, rounds = ?,
       remaining_ms = ?, started_at = ?, work_minutes = ?, short_minutes = ?, long_minutes = ?,
       updated_at = ? WHERE id = 1`
    )
    .run(
      next.mode,
      next.timer_minutes,
      next.running,
      next.phase,
      next.rounds,
      next.remaining_ms,
      next.started_at,
      next.work_minutes,
      next.short_minutes,
      next.long_minutes,
      next.updated_at
    );
}

function focusSecondsSince(since: number): number {
  const row = requireDb()
    .prepare('SELECT COALESCE(SUM(seconds), 0) AS total FROM focus_sessions WHERE ended_at >= ?')
    .get(since) as { total: number } | undefined;
  return Math.max(0, Number(row?.total) || 0);
}

function startOfToday(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function startOfWeek(now: number): number {
  const today = new Date(startOfToday(now));
  today.setDate(today.getDate() - 6);
  return today.getTime();
}

export function getFocusState(now = Date.now()): FocusState {
  const row = readRow();
  return {
    mode: toMode(row.mode),
    timerMinutes: Math.max(1, Math.min(180, Number(row.timer_minutes) || 25)),
    workMinutes: phaseMinutes(row, 'work'),
    shortMinutes: phaseMinutes(row, 'short'),
    longMinutes: phaseMinutes(row, 'long'),
    running: row.running === 1,
    phase: toPhase(row.phase),
    rounds: Math.max(0, Number(row.rounds) || 0),
    remainingMs: remainingOf(row, now),
    startedAt: row.started_at === null ? null : Number(row.started_at),
    todayFocusSeconds: focusSecondsSince(startOfToday(now)),
    weekFocusSeconds: focusSecondsSince(startOfWeek(now))
  };
}

export function setFocusMode(mode: FocusMode, now = Date.now()): FocusState {
  const row = readRow();
  const nextMode = toMode(mode);
  const remaining =
    nextMode === 'timer'
      ? Math.max(1, Number(row.timer_minutes) || 25) * 60_000
      : phaseMinutes(row, 'work') * 60_000;
  writeRow({
    mode: nextMode,
    phase: 'work',
    running: 0,
    started_at: null,
    remaining_ms: remaining
  });
  return getFocusState(now);
}

export function setFocusTimer(minutes: number, now = Date.now()): FocusState {
  const value = Math.max(1, Math.min(180, Math.round(Number(minutes) || 25)));
  writeRow({
    mode: 'timer',
    timer_minutes: value,
    running: 0,
    phase: 'work',
    started_at: null,
    remaining_ms: value * 60_000
  });
  return getFocusState(now);
}

export function setFocusPhases(
  work: number,
  short: number,
  long: number,
  now = Date.now()
): FocusState {
  const clamp = (value: number, fallback: number) =>
    Math.max(1, Math.min(180, Math.round(Number(value) || fallback)));
  const row = readRow();
  const next = {
    work_minutes: clamp(work, 25),
    short_minutes: clamp(short, 5),
    long_minutes: clamp(long, 15)
  };
  const remaining =
    row.mode === 'timer'
      ? Number(row.remaining_ms)
      : row.running === 1
        ? Number(row.remaining_ms)
        : phaseMinutes({ ...row, ...next }, toPhase(row.phase)) * 60_000;
  writeRow({ ...next, remaining_ms: remaining });
  return getFocusState(now);
}

export function startFocus(now = Date.now()): FocusState {
  const row = readRow();
  if (row.running === 1) return getFocusState(now);
  const remaining = remainingOf(row, now) || phaseDuration(row);
  writeRow({ running: 1, started_at: now, remaining_ms: remaining });
  return getFocusState(now);
}

export function pauseFocus(now = Date.now()): FocusState {
  const row = readRow();
  if (row.running !== 1) return getFocusState(now);
  writeRow({ running: 0, started_at: null, remaining_ms: remainingOf(row, now) });
  return getFocusState(now);
}

export function resetFocus(now = Date.now()): FocusState {
  const row = readRow();
  writeRow({
    running: 0,
    started_at: null,
    remaining_ms: phaseDuration(row)
  });
  return getFocusState(now);
}

export function skipFocusPhase(now = Date.now()): FocusState {
  const row = readRow();
  if (toMode(row.mode) !== 'pomodoro') return resetFocus(now);
  const phase = toPhase(row.phase);
  const rounds = phase === 'work' ? Number(row.rounds) + 1 : Number(row.rounds);
  const next = nextFocusPhase(phase, rounds);
  writeRow({
    phase: next,
    rounds,
    running: 0,
    started_at: null,
    remaining_ms: phaseMinutes(row, next) * 60_000
  });
  return getFocusState(now);
}

function recordSession(mode: FocusMode, phase: FocusPhase, startedAt: number, endedAt: number, seconds: number): void {
  if (seconds <= 0) return;
  requireDb()
    .prepare(
      'INSERT INTO focus_sessions (mode, phase, started_at, ended_at, seconds, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(mode, phase, startedAt, endedAt, Math.round(seconds), Date.now());
}

/** 到点检查；返回本次结束的阶段，供主进程发通知。 */
export function checkFocus(now = Date.now()): FocusFinish | null {
  const row = readRow();
  if (row.running !== 1 || row.started_at === null) return null;
  const elapsed = now - Number(row.started_at);
  if (elapsed < Number(row.remaining_ms)) return null;
  const overdue = elapsed - Number(row.remaining_ms);
  const mode = toMode(row.mode);
  const phase = toPhase(row.phase);
  const seconds = Math.round(Number(row.remaining_ms) / 1000);
  if (mode === 'timer') {
    recordSession('timer', 'work', Number(row.started_at), now, seconds);
    writeRow({ running: 0, started_at: null, remaining_ms: 0 });
    return { mode, phase: 'work', seconds, nextPhase: null, autoStarted: false };
  }
  const rounds = phase === 'work' ? Number(row.rounds) + 1 : Number(row.rounds);
  const next = nextFocusPhase(phase, rounds);
  if (phase === 'work') {
    recordSession('pomodoro', 'work', Number(row.started_at), now, seconds);
  }
  // 应用关了太久就停在下一阶段，避免一开机连跳好几轮。
  const autoStart = overdue < 2 * 60_000;
  writeRow({
    phase: next,
    rounds,
    running: autoStart ? 1 : 0,
    started_at: autoStart ? now : null,
    remaining_ms: phaseMinutes(row, next) * 60_000
  });
  return { mode, phase, seconds, nextPhase: next, autoStarted: autoStart };
}
