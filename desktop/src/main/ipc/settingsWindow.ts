import { BrowserWindow, ipcMain } from 'electron';
import { showMainWindowWithEvent } from '../mainWindowShow';

/** 独立设置窗口的关闭与跳转到主窗口字幕面板。 */
export function registerSettingsWindowIpc(): void {
  ipcMain.handle('settings:window-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
  });
  ipcMain.handle('settings:open-subtitles', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win && !win.isDestroyed()) win.close();
    showMainWindowWithEvent('ui:open-subtitles', null);
  });
}
