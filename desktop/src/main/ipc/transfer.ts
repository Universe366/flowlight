import { BrowserWindow, ipcMain } from 'electron';
import type { Result } from '../../shared/types';
import type {
  TransferBrowseResult,
  TransferCopyTarget,
  TransferItem,
  TransferRoot,
  TransferShareState,
  TransferStartResult
} from '../../shared/transfer';
import { failure } from './shared';
import {
  addTransferPaths,
  browseTransferPath,
  clearTransferItems,
  copyTransferPath,
  listTransferItems,
  openTransferItem,
  openTransferWindow,
  openAnyPath,
  pickTransferFiles,
  pickTransferFolder,
  previewTransferPath,
  removeTransferItem,
  revealAnyPath,
  revealTransferItem,
  startTransferShare,
  stopTransferShare,
  transferShareState,
  transferShareQr,
  transferRoots
} from '../transferHub';

/**
 * 文件中转站 IPC：全部返回 Result<T>。
 *
 * 数据与窗口逻辑在 src/main/transferHub.ts；这里只做参数校验和错误包装。
 */

const ok = <T>(data: T): Result<T> => ({ ok: true, data });

let registered = false;

function senderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  const win = BrowserWindow.fromWebContents(event.sender);
  return win && !win.isDestroyed() ? win : null;
}

function normalizeTarget(value: unknown): TransferCopyTarget {
  return value === 'original' ? 'original' : 'stored';
}

export function registerTransferIpc(): void {
  if (registered) return;
  registered = true;

  ipcMain.handle('transfer:open-window', (): Result<boolean> => {
    try {
      return ok(Boolean(openTransferWindow()));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:list', async (): Promise<Result<TransferItem[]>> => {
    try {
      return ok(await listTransferItems());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:add', async (_event, paths: unknown): Promise<Result<TransferItem[]>> => {
    try {
      const list = Array.isArray(paths) ? paths.map((item) => String(item || '')) : [];
      if (!list.length) throw new Error('没有收到要加入中转站的路径');
      return ok(await addTransferPaths(list));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:pick-files', async (): Promise<Result<TransferItem[]>> => {
    try {
      return ok(await pickTransferFiles());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:pick-folder', async (): Promise<Result<TransferItem[]>> => {
    try {
      return ok(await pickTransferFolder());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:reveal', async (_event, id: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await revealTransferItem(String(id || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:open', async (_event, id: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await openTransferItem(String(id || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'transfer:copy-path',
    async (_event, id: unknown, target: unknown): Promise<Result<boolean>> => {
      try {
        return ok(await copyTransferPath(String(id || ''), normalizeTarget(target)));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:remove', async (_event, id: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await removeTransferItem(String(id || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:clear', async (): Promise<Result<boolean>> => {
    try {
      return ok(await clearTransferItems());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:start-share', async (): Promise<Result<TransferStartResult>> => {
    try {
      return ok(await startTransferShare());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:stop-share', (): Result<boolean> => {
    try {
      return ok(stopTransferShare());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:share-state', (): Result<TransferShareState> => {
    try {
      return ok(transferShareState());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'transfer:share-qr',
    async (_event, url: unknown): Promise<Result<{ dataUrl: string }>> => {
      try {
        return ok(await transferShareQr(String(url || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:roots', (): Result<TransferRoot[]> => {
    try {
      return ok(transferRoots());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:browse', async (_event, path?: unknown): Promise<Result<TransferBrowseResult>> => {
    try {
      return ok(await browseTransferPath(path ? String(path) : undefined));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'transfer:preview-path',
    async (_event, path: unknown): Promise<Result<{ dataUrl: string } | null>> => {
      try {
        return ok(await previewTransferPath(String(path || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:open-path', async (_event, path: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await openAnyPath(String(path || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:reveal-path', async (_event, path: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await revealAnyPath(String(path || '')));
    } catch (error) {
      return failure(error);
    }
  });

  // 独立窗口的顶栏按钮：只操作发起请求的窗口，不碰主窗口。
  ipcMain.handle('transfer:minimize', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win) throw new Error('窗口不可用');
      win.minimize();
      return ok(true);
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:close', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win) throw new Error('窗口不可用');
      win.close();
      return ok(true);
    } catch (error) {
      return failure(error);
    }
  });
}
