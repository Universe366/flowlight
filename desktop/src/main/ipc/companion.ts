import { app, dialog, ipcMain, Menu, shell, type MenuItemConstructorOptions } from 'electron';
import { formatMediaRate, MEDIA_RATE_PRESETS } from '../../shared/media';
import type { Result } from '../../shared/types';
import { loadSettings, saveSettings } from '../settings';
import {
  companionDockSnapshot,
  companionDockTo,
  companionTabActivate,
  companionTabClose,
  companionTabDeactivate,
  companionFind,
  companionFindStop,
  companionTabMenu,
  companionTabListMenu,
  companionTabMove,
  companionTabRate,
  companionTabZoomValue,
  companionSetWebTop,
  companionTabMute,
  companionTabReopen,
  companionTabNew,
  companionTabSetVisible,
  companionTabsSnapshot,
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
  companionWebNavigate,
  companionWebOpen,
  companionWebStop,
  companionPageInfo,
  companionWebOpenExternal,
  getCompanionWindow,
  openCompanionWindow,
  restoreFromCompanion,
  setCompanionClosedHandler,
  showCompanionAgenda,
  showCompanionView
} from '../companion';
import { noteCompanionActivity } from '../companionDock';
import { showMainWindow, showMainWindowWithEvent } from '../mainWindowShow';
import { openCompanionObjectLink } from '../companion';
import { listBookmarks, listBrowseHistory } from '../library/history';
import { listDownloads } from '../library';
import { openActiveCompanionInMain } from '../companionTabs';
import { storageCategoryPath } from '../storageLocations';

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

function showShortcutHelp(): void {
  void dialog.showMessageBox({
    type: 'info',
    title: '随身窗口快捷键',
    message: '随身窗口快捷键',
    detail: [
      'Ctrl+K 快捷命令面板',
      'Alt+1…7 按顺序切换视图',
      'Ctrl+T 新标签页 / Ctrl+W 关闭标签页',
      'Ctrl+Tab、Ctrl+Shift+Tab 切换标签页',
      'Ctrl+Shift+T 重新打开关闭的标签页',
      'Ctrl+L 地址栏 / Ctrl+R 刷新 / Ctrl+F 查找',
      'Ctrl+=/-/0 缩放，Ctrl+滚轮 也可缩放',
      'Shift+←/→ 调播放倍速，F11 全屏',
      '悬停贴边细边呼出，Ctrl+Alt+C 呼出/收起'
    ].join('\n'),
    buttons: ['知道了'],
    noLink: true
  });
}

const FONT_SCALE_PRESETS: Array<{ value: number; label: string }> = [
  { value: 0.85, label: '85%' },
  { value: 0.9, label: '90%' },
  { value: 1, label: '100%（默认）' },
  { value: 1.1, label: '110%' },
  { value: 1.2, label: '120%' },
  { value: 1.3, label: '130%' }
];

export function registerCompanionIpc(): void {
  ipcMain.handle('companion:open', () => {
    openCompanionWindow();
    return ok(true);
  });

  ipcMain.handle('companion:open-agenda', () => {
    showCompanionAgenda();
    return ok(true);
  });

  ipcMain.handle('companion:close', (event) => {
    // 关闭 = 收进细边；只有用户关掉贴边设置时才真正销毁窗口。
    if (loadSettings().general.companionEdgeDock !== false) {
      companionDockTo();
      return ok(true);
    }
    closeCompanionWindow(event.sender);
    return ok(true);
  });

  ipcMain.handle('companion:restore-main', (event) => {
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
  ipcMain.handle('companion:web-stop', () => ok(companionWebStop()));
  ipcMain.handle('companion:page-context', (_event, withText?: boolean) =>
    companionPageInfo(withText === true).then((data) => ok(data))
  );
  ipcMain.handle('companion:web-external', () => ok(companionWebOpenExternal()));
  ipcMain.handle('companion:set-always-on-top', (_event, enabled: boolean) => {
    return ok(setCompanionAlwaysOnTop(enabled === true));
  });
  ipcMain.handle('companion:get-always-on-top', () => ok(companionAlwaysOnTop()));
  ipcMain.handle('companion:web-zoom', (_event, action: 'in' | 'out' | 'reset') => {
    return ok(companionWebZoom(action));
  });
  ipcMain.handle('companion:web-zoom-get', () => ok(companionWebZoomFactor()));

  ipcMain.handle('companion:close-page', () => ok(companionTabClose()));

  ipcMain.handle('companion:tabs-state', () => ok(companionTabsSnapshot()));

  ipcMain.handle('companion:tab-new', (_event, raw?: string) => {
    const url = raw ? normalizeUrl(raw) : '';
    return ok(companionTabNew(url || undefined));
  });

  ipcMain.handle('companion:tab-close', (_event, id?: string) =>
    ok(companionTabClose(id ? String(id) : undefined))
  );

  ipcMain.handle('companion:tab-reopen', () => ok(companionTabReopen()));

  ipcMain.handle('companion:tab-zoom-value', (_event, value: number) =>
    ok(companionTabZoomValue(Number(value)))
  );

  ipcMain.on('companion:web-top', (_event, value: number) => companionSetWebTop(Number(value)));

  ipcMain.handle('companion:tab-move', (_event, id: string, beforeId: string | null) =>
    ok(companionTabMove(String(id), beforeId ? String(beforeId) : null))
  );

  ipcMain.handle('companion:tab-mute', (_event, id?: string) =>
    ok(companionTabMute(id ? String(id) : undefined))
  );

  ipcMain.handle('companion:menu', () => {
    const win = getCompanionWindow();
    const menu = Menu.buildFromTemplate([
        {
          label: '打开主窗口（资料库 / 设置）',
          click: () => showMainWindow()
        },
      {
        label: '白板（无限画布）',
        click: () => {
          showCompanionView('whiteboard');
        }
      },
      { type: 'separator' },
      {
        label: '设置…',
        click: () => showMainWindowWithEvent('app:open-settings', null)
      },
      {
        label: '快捷键说明',
        click: () => showShortcutHelp()
      },
      { label: '退出拾字', click: () => app.quit() }
    ]);
    menu.popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:tab-menu', (_event, id: string) => {
    companionTabMenu(String(id));
    return ok(true);
  });

  ipcMain.handle('companion:tab-list-menu', () => {
    companionTabListMenu();
    return ok(true);
  });

  ipcMain.handle('companion:open-settings', () => {
    showMainWindowWithEvent('app:open-settings', null);
    return ok(true);
  });

  ipcMain.handle('companion:open-object-link', (_event, uri: unknown) => {
    const value = String(uri || '').trim();
    if (!/^shizi:\/\//i.test(value)) return ok(false);
    openCompanionObjectLink(value);
    return ok(true);
  });

  ipcMain.handle('companion:open-sidebar-page', (_event, pageId: unknown) => {
    const id = String(pageId || '').trim();
    if (!id) return ok(false);
    showMainWindowWithEvent('app:open-sidebar-page', id);
    return ok(true);
  });

  ipcMain.handle('companion:settings-menu', () => {
    const win = getCompanionWindow();
    const current = loadSettings().general.sidebarFontScale || 1;
    const menu = Menu.buildFromTemplate([
      {
        label: '字体大小',
        submenu: FONT_SCALE_PRESETS.map((item) => ({
          label: item.label,
          type: 'radio' as const,
          checked: Math.abs(current - item.value) < 0.001,
          click: () => {
            const settings = loadSettings();
            settings.general.sidebarFontScale = item.value;
            saveSettings(settings);
            win?.webContents.send('companion:font-scale', item.value);
          }
        }))
      },
      { type: 'separator' },
      { label: '快捷键说明', click: () => showShortcutHelp() },
      { label: '打开完整设置…', click: () => showMainWindowWithEvent('app:open-settings', null) },
      { label: '打开主窗口', click: () => showMainWindow() }
    ]);
    menu.popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:font-menu', () => {
    const win = getCompanionWindow();
    const current = loadSettings().general.sidebarFontScale || 1;
    const menu = Menu.buildFromTemplate(
      FONT_SCALE_PRESETS.map((item) => ({
        label: item.label,
        type: 'radio' as const,
        checked: Math.abs(current - item.value) < 0.001,
        click: () => {
          const settings = loadSettings();
          settings.general.sidebarFontScale = item.value;
          saveSettings(settings);
          win?.webContents.send('companion:font-scale', item.value);
        }
      }))
    );
    menu.popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:web-menu', () => {
    const win = getCompanionWindow();
    const send = (action: string) => {
      win?.webContents.send('companion:web-action', action);
    };
    const menu = Menu.buildFromTemplate([
      { label: '问当前页…', click: () => send('ask') },
      { label: '保存当前页到笔记', click: () => send('save-note') },
      { label: '为当前页创建任务', click: () => send('create-task') },
      { label: '复制当前页链接', click: () => send('copy-url') },
      { label: '在主窗口中打开当前页', click: () => { openActiveCompanionInMain(); } },
      { label: '在外部浏览器打开', click: () => send('open-external') },
      { label: '添加到侧栏网页', click: () => send('add-page') },
      { label: '在侧栏网页中打开当前页', click: () => send('open-sidebar') },
      { type: 'separator' },
      { label: '播放倍速…', click: () => send('rate') },
      { label: '页面缩放…', click: () => send('zoom') },
      { label: '页内查找…', click: () => send('find') },
      { type: 'separator' },
      { label: '新建标签页', click: () => send('new-tab') },
      { label: '全部标签…', click: () => send('all-tabs') }
    ]);
    menu.popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:downloads-menu', () => {
    const win = getCompanionWindow();
    const shorten = (value: string, max: number) => (value.length > max ? value.slice(0, max - 1) + '…' : value);
    const downloads = listDownloads(10);
    const template: MenuItemConstructorOptions[] = [];
    if (downloads.length) {
      template.push({ label: '最近下载', enabled: false });
      for (const item of downloads.slice(0, 8)) {
        const mark = item.state === 'completed' ? '✓ ' : item.state === 'progressing' ? '↓ ' : item.state === 'cancelled' ? '× ' : '! ';
        template.push({
          label: mark + shorten(item.filename || '未命名文件', 42),
          click: () => {
            if (item.path) shell.showItemInFolder(item.path);
          }
        });
      }
    } else {
      template.push({ label: '还没有下载记录', enabled: false });
    }
    template.push(
      { type: 'separator' },
      {
        label: '打开下载文件夹',
        click: () => {
          try {
            const dir = storageCategoryPath('downloads');
            void shell.openPath(dir);
          } catch {
            // ignore
          }
        }
      },
      {
        label: '打开下载管理',
        click: () => showMainWindowWithEvent('app:open-hub', 'downloads')
      }
    );
    Menu.buildFromTemplate(template).popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:address-menu', () => {
    const win = getCompanionWindow();
    const shorten = (value: string, max: number) => (value.length > max ? value.slice(0, max - 1) + '…' : value);
    const history = listBrowseHistory('', 8);
    const bookmarks = listBookmarks().slice(0, 8);
    const template: MenuItemConstructorOptions[] = [];
    if (bookmarks.length) {
      template.push({ label: '收藏', enabled: false });
      for (const item of bookmarks) {
        template.push({
          label: '★ ' + shorten(item.title || item.url, 44),
          click: () => {
            if (getCompanionWindow()) companionWebOpen(item.url);
          }
        });
      }
      template.push({ type: 'separator' });
    }
    if (history.length) {
      template.push({ label: '最近访问', enabled: false });
      for (const item of history) {
        template.push({
          label: '· ' + shorten(item.title || item.url, 44),
          click: () => {
            if (getCompanionWindow()) companionWebOpen(item.url);
          }
        });
      }
    }
    if (!template.length) {
      template.push({ label: '还没有浏览记录或收藏', enabled: false });
    }
    template.push(
      { type: 'separator' },
      { label: '管理历史记录…', click: () => showMainWindowWithEvent('app:open-hub', 'history') },
      { label: '管理书签…', click: () => showMainWindowWithEvent('app:open-hub', 'bookmarks') },
      { label: '下载记录…', click: () => showMainWindowWithEvent('app:open-hub', 'downloads') },
      { label: '打开主窗口', click: () => showMainWindow() }
    );
    Menu.buildFromTemplate(template).popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:rate-menu', () => {
    const win = getCompanionWindow();
    const state = companionTabsSnapshot();
    const tab = state.tabs.find((item) => item.id === state.activeId);
    if (!tab) return ok(false);
    const menu = Menu.buildFromTemplate(
      MEDIA_RATE_PRESETS.map((value) => ({
        label: formatMediaRate(value),
        type: 'radio' as const,
        checked: Math.abs(tab.rate - value) < 0.001,
        click: () => companionTabRate(value)
      }))
    );
    menu.popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:zoom-menu', () => {
    const win = getCompanionWindow();
    const state = companionTabsSnapshot();
    const tab = state.tabs.find((item) => item.id === state.activeId);
    if (!tab) return ok(false);
    const presets = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3];
    const menu = Menu.buildFromTemplate([
      { label: '放大', click: () => companionWebZoom('in') },
      { label: '缩小', click: () => companionWebZoom('out') },
      { label: '重置为 100%', click: () => companionWebZoom('reset') },
      { type: 'separator' },
      ...presets.map((value) => ({
        label: `${Math.round(value * 100)}%`,
        type: 'radio' as const,
        checked: Math.abs(tab.zoom - value) < 0.001,
        click: () => companionTabZoomValue(value)
      }))
    ]);
    menu.popup({ window: win || undefined });
    return ok(true);
  });

  ipcMain.handle('companion:find', (_event, text: string, forward?: boolean) =>
    ok(companionFind(String(text || ''), forward !== false))
  );

  ipcMain.handle('companion:find-stop', () => {
    companionFindStop();
    return ok(true);
  });

  ipcMain.handle('companion:tab-activate', (_event, id: string) =>
    ok(companionTabActivate(String(id)))
  );

  ipcMain.handle('companion:tab-deactivate', () => {
    companionTabDeactivate();
    return ok(true);
  });

  ipcMain.handle('companion:tab-navigate', (_event, action: 'back' | 'forward' | 'reload') => {
    companionWebNavigate(action);
    return ok(true);
  });

  ipcMain.handle('companion:tab-rate', (_event, rate: number) => ok(companionTabRate(Number(rate))));

  ipcMain.handle('companion:tab-zoom', (_event, action: 'in' | 'out' | 'reset') =>
    ok(companionWebZoom(action))
  );

  ipcMain.on('companion:tab-visible', (_event, visible: boolean) =>
    companionTabSetVisible(visible === true)
  );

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

  setCompanionClosedHandler(() => undefined);
}
