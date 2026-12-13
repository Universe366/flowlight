import { ipcMain } from 'electron';
import {
  beginRegionCapture,
  completeColorPick,
  completeRegionCapture,
  shotOverlayPayload,
  type ShotSelection
} from '../shotOverlay';

/** 框选截图相关 IPC：桌宠发起、覆盖窗取图与回传结果。 */
export function registerShotIpc(): void {
  ipcMain.handle('shot:capture-region', async (_event, mode?: string) =>
    beginRegionCapture(mode === 'transfer' ? 'transfer' : 'chat')
  );
  ipcMain.handle('color:pick', async () => beginRegionCapture('color'));
  ipcMain.handle('color:pick-done', (_event, hex: string) => completeColorPick(String(hex || '')));
  ipcMain.handle('shot:init', () => shotOverlayPayload());
  ipcMain.handle('shot:done', (_event, payload: ShotSelection | null) => {
    completeRegionCapture(payload);
  });
}
