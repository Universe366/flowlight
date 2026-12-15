import { BrowserWindow, nativeTheme } from 'electron';
import path from 'node:path';

let whiteboardWindow: BrowserWindow | null = null;

/** 白板窗口：独立窗口，内部是无限画布（缩放/平移/手绘/图片/便签）。 */
export function openWhiteboardWindow(): BrowserWindow | null {
  if (whiteboardWindow && !whiteboardWindow.isDestroyed()) {
    if (whiteboardWindow.isMinimized()) whiteboardWindow.restore();
    if (!whiteboardWindow.isVisible()) whiteboardWindow.show();
    whiteboardWindow.focus();
    return whiteboardWindow;
  }
  try {
    const win = new BrowserWindow({
      width: 1180,
      height: 760,
      minWidth: 720,
      minHeight: 480,
      frame: false,
      show: false,
      center: true,
      title: '白板',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f172a' : '#f8fafc',
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
    whiteboardWindow = win;
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });
    win.on('closed', () => {
      if (whiteboardWindow === win) whiteboardWindow = null;
    });
    win.on('maximize', () => win.webContents.send('whiteboard:maximized', true));
    win.on('unmaximize', () => win.webContents.send('whiteboard:maximized', false));
    const rendererUrl = process.env.ELECTRON_RENDERER_URL;
    const loading = rendererUrl
      ? win.loadURL(`${rendererUrl}?window=whiteboard`)
      : win.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { window: 'whiteboard' } });
    void loading.catch((error: unknown) => {
      console.error('[whiteboard] 页面加载失败:', (error as Error)?.message || error);
      if (!win.isDestroyed()) win.destroy();
    });
    return win;
  } catch (error) {
    console.error('[whiteboard] 窗口创建失败:', (error as Error)?.message || error);
    whiteboardWindow = null;
    return null;
  }
}

export function getWhiteboardWindow(): BrowserWindow | null {
  return whiteboardWindow && !whiteboardWindow.isDestroyed() ? whiteboardWindow : null;
}
