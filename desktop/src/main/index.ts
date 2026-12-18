import { app, BrowserWindow, dialog, globalShortcut, screen, Tray, nativeTheme, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { TabManager } from './tabs';
import {
  companionToggleDock,
  getCompanionWindow,
  openCompanionWindow,
  showCompanionAgenda,
  companionDockSnapshot,
  companionDockTo,
  setCompanionOpenInMainHandler as setCompanionOpenInMain,
  setCompanionChatPrefill
} from './companion';
import { registerIpc } from './ipc';
import { setMainWindowMessenger, setMainWindowShower } from './mainWindowShow';
import { flushUsageStats, initUsageStats, recordUsage } from './usageStats';
import { hydrateMetrics } from './web';
import { applyAutoStart, logonTaskExists } from './autoStart';
import { applyProxy } from './proxy';
import { disposeMcpClients } from './mcp';
import { disposeMcpSubscriptions, restoreMcpSubscriptions } from './mcpSubscriptions';
import { disposeDictation, initDictation } from './dictation';
import { closeChatStore } from './chatStore';
import { setCloseDecisionHandler, setCloseShownHandler } from './ipc/settings';

import {
  closeLibrary,
  initLibrary,
  recordHistory,
} from './library';

import {
  loadSettings,
  migrateSettingsSecrets,
  saveSettings,
} from './settings';
import { installLogger } from './logger';
import { fatal, writeLog } from './log';
import { installPermissionGate } from './permissions';
import { installCsp } from './csp';
import { installTrackerBlocking } from './trackerBlock';
import { startBridge, stopBridge } from './bridge';
import { loadBrowserExtensions } from './extensions';
import { installPluginProtocol, installPluginScheme } from './plugins';
import { installMemoProtocol, installMemoScheme } from './memoAssets';
import { startAgent, stopAgent } from './agent';
import { checkForUpdates, disposeUpdater, initUpdater } from './updater';
import { applyDataDirOverride, maybeMigrateDataToInstallDir, scheduleOldDataCleanup } from './dataDir';
import { ensureStorageLayout } from './storageLocations';
import { migrateLegacyUserData } from './userDataMigration';
import { loadSession } from './session';
import { createSessionPersister, createTray as createTrayShell } from './shell';
import { APP_NAME } from '../shared/brand';
import { installDownloadHook } from './downloadsHook';
import { unregisterPetShortcuts } from './petShortcuts';
import { setPetSuppressed } from './petWindow';
import { startAgendaNotifier } from './agendaNotifier';
import { migratePetTodosToAgenda } from './agendaMigration';
import { disposeTransferHub, openTransferWindow } from './transferHub';
import { openToolboxWindow } from './toolboxWindow';
import {
  isReminderHelper,
  prepareQuitReminders,
  reminderHelperFile,
  runReminderHelper,
  stopQuitReminderHelper
} from './quitReminders';
import { foregroundFullscreen } from './ipc/petTools';
import {
  buildUserAgent,
  clampWindowToWorkArea,
  launchUrlFromArgv,
  resolveStartUrl,
  shortcutAction,
  windowFrameOptions
} from './windowPolicy';
import { bootstrapRenderer, handleCloseRequest } from './windowLifecycle';

// Windows 的遮挡检测会把 WebContentsView 误判为“被遮挡”，把页面节流到几秒一帧。
// 实测：开启时 PrePaint 可达 3365ms，关闭后 2ms。必须在 ready 之前设置。
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// 任务栏图标/分组依赖 AppUserModelId；必须在创建窗口前设置，不能等到窗口已显示。
if (process.platform === 'win32') app.setAppUserModelId('com.shizi.desktop');

// 自定义协议必须在 app ready 之前声明；插件 UI 通过 shizi-plugin:// 加载。
installPluginScheme();
installMemoScheme();

const UA = buildUserAgent(process.versions.chrome);
const START_URL = resolveStartUrl();
const reminderHelper = isReminderHelper();

// 自定义数据目录必须早于任何 userData 读写；环境变量仅用于开发期覆盖。
let migrationFallback: string | null = null;
if (!reminderHelper && !process.env.BSUB_USER_DATA) {
  const migration = migrateLegacyUserData();
  if (migration.result.status !== 'none') {
    console.log('[data] legacy migration', migration.result.status, migration.result.target || '');
  }
  if (migration.result.status === 'failed') {
    migrationFallback = migration.fallback || null;
    console.warn('[data] migration failed, fallback:', migration.result.error || 'unknown');
  }
}
const dataDirOverride = applyDataDirOverride();
if (!dataDirOverride && migrationFallback && !process.env.BSUB_USER_DATA) {
  try {
    app.setPath('userData', migrationFallback);
    console.warn('[data] using legacy userData:', migrationFallback);
  } catch {
    // ignore
  }
}
if (process.env.BSUB_USER_DATA) {
  try {
    fs.mkdirSync(process.env.BSUB_USER_DATA, { recursive: true });
    app.setPath('userData', process.env.BSUB_USER_DATA);
  } catch (error) {
    console.warn('[app] 无法设置 userData:', (error as Error).message);
  }
}
writeLog('startup.log', `boot packaged=${app.isPackaged} dataDir=${dataDirOverride || ''}`);

let mainWindow: BrowserWindow | null = null;
let tabManager: TabManager | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let closingChoicePending = false;
/** 主窗口是否已发起加载 / 页面是否就绪（随身模式下主窗口按需加载）。 */
let mainLoaded = false;
let mainReady = false;
/** 主窗口首次显示由 showWindow 触发，避免延迟加载时白屏。 */
let pendingShow = false;
let pendingMainTasks: Array<() => void> = [];

// 双开会共用 library.db 和桥端口，第二个实例启动时还会把第一个实例的
// running 任务标成「应用退出」——必须只允许一个实例。
const hasSingleInstanceLock = reminderHelper || app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // 登录时 Run 键和计划任务可能各拉起一次：第二个 --autostart 实例静默退出，
    // 不要把主窗口叫出来。
    if (argv.includes('--autostart')) return;
    const url = argv.find((arg) => /^https?:\/\//i.test(arg));
    if (url) {
      runWhenMainReady(() => {
        if (url && tabManager) void tabManager.create(url);
      });
    }
    showWindow();
  });
}

function resolveResource(name: string): string | null {
  const candidates = [
    path.join(process.resourcesPath, name),
    path.join(app.getAppPath(), 'resources', name)
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) return file;
    } catch {
      // 尝试下一个
    }
  }
  return null;
}

// 所有窗口统一使用流光图标，避免任务栏/窗口标题栏回退到 Electron 默认图标。
app.on('browser-window-created', (_event, win) => {
  const iconPath = resolveResource('icon.ico') || resolveResource('extension/icons/icon128.png') || resolveResource('tray.png');
  if (!iconPath) return;
  try {
    win.setIcon(iconPath);
  } catch {
    // 个别平台/无边框窗口不支持时忽略。
  }
});

function flushMainTasks(): void {
  const tasks = pendingMainTasks;
  pendingMainTasks = [];
  for (const task of tasks) {
    try {
      task();
    } catch (error) {
      console.warn('[main] pending task failed', (error as Error).message);
    }
  }
}

function runWhenMainReady(task: () => void): void {
  if (mainReady) task();
  else pendingMainTasks.push(task);
}

/** 主窗口按需显示：随身模式下第一次打开才加载渲染进程。 */
function showWindow(): void {
  if (!mainWindow) createWindow();
  if (!mainWindow) return;
  if (!mainLoaded) loadMainWindow();
  if (mainReady) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    return;
  }
  pendingShow = true;
}

setMainWindowShower((task) => {
  showWindow();
  if (task) runWhenMainReady(task);
});
setMainWindowMessenger((channel, payload) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
});

let mainServicesStarted = false;

/** 桥 / 更新 / Agent 都依赖主窗口：等主窗口第一次真正加载时再启动。 */
function startMainServices(): void {
  if (mainServicesStarted || !mainWindow || !tabManager) return;
  mainServicesStarted = true;
  void startBridge(mainWindow);
  initUpdater();
  void startAgent(mainWindow, tabManager);
}

/** 真正加载主窗口渲染进程；随身模式启动时不调用，省下主界面与标签页内存。 */
function loadMainWindow(): void {
  if (!mainWindow || mainLoaded) return;
  mainLoaded = true;
  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  const section = process.env.BSUB_START_SECTION;
  if (rendererUrl) {
    void mainWindow.loadURL(
      section ? `${rendererUrl}?section=${encodeURIComponent(section)}` : rendererUrl
    );
  } else {
    void mainWindow.loadFile(
      path.join(__dirname, '../renderer/index.html'),
      section ? { query: { section } } : undefined
    );
  }
  startMainServices();
}

const sessionPersister = createSessionPersister(() => tabManager);

function createTray(): void {
  if (tray) return;
  const sendTrayAction = (action: string) => {
    showWindow();
    runWhenMainReady(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tray:action', action);
      }
    });
  };
  tray = createTrayShell({
    iconPath: resolveResource('tray.png'),
    tooltip: `${APP_NAME} v${app.getVersion()}`,
    getVisible: () => Boolean(mainWindow?.isVisible()),
    onShow: () => showWindow(),
    onHide: () => mainWindow?.hide(),
    onCompanion: () => openCompanionWindow(),
    onAgenda: () => showCompanionAgenda(),
    onTransfer: () => openTransferWindow(),
    onToolbox: () => openToolboxWindow(),
    onStart: () => sendTrayAction('start'),
    onLibrary: () => sendTrayAction('library'),
    onSettings: () => sendTrayAction('settings'),
    onCheckUpdate: () => void checkForUpdates(true),
    onQuit: () => {
      isQuitting = true;
    }
  });
}

function createWindow(options: { deferLoad?: boolean } = {}): void {
  mainLoaded = false;
  mainReady = false;
  pendingShow = false;
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow = new BrowserWindow({
    ...windowFrameOptions({
      dark,
      preloadPath: path.join(__dirname, '../preload/index.js')
    }),
    title: APP_NAME
  });

  // 置顶状态在重启后保留；窗口重建（activate/二开）时也要恢复。
  mainWindow.setAlwaysOnTop(loadSettings().general.alwaysOnTop === true);

  // 窗口不允许停在屏幕外：Chromium 对超出桌面的部分不会呈现，再拖回来会露出白色窗口底色。
  // 只在拖动/缩放**结束**（以及从托盘显示）时钳回工作区一次。
  // 注意：不能在 'move'（拖动过程中）里 setBounds——那会和 Windows 原生移动循环互相拉扯，
  // 表现为窗口一贴到屏幕边缘就疯狂抖动；也不能在 resize 过程中改尺寸。
  const keepMainWindowOnScreen = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized() || mainWindow.isMinimized() || mainWindow.isFullScreen()) return;
    const bounds = mainWindow.getBounds();
    const next = clampWindowToWorkArea(bounds, screen.getDisplayMatching(bounds).workArea);
    if (
      next.x !== bounds.x ||
      next.y !== bounds.y ||
      next.width !== bounds.width ||
      next.height !== bounds.height
    ) {
      mainWindow.setBounds(next);
    }
  };
  mainWindow.on('moved', keepMainWindowOnScreen);
  mainWindow.on('resized', keepMainWindowOnScreen);
  mainWindow.on('show', keepMainWindowOnScreen);

  mainWindow.on('show', () => recordUsage('main.open'));
  mainWindow.once('ready-to-show', () => {
    // 延迟加载时不要自动弹出来：等第一次 showWindow / 展开主窗口。
    if (!options.deferLoad || pendingShow) {
      pendingShow = false;
      mainWindow?.show();
    }
  });

  // 内存优化：主窗口隐藏到托盘/后台 20 秒后释放后台网页渲染进程；重新显示时按需唤醒当前标签。
  let hiddenReclaimTimer: ReturnType<typeof setTimeout> | null = null;
  mainWindow.on('hide', () => {
    if (hiddenReclaimTimer) clearTimeout(hiddenReclaimTimer);
    hiddenReclaimTimer = setTimeout(() => {
      hiddenReclaimTimer = null;
      if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isVisible()) return;
      try {
        tabManager?.suspendHiddenTabs();
      } catch (error) {
        console.warn('[memory] 隐藏窗口回收失败', (error as Error).message);
      }
    }, 20_000);
    hiddenReclaimTimer.unref?.();
  });
  mainWindow.on('show', () => {
    if (hiddenReclaimTimer) {
      clearTimeout(hiddenReclaimTimer);
      hiddenReclaimTimer = null;
    }
    tabManager?.wakeActiveTab();
  });

  if (mainWindow) {
    try {
      const okC = globalShortcut.register('Control+Alt+C', () => {
        if (!getCompanionWindow()) {
          openCompanionWindow();
          return;
        }
        const dockState = companionDockSnapshot();
        if (dockState.docked) {
          companionToggleDock();
          return;
        }
        const comp = getCompanionWindow();
        if (comp?.isVisible() && comp.isFocused()) {
          companionDockTo();
          return;
        }
        openCompanionWindow();
      });
      if (!okC) {
        writeLog('startup.log', `[hotkeys] register failed C=${okC}`);
      }
    } catch (error) {
      writeLog('startup.log', `[hotkeys] error ${(error as Error).message}`);
    }
  }
  mainWindow.on('maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', true);
    }
  });
  mainWindow.on('unmaximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized', false);
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    const action = shortcutAction(input);
    if (!action) return;
    if (action === 'exit-fullscreen') {
      if (!mainWindow?.isFullScreen()) return;
      event.preventDefault();
      void tabManager
        ?.activeWebContents()
        ?.executeJavaScript(
          'document.fullscreenElement ? document.exitFullscreen().catch(() => null) : null'
        )
        .catch(() => undefined);
      mainWindow.setFullScreen(false);
      return;
    }
    event.preventDefault();
    if (action === 'zoom-in') tabManager?.zoomIn();
    else if (action === 'zoom-out') tabManager?.zoomOut();
    else if (action === 'zoom-reset') tabManager?.zoomReset();
    else if (action === 'toggle-fullscreen') mainWindow?.setFullScreen(!mainWindow.isFullScreen());
    else if (action === 'quit') app.quit();
  });

  nativeTheme.on('updated', () => tabManager?.setWebDarkMode());
  tabManager = new TabManager(
    mainWindow,
    (tabs) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tabs:changed', tabs);
        mainWindow.webContents.send('tabs:groups', tabManager?.groupsList() ?? []);
      }
      sessionPersister.schedule();
    },
    (result) => {
      if (!app.isPackaged) {
        console.log(
          '[find]',
          result.tabId.slice(0, 8),
          `${result.activeMatchOrdinal}/${result.matches}`,
          `final=${result.finalUpdate}`
        );
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('find:result', result);
      }
    },
    (visit) => {
      try {
        recordHistory(visit);
      } catch (error) {
        console.warn('[history] 记录失败:', (error as Error).message);
      }
    }
  );
  void hydrateMetrics();
  registerIpc(mainWindow, tabManager);
  initDictation(mainWindow, loadSettings());
  tabManager.setSuspendMinutes(loadSettings().general.suspendMinutes);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void tabManager?.create(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.once('did-finish-load', () => {
    console.log('[m0] userData', app.getPath('userData'));
    console.log('[m0] start', START_URL);
    void bootstrapRenderer({
      loadSettings: () => loadSettings(),
      loadSession,
      manager: tabManager,
      startUrl: START_URL,
      // 被设为默认浏览器后，系统启动本程序时会带上要打开的链接。
      launchUrl: launchUrlFromArgv(process.argv),
      packaged: app.isPackaged,
      enableDevHooks: process.env.BSUB_ENABLE_DEV_HOOKS === '1',
      // 开发探针不进生产包：按需动态加载。
      runDevHooks: async () => {
        if (!mainWindow || !tabManager) return;
        const { runDevHooks } = await import('./devHooks');
        runDevHooks(mainWindow, tabManager);
      }
    })
      .catch((error: Error) => {
        console.warn('[bootstrap] 失败', error?.message || error);
      })
      .finally(() => {
        mainReady = true;
        flushMainTasks();
      });
  });

  mainWindow.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) console.warn('[renderer]', message);
  });
  if (!app.isPackaged) {
    mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
      console.log('[renderer]', `[${level}]`, message, `${sourceId}:${line}`);
    });
    mainWindow.webContents.on('render-process-gone', (_event, details) => {
      console.warn('[renderer] gone', details);
    });
    setTimeout(async () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        const diag = await mainWindow.webContents.executeJavaScript(
          `({ api: typeof window.bsub, rootChildren: document.querySelector('#root') ? document.querySelector('#root').children.length : -1, text: (document.body.innerText || '').slice(0, 300) })`
        );
        console.log('[diag]', JSON.stringify(diag));
      } catch (error) {
        console.warn('[diag] failed', (error as Error).message);
      }
    }, 7000);
  }

  if (!options.deferLoad) loadMainWindow();

  const askCloseFromRenderer = (): Promise<
    { choice: 'tray' | 'quit' | 'cancel'; remember: boolean } | null
  > => {
    const target = mainWindow;
    if (!target || target.isDestroyed() || target.webContents.isDestroyed()) {
      return Promise.resolve(null);
    }
    // 原生网页视图永远盖在 renderer 上面，关闭框必须先把页面藏起来。
    // 不能只等渲染层自己隐藏（它可能正忙、事件晚到），否则弹窗被网页盖住，
    // 用户只看到背景变模糊、以为程序卡死。
    tabManager?.setViewHidden('close', true);
    return new Promise((resolve) => {
      let settled = false;
      let timer: NodeJS.Timeout | null = null;
      const finish = (
        value: { choice: 'tray' | 'quit' | 'cancel'; remember: boolean } | null
      ) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        setCloseDecisionHandler(null);
        setCloseShownHandler(null);
        tabManager?.setViewHidden('close', false);
        if (!value) {
          // 自定义关闭框超时/被打断：通知渲染层收起模糊遮罩，再走原生兜底。
          try {
            if (!target.webContents.isDestroyed()) target.webContents.send('app:close-cancel');
          } catch {
            // ignore
          }
        }
        resolve(value);
      };
      // 只等「关闭框画出来」这一小段；画出来之后交给用户慢慢决定，
      // 不再用固定超时把正在看的弹窗换成系统对话框。
      timer = setTimeout(() => finish(null), 8000);
      setCloseShownHandler(() => {
        if (settled) return;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      });
      setCloseDecisionHandler((payload) => {
        const choice = payload?.choice;
        if (choice !== 'tray' && choice !== 'quit' && choice !== 'cancel') return;
        finish({ choice, remember: payload?.remember === true });
      });
      try {
        target.webContents.send('app:close-request');
      } catch {
        finish(null);
      }
    });
  };

  mainWindow.on('leave-full-screen', () => {
    // 全屏退出时窗口尺寸变化比 renderer 的布局上报慢；补一次强制重绘，
    // 避免网页区域停在白底。
    setTimeout(() => tabManager?.refreshActiveView(), 180).unref?.();
  });

  mainWindow.on('close', (event) => {
    handleCloseRequest(
      event,
      { isQuitting, choicePending: closingChoicePending },
      {
        settings: loadSettings(),
        windowTitle: APP_NAME,
        hideWindow: () => mainWindow?.hide(),
        quit: () => app.quit(),
        askClose: askCloseFromRenderer,
        showMessageBox: (options) => dialog.showMessageBox(mainWindow as BrowserWindow, options),
        loadSettings: () => loadSettings(),
        saveSettings: (settings) => saveSettings(settings),
        setChoicePending: (pending) => {
          closingChoicePending = pending;
        },
        setQuitting: (value) => {
          isQuitting = value;
        }
      }
    );
  });

  mainWindow.on('closed', () => {
    tabManager?.dispose();
    tabManager = null;
    mainWindow = null;
    mainLoaded = false;
    mainReady = false;
    mainServicesStarted = false;
    pendingMainTasks = [];
  });
}

app
  .whenReady()
  .then(async () => {
    if (!hasSingleInstanceLock) return;
    if (!reminderHelper) {
      // 老用户数据默认从 AppData 迁到 <安装目录>\data；用户确认后复制、清理并重启。
      if (await maybeMigrateDataToInstallDir()) return;
    }
    if (reminderHelper) {
      const file = reminderHelperFile();
      if (file) void runReminderHelper(file).catch((error) => console.warn('[quit-reminder]', error));
      else app.quit();
      return;
    }
    stopQuitReminderHelper();
    ensureStorageLayout();
    installLogger();
    writeLog('startup.log', 'ready');
    migrateSettingsSecrets();
    nativeTheme.themeSource = loadSettings().general.theme;
    initUsageStats({
      startSurface: loadSettings().general.startSurface === 'companion' ? 'companion' : 'main'
    });
    restoreMcpSubscriptions(loadSettings().mcp.servers);
    const autoStartWanted = loadSettings().general.autoStart === true;
    const autoStartApplied = applyAutoStart(autoStartWanted);
    // 记录本次启动是否带 --autostart、启动项是否写入成功，便于排查“开机没起来”。
    writeLog(
      'startup.log',
      `autostart wanted=${autoStartWanted} applied=${autoStartApplied} flag=${process.argv.includes('--autostart')} task=${logonTaskExists()}`
    );
    void applyProxy(loadSettings());
    let externalFullscreen = false;
    let lastExternalCheck = 0;
    let checkingFullscreen = false;
    const fullscreenTimer = setInterval(() => {
      if (checkingFullscreen) return;
      const settings = loadSettings();
      if (settings.general.petEnabled !== true || settings.general.petHideFullscreen === false) {
        setPetSuppressed(false);
        return;
      }
      checkingFullscreen = true;
      void (async () => {
        let inApp = false;
        const wc = tabManager?.activeWebContents();
        if (wc && !wc.isDestroyed()) {
          try {
            inApp = (await wc.executeJavaScript('Boolean(document.fullscreenElement)')) === true;
          } catch {
            inApp = false;
          }
        }
        if (Date.now() - lastExternalCheck > 4000) {
          lastExternalCheck = Date.now();
          try {
            const foreground = await foregroundFullscreen();
            externalFullscreen =
              foreground.fullscreen && !/electron|流光|拾字|shizi/i.test(foreground.process);
          } catch {
            externalFullscreen = false;
          }
        }
        setPetSuppressed(inApp || externalFullscreen);
      })().finally(() => {
        checkingFullscreen = false;
      });
    }, 1500);
    fullscreenTimer.unref?.();
    if (process.platform === 'win32') app.setAppUserModelId('com.shizi.desktop');
    session.defaultSession.setUserAgent(UA);
    installTrackerBlocking(loadSettings().general.blockTrackers);
    installDownloadHook(() => mainWindow);
    initLibrary();
    writeLog('startup.log', 'library ready');
    migratePetTodosToAgenda();
    startAgendaNotifier();
    // 扩展加载失败只影响它自己：这里必须吞掉异常，不能挡住窗口创建。
    void loadBrowserExtensions().catch((error: Error) => {
      console.warn('[extensions] 初始化失败', error?.message || error);
    });
    scheduleOldDataCleanup();
    // 先装权限闸门和 CSP，再创建窗口：CSP 监听必须在 renderer 发起请求前注册。
    installPermissionGate(() =>
      mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.id : null
    );
    installCsp(() => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.id : null));
    installPluginProtocol();
    installMemoProtocol();
    // 随身模式：启动只开随身窗口，主窗口延迟到第一次真正需要时再加载。
    const companionFirst = loadSettings().general.startSurface === 'companion';
  setCompanionChatPrefill((text) => {
    openCompanionWindow();
    const win = getCompanionWindow();
    if (!win) return;
    const send = () => win.webContents.send('companion:chat-prefill', text);
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
    else send();
  });
  setCompanionOpenInMain((url) => {
    showWindow();
    runWhenMainReady(() => {
      if (tabManager) void tabManager.create(url);
    });
  });
    createWindow({ deferLoad: companionFirst });
    writeLog('startup.log', `window created companionFirst=${companionFirst}`);
    createTray();
    // 桥 / 更新 / Agent 不依赖主界面是否已渲染，先启动；渲染进程仍按需加载。
    startMainServices();
    if (companionFirst) openCompanionWindow();

    app.on('activate', () => {
      showWindow();
    });
  })
  .catch((error) => {
    fatal('whenReady', error);
  });

app.on('before-quit', () => {
  if (reminderHelper) return;
  try {
    globalShortcut.unregister('Control+Alt+C');
  } catch {
    // ignore
  }
  writeLog('startup.log', 'before-quit');
  isQuitting = true;
  // 退出时视频还在播的话，恢复会话会“接着响”；先暂停所有标签的媒体。
  tabManager?.pauseAllMedia();
  sessionPersister.persist();
  flushUsageStats();
  unregisterPetShortcuts();
  disposeUpdater();
  stopBridge();
  stopAgent();
  disposeTransferHub();
  disposeMcpClients();
  disposeMcpSubscriptions();
  disposeDictation();
  closeChatStore();
  try {
    prepareQuitReminders();
  } catch (error) {
    writeLog('startup.log', `quit reminders failed: ${(error as Error).message}`);
  }
  closeLibrary();
});

app.on('window-all-closed', () => {
  writeLog('startup.log', 'window-all-closed');
  if (process.platform !== 'darwin') app.quit();
});

app.on('render-process-gone', (_event, webContents, details) => {
  writeLog('fatal.log', `render-process-gone ${webContents.getURL()} ${JSON.stringify(details)}`);
});

app.on('child-process-gone', (_event, details) => {
  writeLog('fatal.log', `child-process-gone ${JSON.stringify(details)}`);
});
