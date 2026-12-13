import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { Result } from '../../shared/types';
import { failure } from './shared';
import { openToolboxWindow } from '../toolboxWindow';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });

function senderWindow(event: IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

/**
 * 小工具窗口的窗口级 IPC。
 * 页面本身不依赖 preload 新 API（关闭用 window.close()）；这里保留最小能力，
 * 便于主进程菜单/快捷键统一拉起窗口，以及后续需要时直接接入窗口按钮。
 */
export function registerToolboxIpc(): void {
  ipcMain.handle('toolbox:open', (): Result<boolean> => {
    try {
      const win = openToolboxWindow();
      if (!win) throw new Error('无法打开小工具窗口');
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('toolbox:minimize', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win || win.isDestroyed()) throw new Error('小工具窗口不可用');
      win.minimize();
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('toolbox:close', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win || win.isDestroyed()) throw new Error('小工具窗口不可用');
      win.close();
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });
}
