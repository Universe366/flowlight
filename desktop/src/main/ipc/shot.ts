import { BrowserWindow, ipcMain } from 'electron';
import {
  beginRegionCapture,
  completeColorPick,
  completeRegionCapture,
  shotOverlayPayload,
  type ShotSelection
} from '../shotOverlay';

/** 框选截图相关 IPC：桌宠发起、覆盖窗取图与回传结果。 */
export function registerShotIpc(): void {
  ipcMain.handle('shot:capture-region', async (event, mode?: string) => {
    if (mode === 'whiteboard') {
      // 白板截图导入：先临时隐藏发起窗口，避免把白板自己截进画面。
      const source = BrowserWindow.fromWebContents(event.sender);
      const hidden = Boolean(source && !source.isDestroyed() && source.isVisible() && !source.isMinimized());
      if (hidden && source) {
        source.hide();
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      try {
        return await beginRegionCapture('whiteboard');
      } finally {
        if (hidden && source && !source.isDestroyed()) source.show();
      }
    }
    return beginRegionCapture(mode === 'transfer' ? 'transfer' : 'chat');
  });
  ipcMain.handle('color:pick', async () => beginRegionCapture('color'));
  ipcMain.handle('color:pick-done', (_event, hex: string) => completeColorPick(String(hex || '')));
  ipcMain.handle('shot:init', () => shotOverlayPayload());
  ipcMain.handle('shot:done', (_event, payload: ShotSelection | null) => {
    completeRegionCapture(payload);
  });
}
