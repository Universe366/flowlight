import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { Result, WhiteboardMeta, WhiteboardRecord } from '../../shared/types';
import { failure } from './shared';
import { openWhiteboardWindow, getWhiteboardWindow } from '../whiteboardWindow';
import { deleteWhiteboard, listWhiteboards, loadWhiteboard, saveWhiteboard } from '../whiteboardStore';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });

function senderWindow(event: IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender);
}

export function registerWhiteboardIpc(): void {
  ipcMain.handle('whiteboard:open', (): Result<boolean> => {
    try {
      const win = openWhiteboardWindow();
      if (!win) throw new Error('无法打开白板窗口');
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('whiteboard:list', (): Result<WhiteboardMeta[]> => {
    try {
      return ok(listWhiteboards());
    } catch (error) {
      return failure<WhiteboardMeta[]>(error);
    }
  });

  ipcMain.handle('whiteboard:load', (_event, id: unknown): Result<WhiteboardRecord | null> => {
    try {
      return ok(loadWhiteboard(String(id || '')));
    } catch (error) {
      return failure<WhiteboardRecord | null>(error);
    }
  });

  ipcMain.handle('whiteboard:save', (_event, record: unknown): Result<WhiteboardMeta> => {
    try {
      const input = record && typeof record === 'object' ? record as Partial<WhiteboardRecord> : null;
      if (!input) throw new Error('无效的白板数据');
      return ok(saveWhiteboard({ ...input, data: String(input.data || '') }));
    } catch (error) {
      return failure<WhiteboardMeta>(error);
    }
  });

  ipcMain.handle('whiteboard:delete', (_event, id: unknown): Result<boolean> => {
    try {
      return ok(deleteWhiteboard(String(id || '')));
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('whiteboard:minimize', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win || win.isDestroyed()) throw new Error('白板窗口不可用');
      win.minimize();
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('whiteboard:maximize-toggle', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win || win.isDestroyed()) throw new Error('白板窗口不可用');
      if (win.isMaximized()) win.unmaximize(); else win.maximize();
      return ok(win.isMaximized());
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('whiteboard:close', (event): Result<boolean> => {
    try {
      const win = senderWindow(event);
      if (!win || win.isDestroyed()) throw new Error('白板窗口不可用');
      win.close();
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });

  ipcMain.handle('whiteboard:focus-main', (): Result<boolean> => {
    try {
      const win = getWhiteboardWindow();
      if (!win) throw new Error('白板窗口不可用');
      win.focus();
      return ok(true);
    } catch (error) {
      return failure<boolean>(error);
    }
  });
}
