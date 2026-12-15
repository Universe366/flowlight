import { BrowserWindow, nativeTheme } from 'electron';
import path from 'node:path';

let settingsWindow: BrowserWindow | null = null;

/** 独立设置窗口：不再依附主窗口，随身处/桌宠/小工具打开设置时只出现这个窗口。 */
export function openSettingsWindow(): BrowserWindow | null {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    if (!settingsWindow.isVisible()) settingsWindow.show();
    settingsWindow.focus();
    return settingsWindow;
  }

  try {
    const win = new BrowserWindow({
      width: 1080,
      height: 760,
      minWidth: 820,
      minHeight: 560,
      frame: false,
      show: false,
      center: true,
      title: '设置 - 流光',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#15181e' : '#f7f6f3',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
    settingsWindow = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });
    win.on('closed', () => {
      if (settingsWindow === win) settingsWindow = null;
    });
    const rendererUrl = process.env.ELECTRON_RENDERER_URL;
    const loading = rendererUrl
      ? win.loadURL(`${rendererUrl}?window=settings`)
      : win.loadFile(path.join(__dirname, '../renderer/index.html'), {
          query: { window: 'settings' }
        });
    void loading.catch((error: unknown) => {
      console.error('[settings] 页面加载失败:', (error as Error)?.message || error);
      if (!win.isDestroyed()) win.destroy();
    });
    return win;
  } catch (error) {
    console.error('[settings] 窗口创建失败:', (error as Error)?.message || error);
    settingsWindow = null;
    return null;
  }
}

export function getSettingsWindow(): BrowserWindow | null {
  return settingsWindow && !settingsWindow.isDestroyed() ? settingsWindow : null;
}
