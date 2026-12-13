import { BrowserWindow, ipcMain } from 'electron';
import type { Result } from '../../shared/types';
import type {
  TransferAddResult,
  TransferBrowseResult,
  TransferConfig,
  TransferCopyTarget,
  TransferItem,
  TransferRoot,
  TransferShareState,
  TransferStartResult,
  TransferUsage
} from '../../shared/transfer';
import { failure } from './shared';
import {
  addTransferPaths,
  addTransferImage,
  browseTransferPath,
  cancelTransferAdd,
  clearTransferTrash,
  clearTransferItems,
  copyTransferPath,
  createFolderInPath,
  createTransferFolder,
  duplicateTransferItem,
  getTransferConfig,
  listTransferItems,
    listTransferTrash,
    moveTransferPath,
  openTransferItem,
  openTransferRoot,
  openTransferWindow,
  openAnyPath,
  pickTransferFiles,
  pickTransferFolder,
    pickTransferPaths,
    pickTransferStorageDir,
    pasteTransferClipboard,
  previewTransferPath,
  purgeTransferItem,
  renameAnyPath,
  renameTransferItem,
  removeAnyPath,
  removeTransferItem,
  restoreTransferItem,
  revealAnyPath,
  revealTransferItem,
    rotateTransferShare,
    reorderTransferItems,
    setTransferConfig,
    setTransferStorageDir,
  setTransferTags,
  startDragAnyPath,
  startDragTransfer,
  startTransferShare,
  stopTransferShare,
  toggleTransferFavorite,
  touchTransferItem,
  transferUsage,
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

  ipcMain.handle(
    'transfer:add',
    async (
      _event,
      paths: unknown,
      options?: unknown
    ): Promise<Result<TransferAddResult>> => {
      try {
        const list = Array.isArray(paths) ? paths.map((item) => String(item || '')) : [];
        if (!list.length) throw new Error('没有收到要加入中转站的路径');
        const raw = (options || {}) as { batchId?: unknown; allowDuplicate?: unknown };
        return ok(
          await addTransferPaths(list, {
            batchId: raw.batchId === undefined ? undefined : String(raw.batchId),
            allowDuplicate: raw.allowDuplicate === true
          })
        );
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:cancel', (_event, batchId: unknown): Result<boolean> => {
    try {
      return ok(cancelTransferAdd(String(batchId || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:trash-list', async (): Promise<Result<TransferItem[]>> => {
    try {
      return ok(await listTransferTrash());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:restore', async (_event, id: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await restoreTransferItem(String(id || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:purge', async (_event, id: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await purgeTransferItem(String(id || '')));
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:trash-clear', async (): Promise<Result<boolean>> => {
    try {
      return ok(await clearTransferTrash());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:usage', async (): Promise<Result<TransferUsage>> => {
    try {
      return ok(await transferUsage());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:config', async (): Promise<Result<TransferConfig>> => {
    try {
      return ok(await getTransferConfig());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'transfer:set-config',
    async (_event, days: unknown): Promise<Result<TransferConfig>> => {
      try {
        return ok(await setTransferConfig(Number(days)));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:pick-storage-dir',
    async (): Promise<Result<{ canceled: boolean; dir?: string }>> => {
      try {
        return ok(await pickTransferStorageDir());
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:set-storage-dir',
    async (_event, dir: unknown): Promise<Result<TransferConfig>> => {
      try {
        return ok(
          await setTransferStorageDir(dir === null || dir === undefined ? null : String(dir))
        );
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:reorder',
    async (_event, ids: unknown): Promise<Result<boolean>> => {
      try {
        return ok(await reorderTransferItems(Array.isArray(ids) ? ids.map(String) : []));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:move-path',
    async (_event, sourcePath: unknown, targetDir: unknown): Promise<Result<string>> => {
      try {
        return ok(await moveTransferPath(String(sourcePath || ''), String(targetDir || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:favorite',
    async (_event, id: unknown): Promise<Result<boolean>> => {
      try {
        return ok(await toggleTransferFavorite(String(id || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:tags',
    async (_event, id: unknown, tags: unknown): Promise<Result<string[]>> => {
      try {
        return ok(await setTransferTags(String(id || ''), tags));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:duplicate',
    async (_event, id: unknown): Promise<Result<TransferItem>> => {
      try {
        return ok(await duplicateTransferItem(String(id || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:add-image',
    async (_event, dataUrl: unknown, name: unknown): Promise<Result<TransferItem>> => {
      try {
        return ok(
          await addTransferImage(String(dataUrl || ''), name === undefined ? undefined : String(name))
        );
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:paste-clipboard', async (): Promise<Result<TransferAddResult>> => {
    try {
      return ok(await pasteTransferClipboard());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'transfer:remove-path',
    async (_event, target: unknown): Promise<Result<boolean>> => {
      try {
        return ok(await removeAnyPath(String(target || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:start-drag',
    async (event, id: unknown): Promise<Result<boolean>> => {
      try {
        return ok(await startDragTransfer(String(id || ''), event.sender));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:start-drag-path',
    async (event, target: unknown): Promise<Result<boolean>> => {
      try {
        return ok(await startDragAnyPath(String(target || ''), event.sender));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:create-folder',
    async (_event, name?: unknown): Promise<Result<TransferItem>> => {
      try {
        return ok(await createTransferFolder(name === undefined ? undefined : String(name)));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:rename',
    async (_event, id: unknown, name: unknown): Promise<Result<TransferItem>> => {
      try {
        return ok(await renameTransferItem(String(id || ''), String(name ?? '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:mkdir',
    async (_event, parentPath: unknown): Promise<Result<string>> => {
      try {
        return ok(await createFolderInPath(String(parentPath || '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'transfer:rename-path',
    async (_event, target: unknown, name: unknown): Promise<Result<string>> => {
      try {
        return ok(await renameAnyPath(String(target || ''), String(name ?? '')));
      } catch (error) {
        return failure(error);
      }
    }
  );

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

  ipcMain.handle(
    'transfer:pick-paths',
    async (_event, kind: unknown): Promise<Result<string[]>> => {
      try {
        return ok(await pickTransferPaths(kind === 'folder' ? 'folder' : 'files'));
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:open-root', async (): Promise<Result<boolean>> => {
    try {
      return ok(await openTransferRoot());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('transfer:touch', async (_event, id: unknown): Promise<Result<boolean>> => {
    try {
      return ok(await touchTransferItem(String(id || '')));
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

  ipcMain.handle('transfer:roots', async (): Promise<Result<TransferRoot[]>> => {
    try {
      return ok(await transferRoots());
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'transfer:browse',
    async (_event, path?: unknown, offset?: unknown, limit?: unknown): Promise<Result<TransferBrowseResult>> => {
      try {
        return ok(
          await browseTransferPath(
            path ? String(path) : undefined,
            Number(offset) || 0,
            Number(limit) || 0
          )
        );
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('transfer:rotate-share', async (): Promise<Result<TransferStartResult>> => {
    try {
      return ok(await rotateTransferShare());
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
