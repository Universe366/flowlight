import { WebContentsView, nativeTheme, session as electronSession } from 'electron';
import type { BrowserWindow, Rectangle, Session } from 'electron';

export type BrowserViewBackground = 'theme' | 'white' | 'transparent';

export interface BrowserViewOptions {
  session?: Session;
  background?: BrowserViewBackground;
  /** false = 后台仍保持渲染节奏（播放/下载页需要）；默认不设置，沿用 Electron 默认。 */
  backgroundThrottling?: boolean;
}

/**
 * 通用浏览器的 WebContentsView 创建入口：主窗口/随身窗口/侧栏/笔记内嵌网页共用同一套安全基线。
 * 所有宿主不要自行 new WebContentsView，避免安全开关与生命周期处理各写一套。
 */
export function createBrowserView(options: BrowserViewOptions = {}): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      session: options.session ?? electronSession.defaultSession,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      ...(options.backgroundThrottling === undefined
        ? {}
        : { backgroundThrottling: options.backgroundThrottling })
    }
  });
  if (options.background !== 'transparent') {
    const color =
      options.background === 'theme'
        ? nativeTheme.shouldUseDarkColors
          ? '#15181e'
          : '#f7f6f3'
        : '#ffffff';
    view.setBackgroundColor(color);
  }
  return view;
}

/** 把视图挂到宿主窗口并同步边界/可见性；窗口已关闭或视图已销毁时安全忽略。 */
export function attachBrowserView(
  host: BrowserWindow | null | undefined,
  view: WebContentsView,
  bounds?: Rectangle,
  visible?: boolean
): boolean {
  if (!host || host.isDestroyed() || view.webContents.isDestroyed()) return false;
  try {
    host.contentView.addChildView(view);
  } catch {
    return false;
  }
  if (bounds) setBrowserViewBounds(view, bounds);
  if (visible !== undefined) setBrowserViewVisible(view, visible);
  return true;
}

export function detachBrowserView(
  host: BrowserWindow | null | undefined,
  view: WebContentsView
): void {
  if (!host || host.isDestroyed()) return;
  try {
    host.contentView.removeChildView(view);
  } catch {
    // 窗口/视图已经销毁时忽略
  }
}

export function setBrowserViewBounds(view: WebContentsView, bounds: Rectangle): void {
  if (view.webContents.isDestroyed()) return;
  try {
    view.setBounds(bounds);
  } catch {
    // ignore
  }
}

export function setBrowserViewVisible(view: WebContentsView, visible: boolean): void {
  if (view.webContents.isDestroyed()) return;
  try {
    view.setVisible(visible);
  } catch {
    // ignore
  }
}

/** 关闭并释放 WebContents；宿主先 detach 再调用。 */
export function closeBrowserView(view: WebContentsView): void {
  try {
    if (!view.webContents.isDestroyed()) view.webContents.close();
  } catch {
    // ignore
  }
}
