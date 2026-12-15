import { ipcMain } from 'electron';
import type { NoteWebState, Result } from '../../shared/types';
import {
  noteWebBack,
  noteWebExternal,
  noteWebForward,
  noteWebHide,
  noteWebOpen,
  noteWebReload,
  noteWebSetBounds,
  noteWebSetVisible,
  noteWebState,
  noteWebStop
} from '../noteWeb';
import { failure } from './shared';

const ok = <T>(data: T): Result<T> => ({ ok: true, data });

/** 笔记侧栏内嵌网页的 IPC；网页视图只能挂在随身窗口上。 */
export function registerNoteWebIpc(): void {
  ipcMain.handle('note-web:open', (_event, raw: unknown): Result<NoteWebState> => {
    try {
      return ok(noteWebOpen(String(raw || '')));
    } catch (error) {
      return failure(error);
    }
  });
  ipcMain.on('note-web:bounds', (_event, rect: { x?: unknown; y?: unknown; width?: unknown; height?: unknown }) => {
    noteWebSetBounds(rect || {});
  });
  ipcMain.on('note-web:visible', (_event, visible: unknown) => noteWebSetVisible(visible === true));
  ipcMain.on('note-web:hide', () => noteWebHide());
  ipcMain.handle('note-web:back', () => ok(noteWebBack()));
  ipcMain.handle('note-web:forward', () => ok(noteWebForward()));
  ipcMain.handle('note-web:reload', () => ok(noteWebReload()));
  ipcMain.handle('note-web:stop', () => ok(noteWebStop()));
  ipcMain.handle('note-web:external', async (): Promise<Result<boolean>> => {
    try {
      return ok(await noteWebExternal());
    } catch (error) {
      return failure(error);
    }
  });
  ipcMain.handle('note-web:state', () => ok(noteWebState()));
}
