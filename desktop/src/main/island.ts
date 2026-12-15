import { BrowserWindow, screen } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { getCompanionWindow, showCompanionAgenda, showCompanionFocus } from './companion';
import { placeIsland } from './islandLayout';

/**
 * 随身窗口顶部的「灵动岛」：无边框、透明、置顶、不抢焦点的小窗口。
 * 折叠时只显示时间/日期/最近倒计时，展开后显示倒计时列表、专注和任务；
 * 位置始终贴在随身窗口上方并跟随移动，不占用随身窗口内部的任何布局高度。
 */
const COLLAPSED = { width: 312, height: 46 };
const EXPANDED = { width: 398, height: 350 };
const GAP = 2;
const EDGE = 4;

let island: BrowserWindow | null = null;
let host: BrowserWindow | null = null;
let expanded = false;
let hostHidden = false;

function islandSize(): { width: number; height: number } {
  return expanded ? EXPANDED : COLLAPSED;
}

function layoutIsland(): void {
  if (!island || island.isDestroyed()) return;
  if (!host || host.isDestroyed()) return;
  const bounds = host.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const size = islandSize();
  const placed = placeIsland(bounds, area, size, GAP, EDGE);
  if (island.getBounds().x !== placed.x || island.getBounds().y !== placed.y || island.getBounds().width !== placed.width || island.getBounds().height !== placed.height) {
    island.setBounds({ x: placed.x, y: placed.y, width: placed.width, height: placed.height });
  }
}

/** Windows 11 22H2+ 支持系统亚克力背景，让透明玻璃后面真正透出桌面模糊。 */
function supportsAcrylic(): boolean {
  if (process.platform !== 'win32') return false;
  const parts = os.release().split('.').map((part) => Number(part));
  const build = Number.isFinite(parts[2]) ? parts[2] : 0;
  return build >= 22621;
}

function syncIslandVisibility(): void {
  if (!island || island.isDestroyed()) return;
  const visible = Boolean(host && !host.isDestroyed() && host.isVisible() && !host.isMinimized() && !hostHidden);
  if (visible) {
    if (!island.isVisible()) island.showInactive();
    layoutIsland();
  } else if (island.isVisible()) {
    island.hide();
  }
}

function ensureIsland(): BrowserWindow {
  if (island && !island.isDestroyed()) return island;
  island = new BrowserWindow({
    ...COLLAPSED,
    transparent: true,
    backgroundColor: '#00000000',
    ...(supportsAcrylic() ? { backgroundMaterial: 'acrylic' as const } : {}),
    frame: false,
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  // 灵动岛使用普通窗口层级：被其他应用窗口遮挡时不再强行浮在最上面。
  island.on('closed', () => {
    island = null;
  });
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void island.loadURL(`${devUrl}?window=island`);
  else void island.loadFile(path.join(__dirname, '../renderer/index.html'), { query: { window: 'island' } });
  island.webContents.on('did-finish-load', () => syncIslandVisibility());
  island.once('ready-to-show', () => syncIslandVisibility());
  return island;
}

function destroyIsland(): void {
  if (island && !island.isDestroyed()) island.destroy();
  island = null;
}

/** 随身窗口创建后调用：创建并跟随灵动岛。 */
export function attachCompanionIsland(win: BrowserWindow): void {
  host = win;
  expanded = false;
  hostHidden = false;
  ensureIsland();
  try {
    island?.setParentWindow(win);
  } catch {
    // 某些平台不支持子窗口关系时退化为普通窗口。
  }
  const update = () => {
    layoutIsland();
    syncIslandVisibility();
  };
  win.on('move', update);
  win.on('resize', update);
  win.on('show', update);
  win.on('restore', update);
  win.on('hide', syncIslandVisibility);
  win.on('minimize', syncIslandVisibility);
  win.on('closed', () => {
    if (host === win) host = null;
    destroyIsland();
  });
  // 等窗口真正显示后再做一次定位（ready-to-show 后窗口尺寸才稳定）。
  setTimeout(update, 80);
}

/** 随身窗口贴边收起/展开时同步隐藏/显示灵动岛。 */
export function setCompanionIslandHidden(hidden: boolean): void {
  hostHidden = hidden === true;
  syncIslandVisibility();
}

export function islandSetExpanded(next: boolean): boolean {
  expanded = next === true;
  if (!island) ensureIsland();
  layoutIsland();
  syncIslandVisibility();
  return expanded;
}

export function islandOpenView(kind: string): boolean {
  if (kind === 'focus') {
    showCompanionFocus();
  } else if (kind === 'countdown') {
    showCompanionAgenda('countdown');
  } else {
    showCompanionAgenda('task');
  }
  // 打开后收起，避免展开面板一直挡在窗口上方；用户下次点开仍可看到最新状态。
  expanded = false;
  layoutIsland();
  return true;
}

export function islandWindow(): BrowserWindow | null {
  return island && !island.isDestroyed() ? island : null;
}

/** 便于测试/诊断：通知岛重新定位（不是主流程必需）。 */
export function refreshIsland(): void {
  if (!host) host = getCompanionWindow();
  layoutIsland();
  syncIslandVisibility();
}
