import { ipcMain } from 'electron';
import type { Result } from '../../shared/types';
import { failure } from './shared';
import { islandOpenView, islandSetExpanded } from '../island';

const ok = <T>(data: T): Result<T> => ({ ok: true, data });

/** 灵动岛窗口的 IPC（展开/折叠与点击导航）。 */
export function registerIslandHandlers(): void {
  ipcMain.handle('island:set-expanded', (_event, next: unknown): Result<boolean> => {
    try {
      return ok(islandSetExpanded(next === true));
    } catch (error) {
      return failure(error);
    }
  });
  ipcMain.handle('island:open-view', (_event, kind: unknown): Result<boolean> => {
    try {
      return ok(islandOpenView(String(kind || 'task')));
    } catch (error) {
      return failure(error);
    }
  });
}
