import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ClipboardItem, clipboard, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { applyAutoStart } from '../autoStart';
import { applyProxy } from '../proxy';
import { applyDictation } from '../dictation';
import { resetMcpSession } from '../mcp';
import {
  getDefaultBrowserStatus,
  openDefaultAppsSettings,
  registerBrowser,
  setDefaultBrowser
} from '../defaultBrowser';

type CloseDecisionPayload = { choice?: string; remember?: boolean };
let closeDecisionHandler: ((payload: CloseDecisionPayload) => void) | null = null;
let closeShownHandler: (() => void) | null = null;

export function setCloseDecisionHandler(
  handler: ((payload: CloseDecisionPayload) => void) | null
): void {
  closeDecisionHandler = handler;
}

/** 渲染层关闭框真正显示出来时的回调：用来取消「弹窗没出来」的兜底计时。 */
export function setCloseShownHandler(handler: (() => void) | null): void {
  closeShownHandler = handler;
}
import type {
  AiPlatform,
  AsrPlatform,
  AppSettings,
  BridgeStatus,
  DefaultBrowserStatus,
  Result,
  SearchPlatform,
  UpdateStatus
} from '../../shared/types';
import {
  loadSettings,
  saveSettings,
  setSidebarLayout,
  setSidebarWidth,
  setTabsLayout,
  settingsForExport,
  settingsSnapshot
} from '../settings';
import { companionUndock } from '../companion';
import { recordUsage, usageStatsSnapshot } from '../usageStats';
import { openSettingsWindow } from '../settingsWindow';
import { setTrackerBlockingEnabled } from '../trackerBlock';
import { bridgeStatus, restartBridge } from '../bridge';
import {
  checkForUpdates,
  downloadUpdate,
  installUpdate,
  skipUpdate,
  updateStatus
} from '../updater';
import { clearSitePermissions, permissionSummary, revokeSitePermission } from '../permissions';
import { exportDiagnostics } from '../diagnostics';
import { backupData, restoreData } from '../backup';
import { changeDataDir } from '../dataDir';
import { installBrowserExtension } from '../extension-install';
import { probePlatformModels, testPlatformConnection } from '../platform';

import { listLibrary } from '../library';
import { fetchWebPage } from '../web/fetch';
import { clearPlanCache } from '../web/service';
import { clearSearchCache } from '../search';
import { dialogParent, failure, type IpcContext } from './shared';
import { showMainWindow } from '../mainWindowShow';
import {
  applyPetSettings,
  beginPetDrag,
  dropPet,
  endPetDrag,
  movePet,
  petBodyRect,
  petBlur,
  petFlipped,
  petPosition,
  resetPetPosition,
  resizeBubble,
  setPetAlwaysOnTop,
  setPetLayout
} from '../petWindow';
import type { PetLayoutMode } from '../petGeometry';
import { petShortcutStatus, petShortcutsStatus } from '../petShortcuts';

/** 设置 / 更新 / 桥 / 权限 / 数据目录 / 诊断 相关 IPC。 */
export function registerSettingsIpc(ctx: IpcContext): void {
  ipcMain.on('app:close-decision', (_event, payload: CloseDecisionPayload) => {
    closeDecisionHandler?.(payload);
  });
  ipcMain.on('app:close-shown', () => {
    closeShownHandler?.();
  });

  ipcMain.handle('pet:get-position', () => petPosition());
  ipcMain.handle('pet:reset-position', () => resetPetPosition());
  ipcMain.handle('pet:move', (_event, x: number, y: number) => {
    movePet(Number(x), Number(y));
  });
  ipcMain.handle('pet:drop', (_event, x: number, y: number) => dropPet(Number(x), Number(y)));
  ipcMain.handle('pet:set-layout', (_event, mode: PetLayoutMode) => {
    setPetLayout(mode);
  });
  ipcMain.handle('pet:set-always-on-top', (_event, enabled: boolean) =>
    setPetAlwaysOnTop(enabled === true)
  );
  ipcMain.handle('app:focus-main', () => {
    showMainWindow();
  });
  ipcMain.handle('pet:blur', () => petBlur());
  ipcMain.handle('pet:begin-drag', () => {
    beginPetDrag();
  });
  ipcMain.handle('pet:end-drag', () => endPetDrag());
  ipcMain.handle('pet:body-rect', () => petBodyRect());
  ipcMain.handle('pet:flipped', () => petFlipped());
  ipcMain.handle(
    'pet:resize-bubble',
    (_event, payload: { width?: number; height?: number; persist?: boolean }) =>
      resizeBubble(Number(payload?.width), Number(payload?.height), payload?.persist === true)
  );
  ipcMain.handle('pet:set-enabled', (_event, enabled: boolean) => {
    const next = enabled === true;
    // 从桌宠里点「隐藏」也要落设置，否则重启又冒出来。
    const settings = loadSettings();
    if (settings.general.petEnabled !== next) {
      settings.general.petEnabled = next;
      saveSettings(settings);
      ctx.send('settings:changed', settingsSnapshot());
    }
    // 截图/取词流程仍需要一个承载窗口；桌宠不再随启动或快捷键出现。
  });
  ipcMain.handle('pet:shortcut-status', () => petShortcutStatus());
  ipcMain.handle('pet:shortcuts-status', () => petShortcutsStatus());
  ipcMain.handle('app:close-window', () => {
    setTimeout(() => {
      if (!ctx.win.isDestroyed()) ctx.win.close();
    }, 0);
  });

  ipcMain.handle('app:open-settings', () => {
    openSettingsWindow();
  });

  ipcMain.handle(
    'ai:set-default-model',
    async (
      _event,
      payload: { platformId?: string; model?: string }
    ): Promise<Result<{ platformId: string; model: string }>> => {
      try {
        const next = loadSettings();
        const platform = next.ai.platforms.find(
          (item) => item.id === String(payload?.platformId || '') && item.enabled !== false
        );
        if (!platform) return { ok: false, error: '服务商不存在或已停用' };
        const model = String(payload?.model || '').trim() || platform.model;
        if (!model) return { ok: false, error: '请选择一个模型' };
        next.ai.defaultModel = { platformId: platform.id, model };
        next.ai.activeId = platform.id;
        platform.model = model;
        saveSettings(next);
        return { ok: true, data: { platformId: platform.id, model } };
      } catch (error) {
        return failure<{ platformId: string; model: string }>(error);
      }
    }
  );

  ipcMain.handle('search:clear-cache', (): Result<boolean> => {
    clearSearchCache();
    clearPlanCache();
    return { ok: true, data: true };
  });

  ipcMain.handle(
    'search:test-fetch',
    async (
      _event,
      payload: { url?: string; platform?: SearchPlatform }
    ): Promise<Result<{ url: string; title: string; chars: number; preview: string }>> => {
      try {
        const url = String(payload?.url || '').trim();
        if (!/^https?:\/\//i.test(url)) return { ok: false, error: '请填写 http/https 链接' };
        const page = await fetchWebPage(url, 1200, undefined, payload?.platform);
        return {
          ok: true,
          data: {
            url: page.url,
            title: page.title,
            chars: page.text.length,
            preview: page.text.slice(0, 160)
          }
        };
      } catch (error) {
        return failure<{ url: string; title: string; chars: number; preview: string }>(error);
      }
    }
  );

  ipcMain.handle('download:pick-dir', async (event): Promise<Result<string | null>> => {
    try {
      const result = await dialog.showOpenDialog(dialogParent(ctx, event), {
        title: '选择下载保存目录',
        properties: ['openDirectory', 'createDirectory']
      });
      return { ok: true, data: result.canceled ? null : result.filePaths[0] || null };
    } catch (error) {
      return failure<string | null>(error);
    }
  });

  ipcMain.handle(
    'dialog:pick-file',
    async (
      event,
      options?: {
        title?: string;
        filters?: Array<{ name: string; extensions: string[] }>;
      }
    ): Promise<Result<string | null>> => {
      try {
        const result = await dialog.showOpenDialog(dialogParent(ctx, event), {
          title: options?.title || '选择文件',
          properties: ['openFile'],
          filters: options?.filters?.length ? options.filters : undefined
        });
        return { ok: true, data: result.canceled ? null : result.filePaths[0] || null };
      } catch (error) {
        return failure<string | null>(error);
      }
    }
  );


  ipcMain.handle('settings:get', (): Result<ReturnType<typeof settingsSnapshot>> => {
    try {
      return { ok: true, data: settingsSnapshot() };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'ui:popup-menu',
    async (event, items: Array<{ id?: string; label?: string; type?: 'separator'; enabled?: boolean }>) =>
      new Promise<string | null>((resolve) => {
        const template = (Array.isArray(items) ? items : []).map((item) =>
          item.type === 'separator'
            ? ({ type: 'separator' } as const)
            : {
                label: String(item.label || ''),
                enabled: item.enabled !== false,
                click: () => resolve(item.id || null)
              }
        );
        const menu = Menu.buildFromTemplate(template);
        const win = BrowserWindow.fromWebContents(event.sender) || ctx.win;
        menu.popup({ window: win, callback: () => resolve(null) });
      })
  );

  ipcMain.handle(
    'settings:set',
    async (_event, next: AppSettings): Promise<Result<ReturnType<typeof settingsSnapshot>>> => {
      try {
        const before = loadSettings();
        // 扩展列表与市场地址由各自管理页即时写入，设置页的草稿可能是旧的：以磁盘为准。
        const saved = saveSettings({
          ...next,
          general: { ...next.general, alwaysOnTop: before.general.alwaysOnTop },
          extensions: before.extensions,
          plugins: before.plugins
        });
        // 开机启动项是独立于界面的系统副作用：落盘后立刻写，别让后面的标签/桥接刷新
        // 之类的异常把它跳过（否则设置里显示“已开启”，系统里却没写入）。
        applyAutoStart(saved.general.autoStart === true);
        // MCP 配置变了（删除/改地址/改命令）就断开旧会话，避免继续用旧连接。
        for (const old of before.mcp.servers) {
          const current = saved.mcp.servers.find((item) => item.id === old.id);
          const changed =
            !current ||
            current.url !== old.url ||
            current.command !== old.command ||
            (current.args || []).join('\u0000') !== (old.args || []).join('\u0000') ||
            current.transport !== old.transport;
          if (changed) resetMcpSession(old);
        }
        setTrackerBlockingEnabled(saved.general.blockTrackers);
        nativeTheme.themeSource = saved.general.theme;
        ctx.tabs.setWebDarkMode();
        ctx.sidebarWeb?.setWebDarkMode();
        ctx.tabs.setSuspendMinutes(saved.general.suspendMinutes);
        ctx.tabs.refreshMediaState();
        ctx.tabs.refreshShortcuts();
        await applyProxy(saved);
        applyDictation(saved);
        applyPetSettings();
        await restartBridge(ctx.win);
        if (saved.general.companionEdgeDock === false) companionUndock();
        if (
          before.general.startSurface !== saved.general.startSurface ||
          before.general.companionEdgeDock !== saved.general.companionEdgeDock
        ) {
          recordUsage('profile.change');
        }
        const snapshot = settingsSnapshot();
        ctx.send('settings:changed', snapshot);
        return { ok: true, data: snapshot };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'settings:wizard',
    async (_event, done: boolean): Promise<Result<ReturnType<typeof settingsSnapshot>>> => {
      try {
        const settings = loadSettings();
        settings.general.wizardDone = done === true;
        saveSettings(settings);
        const snapshot = settingsSnapshot();
        ctx.send('settings:changed', snapshot);
        // “重新显示引导”在独立设置窗口里点：引导在主窗口里，记得把主窗口叫出来。
        if (done !== true) showMainWindow();
        return { ok: true, data: snapshot };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'settings:export',
    async (event): Promise<Result<{ canceled: boolean; path?: string }>> => {
      try {
        const result = await dialog.showSaveDialog(dialogParent(ctx, event), {
          title: '导出设置',
          defaultPath: path.join(app.getPath('documents'), 'bsub-settings.json'),
          filters: [{ name: 'JSON', extensions: ['json'] }]
        });
        if (result.canceled || !result.filePath) return { ok: true, data: { canceled: true } };
        // 导出的设置不含 API Key / 桥 Token；重新导入时保留本机原值。
        fs.writeFileSync(result.filePath, JSON.stringify(settingsForExport(), null, 2), 'utf8');
        return { ok: true, data: { canceled: false, path: result.filePath } };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'settings:import',
    async (event): Promise<
      Result<{ canceled: boolean; snapshot?: ReturnType<typeof settingsSnapshot> }>
    > => {
      try {
        const result = await dialog.showOpenDialog(dialogParent(ctx, event), {
          title: '导入设置',
          properties: ['openFile'],
          filters: [{ name: 'JSON', extensions: ['json'] }]
        });
        const file = result.filePaths[0];
        if (result.canceled || !file) return { ok: true, data: { canceled: true } };
        const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as AppSettings;
        const saved = saveSettings(raw);
        setTrackerBlockingEnabled(saved.general.blockTrackers);
        nativeTheme.themeSource = saved.general.theme;
        ctx.tabs.setWebDarkMode();
        ctx.sidebarWeb?.setWebDarkMode();
        ctx.tabs.setSuspendMinutes(saved.general.suspendMinutes);
        ctx.tabs.refreshShortcuts();
        await restartBridge(ctx.win);
        return { ok: true, data: { canceled: false, snapshot: settingsSnapshot() } };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('bridge:status', (): Result<BridgeStatus> => {
    try {
      return { ok: true, data: bridgeStatus() };
    } catch (error) {
      return failure<BridgeStatus>(error);
    }
  });

  ipcMain.handle(
    'bridge:install-extension',
    async (event): Promise<Result<{ path: string; browser: string; opened: boolean }>> => {
      try {
        return { ok: true, data: await installBrowserExtension(dialogParent(ctx, event)) };
      } catch (error) {
        return failure<{ path: string; browser: string; opened: boolean }>(error);
      }
    }
  );

  ipcMain.handle('system:open-external', async (_event, url: string) => {
    const value = String(url || '');
    if (!/^https?:\/\//i.test(value)) throw new Error('只允许打开 http/https 链接');
    await shell.openExternal(value);
  });

  ipcMain.handle('clipboard:write-image', async (_event, dataUrl: string) => {
    try {
      const base64 = String(dataUrl || '').split(',')[1] || '';
      if (!base64) return { ok: false, error: '图片为空' };
      const blob = new Blob([Buffer.from(base64, 'base64')], { type: 'image/png' });
      await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    }
  });
  ipcMain.handle('clipboard:write', (_event, text: string) => {
    clipboard.writeText(String(text ?? ''));
  });

  ipcMain.handle('update:status', (): Result<UpdateStatus> => {
    try {
      return { ok: true, data: updateStatus() };
    } catch (error) {
      return failure<UpdateStatus>(error);
    }
  });

  ipcMain.handle('update:check', async (): Promise<Result<UpdateStatus>> => {
    try {
      return { ok: true, data: await checkForUpdates(true) };
    } catch (error) {
      return failure<UpdateStatus>(error);
    }
  });

  ipcMain.handle('update:download', async (): Promise<Result<UpdateStatus>> => {
    try {
      return { ok: true, data: await downloadUpdate() };
    } catch (error) {
      return failure<UpdateStatus>(error);
    }
  });

  ipcMain.handle('update:skip', (_event, version: string) => {
    return { ok: true, data: skipUpdate(version) };
  });

  ipcMain.handle('update:open-releases', async () => {
    await shell.openExternal('https://github.com/Universe366/flowlight/releases/latest');
  });

  ipcMain.handle('update:install', () => {
    installUpdate();
  });

  ipcMain.handle(
    'platform:models',
    async (_event, payload: { kind: 'ai' | 'asr'; platform: AiPlatform | AsrPlatform }) => {
      try {
        return { ok: true, data: await probePlatformModels(payload.kind, payload.platform) };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'platform:test',
    async (
      _event,
      payload: {
        kind: 'ai' | 'asr' | 'search';
        platform: AiPlatform | AsrPlatform | SearchPlatform;
      }
    ) => {
      try {
        return { ok: true, data: await testPlatformConnection(payload.kind, payload.platform) };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'settings:sidebar-layout',
    (_event, patch: { width?: number; position?: 'left' | 'right'; collapsed?: boolean }) => {
      try {
        setSidebarLayout(patch || {});
        const snapshot = settingsSnapshot();
        ctx.send('settings:changed', snapshot);
        return { ok: true, data: snapshot };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle(
    'settings:tabs-layout',
    (_event, patch: { width?: number; collapsed?: boolean }) => {
      try {
        setTabsLayout(patch || {});
        return { ok: true, data: settingsSnapshot() };
      } catch (error) {
        return failure(error);
      }
    }
  );

  ipcMain.handle('settings:sidebar-width', (_event, width: number) => {
    try {
      setSidebarWidth(Number(width));
      const snapshot = settingsSnapshot();
      ctx.send('settings:changed', snapshot);
      return { ok: true, data: snapshot };
    } catch (error) {
      return failure(error);
    }
  });

  let dragRestoreTimer: NodeJS.Timeout | null = null;
  let dragActive = false;

  ipcMain.handle('browser:begin-drag', async () => {
    try {
      if (dragRestoreTimer) clearTimeout(dragRestoreTimer);
      dragActive = true;
      const snapshot = await ctx.tabs.captureActiveView();
      if (!dragActive) {
        ctx.tabs.setViewHidden('drag', false);
        return { ok: true, data: null };
      }
      ctx.tabs.setViewHidden('drag', true);
      dragRestoreTimer = setTimeout(() => {
        dragActive = false;
        ctx.tabs.setViewHidden('drag', false);
        dragRestoreTimer = null;
      }, 12000);
      return { ok: true, data: snapshot };
    } catch (error) {
      dragActive = false;
      ctx.tabs.setViewHidden('drag', false);
      return failure(error);
    }
  });

  ipcMain.handle('browser:end-drag', () => {
    dragActive = false;
    if (dragRestoreTimer) {
      clearTimeout(dragRestoreTimer);
      dragRestoreTimer = null;
    }
    ctx.tabs.setViewHidden('drag', false);
  });

  ipcMain.handle('browser:set-visible', (_event, visible: boolean) => {
    ctx.tabs.setActiveViewVisible(visible === true);
  });

  ipcMain.handle('data:backup', async (_event, options?: unknown) => {
    try {
      const full = Boolean((options as { includeAssets?: unknown } | undefined)?.includeAssets);
      return { ok: true, data: await backupData({ includeAssets: full }) };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('data:restore', async () => {
    try {
      return { ok: true, data: await restoreData() };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('data:change-dir', async () => {
    try {
      const result = await changeDataDir();
      if (result.canceled || !result.target) {
        return { ok: true, data: result };
      }
      await dialog.showMessageBox({
        type: 'info',
        title: '迁移完成',
        message: '数据已迁移到新位置',
        detail: `应用现在会重启，之后将从以下目录读写数据：\n${result.target}${
          result.failed ? `\n\n有 ${result.failed} 个缓存/锁定文件未复制，不影响设置与字幕库。` : ''
        }\n\n旧数据目录会在新进程启动后自动删除。`
      });
      app.relaunch();
      app.exit(0);
      return { ok: true, data: result };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('diagnostics:get', () => {
    try {
      const dataDir = app.getPath('userData');
      const logs = ['startup.log', 'fatal.log']
        .map((name) => {
          const file = path.join(dataDir, name);
          try {
            const stat = fs.statSync(file);
            return { name, size: stat.size, modified: stat.mtimeMs };
          } catch {
            return null;
          }
        })
        .filter((item): item is { name: string; size: number; modified: number } => Boolean(item));
      return {
        ok: true,
        data: {
          version: app.getVersion(),
          electron: process.versions.electron || '',
          chrome: process.versions.chrome || '',
          node: process.versions.node || '',
          platform: process.platform,
          arch: process.arch,
          dataDir,
          settingsPath: path.join(dataDir, 'settings.json'),
          dbPath: path.join(dataDir, 'library.db'),
          logs,
          library: listLibrary().stats,
          localUsage: usageStatsSnapshot()
        }
      };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('permissions:clear', (): Result<{ removed: number }> => {
    try {
      return { ok: true, data: { removed: clearSitePermissions() } };
    } catch (error) {
      return failure<{ removed: number }>(error);
    }
  });

  ipcMain.handle('permissions:list', () => {
    try {
      return { ok: true as const, data: permissionSummary() };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle(
    'permissions:revoke',
    (_event, payload: { origin: string; permission: string }): Result<{ removed: boolean }> => {
      try {
        return {
          ok: true,
          data: {
            removed: revokeSitePermission(
              String(payload?.origin || ''),
              String(payload?.permission || '')
            )
          }
        };
      } catch (error) {
        return failure<{ removed: boolean }>(error);
      }
    }
  );

  ipcMain.handle(
    'diagnostics:export',
    async (): Promise<Result<{ canceled: boolean; path?: string }>> => {
      try {
        return { ok: true, data: await exportDiagnostics() };
      } catch (error) {
        return failure<{ canceled: boolean; path?: string }>(error);
      }
    }
  );

  ipcMain.handle('settings:open-data', async () => {
    await shell.openPath(app.getPath('userData'));
  });

  ipcMain.handle(
    'browser:default-status',
    async (): Promise<Result<DefaultBrowserStatus>> => {
      try {
        return { ok: true, data: await getDefaultBrowserStatus() };
      } catch (error) {
        return failure<DefaultBrowserStatus>(error);
      }
    }
  );

  // Windows 不允许程序直接改默认浏览器：先登记进「默认应用」，再打开系统设置。
  ipcMain.handle(
    'browser:set-default',
    async (): Promise<Result<{ status: DefaultBrowserStatus; settingsOpened: boolean }>> => {
      try {
        const { settingsOpened } = await setDefaultBrowser();
        return { ok: true, data: { status: await getDefaultBrowserStatus(), settingsOpened } };
      } catch (error) {
        return failure<{ status: DefaultBrowserStatus; settingsOpened: boolean }>(error);
      }
    }
  );

  ipcMain.handle(
    'browser:open-default-apps',
    async (): Promise<Result<{ opened: boolean; registered: boolean }>> => {
      try {
        const registered = await registerBrowser();
        const opened = await openDefaultAppsSettings();
        return { ok: true, data: { opened, registered } };
      } catch (error) {
        return failure<{ opened: boolean; registered: boolean }>(error);
      }
    }
  );
}
