import { ipcMain } from 'electron';
import type { Result } from '../../shared/types';
import { loadSettings } from '../settings';
import {
  companionDockSnapshot,
  companionDockTo,
  companionToggleDock,
  companionUndock,
  markCompanionRendererReady,
  openCompanionConversation,
  sendPageToCompanion,
  closeCompanionWindow,
  companionAlwaysOnTop,
  companionWebZoom,
  companionWebZoomFactor,
  setCompanionAlwaysOnTop,
  companionWebClose,
  companionWebNavigate,
  companionWebOpen,
  getCompanionWindow,
  openCompanionWindow,
  restoreFromCompanion,
  setCompanionClosedHandler
} from '../companion';
import { noteCompanionActivity } from '../companionDock';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = (error: unknown): Result<boolean> => ({
  ok: false,
  error: (error as Error)?.message || String(error)
});

function normalizeUrl(raw: string): string {
  let url = String(raw || '').trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  return url;
}

export function registerCompanionIpc(): void {
  ipcMain.handle('companion:open', () => {
    openCompanionWindow();
    return ok(true);
  });

  ipcMain.handle('companion:close', (event) => {
    companionWebClose();
    closeCompanionWindow(event.sender);
    return ok(true);
  });

  ipcMain.handle('companion:restore-main', (event) => {
    companionWebClose();
    restoreFromCompanion(event.sender);
    return ok(true);
  });

  ipcMain.handle('companion:open-url', (_event, raw: string) => {
    try {
      if (!getCompanionWindow()) return fail('随身窗口未打开');
      const url = normalizeUrl(raw);
      if (!url) return fail('请输入网址');
      companionWebOpen(url);
      return ok(true);
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('companion:open-page', (_event, pageId: string) => {
    try {
      if (!getCompanionWindow()) return fail('随身窗口未打开');
      const page = loadSettings().general.sidebarPages.find((item) => item.id === pageId);
      if (!page) return fail('找不到这个侧栏网页');
      companionWebOpen(page.url);
      return ok(true);
    } catch (error) {
      return fail(error);
    }
  });

  ipcMain.handle('companion:web-back', () => {
    companionWebNavigate('back');
    return ok(true);
  });
  ipcMain.handle('companion:web-forward', () => {
    companionWebNavigate('forward');
    return ok(true);
  });
  ipcMain.handle('companion:web-reload', () => {
    companionWebNavigate('reload');
    return ok(true);
  });
  ipcMain.handle('companion:set-always-on-top', (_event, enabled: boolean) => {
    return ok(setCompanionAlwaysOnTop(enabled === true));
  });
  ipcMain.handle('companion:get-always-on-top', () => ok(companionAlwaysOnTop()));
  ipcMain.handle('companion:web-zoom', (_event, action: 'in' | 'out' | 'reset') => {
    return ok(companionWebZoom(action));
  });
  ipcMain.handle('companion:web-zoom-get', () => ok(companionWebZoomFactor()));

  ipcMain.handle('companion:close-page', () => {
    companionWebClose();
    return ok(true);
  });

  ipcMain.handle('companion:dock', (_event, edge?: 'left' | 'right' | 'top' | 'bottom') => {
    return ok(companionDockTo(edge));
  });

  ipcMain.handle('companion:undock', () => ok(companionUndock()));

  ipcMain.handle('companion:toggle-dock', (_event, edge?: 'left' | 'right' | 'top' | 'bottom') => {
    return ok(companionToggleDock(edge));
  });

  ipcMain.handle('companion:dock-state', () => ok(companionDockSnapshot()));

  ipcMain.on('companion:activity', () => noteCompanionActivity());
  ipcMain.on('companion:ready', (event) => {
    if (event.sender === getCompanionWindow()?.webContents) markCompanionRendererReady();
  });

  ipcMain.handle('companion:send-page', (_event, url: string) =>
    ok(sendPageToCompanion(String(url || '')))
  );

  ipcMain.handle('companion:open-conversation', (_event, id: number) =>
    ok(openCompanionConversation(Number(id)))
  );

  setCompanionClosedHandler(() => {
    companionWebClose();
  });
}
