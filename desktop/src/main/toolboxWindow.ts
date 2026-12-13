import { BrowserWindow, nativeTheme } from 'electron';
import path from 'node:path';

let toolboxWindow: BrowserWindow | null = null;

/**
 * 小工具窗口：独立、无边框、可缩放。
 * 渲染层只依赖 localStorage，不新增 preload API；顶栏由页面自绘。
 */
export function openToolboxWindow(): BrowserWindow | null {
  if (toolboxWindow && !toolboxWindow.isDestroyed()) {
    if (toolboxWindow.isMinimized()) toolboxWindow.restore();
    if (!toolboxWindow.isVisible()) toolboxWindow.show();
    toolboxWindow.focus();
    return toolboxWindow;
  }

  try {
    const win = new BrowserWindow({
      width: 720,
      height: 560,
      minWidth: 520,
      minHeight: 400,
      frame: false,
      show: false,
      center: true,
      title: '小工具',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#12110f' : '#f6f5f1',
      autoHideMenuBar: true,
      maximizable: false,
      fullscreenable: false,
      webPreferences: {
        preload: path.join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    });
    toolboxWindow = win;

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) win.show();
    });
    win.on('closed', () => {
      if (toolboxWindow === win) toolboxWindow = null;
    });

    const rendererUrl = process.env.ELECTRON_RENDERER_URL;
    const loading = rendererUrl
      ? win.loadURL(`${rendererUrl}?window=toolbox`)
      : win.loadFile(path.join(__dirname, '../renderer/index.html'), {
          query: { window: 'toolbox' }
        });
    void loading.catch((error: unknown) => {
      console.error('[toolbox] 页面加载失败:', (error as Error)?.message || error);
      if (!win.isDestroyed()) win.destroy();
    });

    return win;
  } catch (error) {
    console.error('[toolbox] 窗口创建失败:', (error as Error)?.message || error);
    toolboxWindow = null;
    return null;
  }
}
