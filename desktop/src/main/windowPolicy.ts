// 启动与窗口策略：从 index.ts 抽出的纯函数，便于在 Node 里回归测试。
//
// 这里只放「决定做什么」，不碰 BrowserWindow / Tray / dialog。
// 顺序与 index.ts 原有实现严格一致；改行为请先改这里的测试。

export interface KeyInputLike {
  type?: string;
  key: string;
  control?: boolean;
  shift?: boolean;
}

export type ShortcutAction =
  | 'exit-fullscreen'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'toggle-fullscreen'
  | 'quit';

/**
 * 按键 → 动作。返回 null 表示不拦截（交给页面/Chromium）。
 * Escape 只在全屏时生效，由调用方判断 isFullScreen()。
 */
export function shortcutAction(input: KeyInputLike): ShortcutAction | null {
  if (input.type !== 'keyDown') return null;
  const key = input.key;
  if (key === 'Escape' || key === 'Esc') return 'exit-fullscreen';
  if (input.control && (key === '=' || key === '+')) return 'zoom-in';
  if (input.control && (key === '-' || key === '_')) return 'zoom-out';
  if (input.control && key === '0') return 'zoom-reset';
  if (key === 'F11') return 'toggle-fullscreen';
  if (input.control && input.shift && key.toLowerCase() === 'q') return 'quit';
  return null;
}

export interface WindowFrame {
  width: number;
  height: number;
  minWidth: number;
  minHeight: number;
  show: boolean;
  backgroundColor: string;
  autoHideMenuBar: boolean;
  /** Windows：隐藏原生标题栏，由应用自绘标题栏与窗控按钮。 */
  titleBarStyle?: 'hidden';
  webPreferences: {
    preload: string;
    contextIsolation: boolean;
    sandbox: boolean;
    nodeIntegration: boolean;
  };
}

/**
 * Windows 半屏吸附的最小宽度：1920 屏半屏 960、1366 屏半屏 683、1280 屏半屏 640。
 * 之前 1024 会让 1920 屏的左右分屏被卡住，右侧程序无法完整显示。
 */
export const MIN_WINDOW_WIDTH = 640;
/** 1080 屏上下半屏约 540，留出足够正文空间。 */
export const MIN_WINDOW_HEIGHT = 480;

/** 主窗口的尺寸/安全设置；深色主题只影响首帧底色。 */
export function windowFrameOptions(input: { dark: boolean; preloadPath: string }): WindowFrame {
  return {
    width: 1440,
    height: 920,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    show: false,
    backgroundColor: input.dark ? '#141416' : '#f6f6f3',
    autoHideMenuBar: true,
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden' as const } : {}),
    webPreferences: {
      preload: input.preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  };
}

/** Edge 风格的 UA；Chrome 版本取自 process.versions.chrome。 */
export function buildUserAgent(chromeVersion: string): string {
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36 Edg/${chromeVersion}`;
}

export function resolveStartUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.BSUB_START_URL || 'https://www.bilibili.com/';
}

/**
 * 冷启动时从命令行取要打开的链接：设为默认浏览器后，系统会用
 * `"流光.exe" "https://…"` 启动；只认 http(s)，忽略入口脚本与开关。
 */
export function launchUrlFromArgv(argv: readonly string[]): string {
  for (const arg of argv) {
    if (/^https?:\/\//i.test(arg)) return arg;
  }
  return '';
}

export interface StartupSettings {
  general?: {
    startupMode?: 'start' | 'restore' | 'url';
    startupUrl?: string;
    restoreSession?: boolean;
  };
}

/**
 * 启动行为 → 是否恢复会话 + 起始页地址。
 * - restore：恢复上次会话（旧默认），失败退回起始页；
 * - start：直接起始页；
 * - url：直接打开指定网页（非法地址按起始页处理）。
 */
export function startupTarget(
  settings: StartupSettings | null | undefined,
  defaultStartUrl: string
): { restore: boolean; startUrl: string } {
  const general = settings?.general;
  const mode = general?.startupMode;
  const customUrl = String(general?.startupUrl || '').trim();
  if (mode === 'url' && /^https?:\/\//i.test(customUrl)) {
    return { restore: false, startUrl: customUrl };
  }
  if (mode === 'start') return { restore: false, startUrl: defaultStartUrl };
  // 兼容只有 restoreSession 的老配置。
  if (mode === undefined && general?.restoreSession === false) {
    return { restore: false, startUrl: defaultStartUrl };
  }
  return { restore: true, startUrl: defaultStartUrl };
}

/** 「恢复上次会话」开关；只有显式 false 才关闭。 */
export function shouldRestoreSession(
  settings: { general?: { restoreSession?: boolean } } | null | undefined
): boolean {
  return settings?.general?.restoreSession !== false;
}

export type CloseAction = 'allow' | 'hide' | 'ask' | 'pending';

/**
 * 关闭窗口时：'ask' 表示要 preventDefault 并弹「最小化/退出」对话框，
 * 'allow' 表示直接放行（退出中、设置里关掉了关闭到托盘、或对话框已在等待）。
 */
export function closeAction(input: {
  isQuitting: boolean;
  closeToTray?: boolean;
  closeRemembered?: boolean;
  choicePending: boolean;
}): CloseAction {
  if (input.isQuitting) return 'allow';
  if (input.choicePending) return 'pending';
  if (input.closeRemembered === true) return input.closeToTray === false ? 'allow' : 'hide';
  if (input.closeToTray === false) return 'allow';
  return 'ask';
}

export type CloseChoice = 'tray' | 'quit' | 'cancel';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 把主窗口矩形钳制到显示器工作区内。
 *
 * Windows 上 Chromium 的 GPU 呈现（ANGLE 的 blt swapchain）只会把帧送进
 * 桌面边界内的重定向表面：窗口停在屏幕外的那部分内容不会进 DWM，再往上
 * 拖进屏幕时就会显示成窗口底色（浅色主题下是白的一块，而且越拖越大）。
 * 所以窗口移动/缩放结束后必须回到工作区内——不允许停在屏幕外。
 */
export function clampWindowToWorkArea(bounds: WindowBounds, workArea: WindowBounds): WindowBounds {
  const width = Math.min(bounds.width, workArea.width);
  const height = Math.min(bounds.height, workArea.height);
  const maxX = workArea.x + workArea.width - width;
  const maxY = workArea.y + workArea.height - height;
  return {
    x: Math.min(Math.max(bounds.x, workArea.x), maxX),
    y: Math.min(Math.max(bounds.y, workArea.y), maxY),
    width,
    height
  };
}

/** 对话框按钮：0=最小化到托盘，1=退出，2/其他=取消。 */
export function closeChoiceFromDialog(result: { response: number }): CloseChoice {
  if (result.response === 0) return 'tray';
  if (result.response === 1) return 'quit';
  return 'cancel';
}
