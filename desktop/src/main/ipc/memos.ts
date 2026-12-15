import fs from 'node:fs';
import { ipcMain, shell } from 'electron';
import type { Result } from '../../shared/types';
import type { MemoFileResult, MemoInput, MemoItem, MemoPatch } from '../../shared/types';
import { failure } from './shared';
import { createMemo, listMemos, removeMemo, updateMemo } from '../library';
import {
  isBlockedMemoOpenTarget,
  memoAssetPathFromUrl,
  saveMemoFile,
  saveMemoFileFromPath,
  saveMemoImage,
  saveMemoImageFromPath
} from '../memoAssets';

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

  // 只接受 base64 数据（不接收任意路径），主进程嗅探文件头后写到 memo-assets。
  ipcMain.handle('memo:add-image', (_event, data: unknown): Result<{ url: string }> => {
    try {
      if (typeof data !== 'string') throw new Error('图片数据格式不正确');
      return ok(saveMemoImage(data));
    } catch (error) {
      return failure(error);
    }
  });

  // 从桌面端选中的本地文件直接落盘（路径由 preload 的 webUtils 提供），避免大文件走 base64。
  ipcMain.handle('memo:add-image-path', (_event, filePath: unknown): Result<{ url: string }> => {
    try {
      if (typeof filePath !== 'string') throw new Error('文件路径不正确');
      return ok(saveMemoImageFromPath(filePath));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'memo:add-file-path',
    (_event, filePath: unknown, name: unknown): Result<MemoFileResult> => {
      try {
        if (typeof filePath !== 'string') throw new Error('文件路径不正确');
        return ok(saveMemoFileFromPath(filePath, String(name || '附件')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  // 附件也只接受 base64 + 展示名：真实文件名/路径由主进程生成，避免任意路径写入与读取。
  ipcMain.handle(
    'memo:add-file',
    (_event, data: unknown, name: unknown): Result<MemoFileResult> => {
      try {
        if (typeof data !== 'string') throw new Error('文件数据格式不正确');
        return ok(saveMemoFile(data, String(name || '附件')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('memo:open-asset', async (_event, url: unknown): Promise<Result<boolean>> => {
    try {
      const target = memoAssetPathFromUrl(String(url || ''));
      if (!target || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
        throw new Error('附件不存在或已被移走');
      }
      if (isBlockedMemoOpenTarget(target)) {
        throw new Error('出于安全考虑，不支持直接打开可执行文件；请在文件管理器中手动打开');
      }
      const message = await shell.openPath(target);
      if (message) throw new Error(message);
      return ok(true);
    } catch (error) {
      return failure(error);
    }
  });
}
