import { ipcMain } from 'electron';
import type { FocusMode, Result } from '../../shared/types';
import {
  checkFocus,
  getFocusState,
  pauseFocus,
  resetFocus,
  setFocusMode,
  setFocusPhases,
  setFocusTimer,
  skipFocusPhase,
  startFocus
} from '../library/focus';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = <T,>(error: unknown): Result<T> => ({
  ok: false,
  error: (error as Error)?.message || String(error)
});

export function registerFocusIpc(): void {
  const guard = <T,>(fn: () => T) => {
    try {
      return ok(fn());
    } catch (error) {
      return fail<T>(error);
    }
  };
  ipcMain.handle('focus:state', () => guard(() => getFocusState()));
  ipcMain.handle('focus:start', () => guard(() => startFocus()));
  ipcMain.handle('focus:pause', () => guard(() => pauseFocus()));
  ipcMain.handle('focus:reset', () => guard(() => resetFocus()));
  ipcMain.handle('focus:skip', () => guard(() => skipFocusPhase()));
  ipcMain.handle('focus:set-mode', (_event, mode: FocusMode) =>
    guard(() => setFocusMode(mode))
  );
  ipcMain.handle('focus:set-timer', (_event, minutes: number) =>
    guard(() => setFocusTimer(Number(minutes)))
  );
  ipcMain.handle(
    'focus:set-phases',
    (_event, work: number, short: number, long: number) =>
      guard(() => setFocusPhases(Number(work), Number(short), Number(long)))
  );
  // 诊断 / 测试用：手动跑一次到点检查。
  ipcMain.handle('focus:check', () => guard(() => checkFocus()))
}
