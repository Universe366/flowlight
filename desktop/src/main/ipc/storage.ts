import { ipcMain } from 'electron';
import type { Result, StorageCategoryChangeResult, StorageCategoryId, StorageCategoryInfo } from '../../shared/types';
import { failure } from './shared';
import { changeStorageCategory, clearStorageCache, resetStorageCategory, storageCategoryInfos } from '../storageLocations';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const IDS: StorageCategoryId[] = ['media', 'transfer', 'runtime', 'downloads', 'cache'];

function assertId(value: unknown): StorageCategoryId {
  if (!IDS.includes(value as StorageCategoryId)) throw new Error('未知的存储类别');
  return value as StorageCategoryId;
}

export function registerStorageIpc(): void {
  ipcMain.handle('storage:categories', async (): Promise<Result<StorageCategoryInfo[]>> => {
    try {
      return ok(await storageCategoryInfos());
    } catch (error) {
      return failure<StorageCategoryInfo[]>(error);
    }
  });
  ipcMain.handle('storage:change-category', async (_event, id: unknown): Promise<Result<StorageCategoryChangeResult>> => {
    try {
      return ok(await changeStorageCategory(assertId(id)));
    } catch (error) {
      return failure<StorageCategoryChangeResult>(error);
    }
  });
  ipcMain.handle('storage:reset-category', async (_event, id: unknown): Promise<Result<StorageCategoryChangeResult>> => {
    try {
      return ok(await resetStorageCategory(assertId(id)));
    } catch (error) {
      return failure<StorageCategoryChangeResult>(error);
    }
  });
  ipcMain.handle('storage:clear-cache', async (): Promise<Result<{ freed: number }>> => {
    try {
      return ok(await clearStorageCache());
    } catch (error) {
      return failure<{ freed: number }>(error);
    }
  });
}
