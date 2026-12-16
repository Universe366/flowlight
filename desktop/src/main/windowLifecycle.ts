// 窗口生命周期里两块需要注入依赖的逻辑（便于测试，不直接依赖 electron 单例）：
// - 关闭窗口：最小化到托盘 / 退出 / 取消，以及「记住我的选择」；
// - 渲染进程首帧：恢复会话 + 按需加载开发探针。

import { closeAction, closeChoiceFromDialog, startupTarget, type StartupSettings } from './windowPolicy';
import { restoreSession, type RestoreManager, type SavedSession } from './sessionRestore';

export interface CloseState {
  isQuitting: boolean;
  choicePending: boolean;
}

export interface CloseDialogOptions {
  type: 'question';
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  checkboxLabel: string;
  checkboxChecked: boolean;
  noLink: boolean;
}

export interface CloseChoice {
  choice: 'tray' | 'quit' | 'cancel';
  remember: boolean;
}

export interface CloseFlowDeps<S extends { general: { closeToTray?: boolean; closeRemembered?: boolean } }> {
  settings: S;
  /** 由渲染进程弹自定义确认框；返回 null 表示放弃（窗口保持打开）。 */
  askClose?: () => Promise<CloseChoice | null>;
  hideWindow: () => void;
  quit: () => void;
  showMessageBox: (
    options: CloseDialogOptions
  ) => Promise<{ response: number; checkboxChecked?: boolean }>;
  loadSettings: () => S;
  saveSettings: (settings: S) => void;
  setChoicePending: (pending: boolean) => void;
  setQuitting: (value: boolean) => void;
  windowTitle: string;
}

/**
 * 返回 'allowed'：不拦截，窗口照常关闭；
 * 返回 'hidden'：已记住“缩到托盘”，拦截关闭并隐藏窗口；
 * 返回 'asked'：已 preventDefault，异步弹窗决定最小化/退出；弹窗失败时状态复位。
 */
export function handleCloseRequest<S extends { general: { closeToTray?: boolean; closeRemembered?: boolean } }>(
  event: { preventDefault: () => void },
  state: CloseState,
  deps: CloseFlowDeps<S>
): 'allowed' | 'hidden' | 'asked' {
  const decision = closeAction({
    isQuitting: state.isQuitting,
    closeToTray: deps.settings.general.closeToTray,
    closeRemembered: deps.settings.general.closeRemembered,
    choicePending: state.choicePending
  });
  if (decision === 'allow') return 'allowed';
  if (decision === 'hide') {
    event.preventDefault();
    deps.hideWindow();
    return 'hidden';
  }
  if (decision === 'pending') {
    // 已经有一个关闭确认在等用户选择：拦下这次，避免重复弹窗/直接关窗。
    event.preventDefault();
    return 'asked';
  }

  event.preventDefault();
  deps.setChoicePending(true);

  const native = () =>
    deps
      .showMessageBox({
        type: 'question',
        title: deps.windowTitle,
        message: '要最小化到托盘，还是退出应用？',
        detail: '最小化后可以从托盘图标恢复；选择「记住」下次不再询问。',
        buttons: ['最小化到托盘', '退出应用', '取消'],
        defaultId: 0,
        cancelId: 2,
        checkboxLabel: '记住我的选择',
        checkboxChecked: false,
        noLink: true
      })
      .then<CloseChoice>((result) => ({
        choice: closeChoiceFromDialog(result),
        remember: result.checkboxChecked === true
      }));

  const applyChoice = (result: CloseChoice | null) => {
    deps.setChoicePending(false);
    if (!result || result.choice === 'cancel') return;
    if (result.remember) {
      const settings = deps.loadSettings();
      settings.general.closeToTray = result.choice === 'tray';
      settings.general.closeRemembered = true;
      deps.saveSettings(settings);
    }
    if (result.choice === 'tray') {
      deps.hideWindow();
    } else {
      deps.setQuitting(true);
      deps.quit();
    }
  };

  const pending = deps.askClose
    ? deps.askClose().then((result) => result ?? native())
    : native();
  void pending.then(applyChoice).catch(() => {
    deps.setChoicePending(false);
  });
  return 'asked';
}

export interface BootstrapDeps {
  loadSettings: () => StartupSettings | null | undefined;
  loadSession: () => SavedSession | null;
  manager: RestoreManager | null;
  startUrl: string;
  /** 冷启动时命令行带来的链接（默认浏览器被点开的情况） */
  launchUrl?: string;
  packaged: boolean;
  enableDevHooks: boolean;
  runDevHooks?: () => void | Promise<void>;
  log?: (...args: unknown[]) => void;
}

export interface BootstrapResult {
  restored: number;
  devHooks: boolean;
}

/** 页面首帧：恢复上次会话；开发探针只在未打包或显式开启时拉取。 */
export async function bootstrapRenderer(deps: BootstrapDeps): Promise<BootstrapResult> {
  const log = deps.log || ((...args: unknown[]) => console.log(...args));
  let restored = 0;

  if (deps.manager) {
    const startup = startupTarget(deps.loadSettings(), deps.startUrl);
    const saved = startup.restore ? deps.loadSession() : null;
    const result = await restoreSession({
      manager: deps.manager,
      saved,
      startUrl: startup.startUrl
    });
    restored = result.restored;
    if (!result.usedStartUrl) log('[session] restored', result.restored, 'tabs');

    if (deps.launchUrl) {
      try {
        await deps.manager.create(deps.launchUrl);
      } catch (error) {
        log('[launch] 打开启动链接失败', (error as Error).message);
      }
    }
  }

  const devHooks = !!deps.manager && !!deps.runDevHooks && (!deps.packaged || deps.enableDevHooks);
  if (devHooks) {
    try {
      await deps.runDevHooks?.();
    } catch (error) {
      log('[dev] hooks failed', (error as Error).message);
    }
  }
  return { restored, devHooks };
}
