import { ipcMain } from 'electron';
import type { Result } from '../../shared/types';
import type { MemoInput, MemoItem, MemoPatch } from '../../shared/types';
import { failure } from './shared';
import { createMemo, listMemos, removeMemo, updateMemo } from '../library';

const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export function registerMemoIpc(): void {
  ipcMain.handle('memo:list', (): Result<MemoItem[]> => {
    try {
      return ok(listMemos());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('memo:create', (_event, input?: unknown): Result<MemoItem> => {
    try {
      return ok(createMemo((input || {}) as MemoInput));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'memo:update',
    (_event, id: unknown, patch: unknown): Result<MemoItem> => {
      try {
        return ok(updateMemo(Number(id), (patch || {}) as MemoPatch));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('memo:remove', (_event, id: unknown): Result<boolean> => {
    try {
      return ok(removeMemo(Number(id)));
    } catch (error) {
      return failure(error);
    }
  });
}
