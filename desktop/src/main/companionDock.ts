import { BrowserWindow, screen, type Rectangle } from 'electron';
import {
  dockPlacement,
  isPointInBounds,
  nearestEdge,
  type Bounds,
  type DockEdge
} from './companionDockMath';

/**
 * 随身窗口贴边收起：贴到屏幕任意一条边，只留一条细边；鼠标移到细边上滑出，
 * 移开（且窗口没被点击时）再收回。这里只管窗口几何与显隐，不碰设置与业务。
 */

export interface CompanionDockOptions {
  enabled: () => boolean;
  /** 设置里记住的停靠边：标题栏“贴边”和快捷键按它收起；拖到边缘时以落点为准。 */
  defaultEdge: () => DockEdge;
  onDockChange?: (docked: boolean, edge: DockEdge) => void;
  /** 收起/呼出变化；收起时调用方应暂停网页媒体。 */
  onHiddenChange?: (hidden: boolean) => void;
}

const POLL_MS = 160;
const HIDE_DELAY_MS = 550;
/** 窗口有焦点时收得更慢，并等键盘/点击停下来，避免打字打到一半被收走。 */
const HIDE_DELAY_FOCUSED_MS = 1600;
const ACTIVITY_GRACE_MS = 1200;
const MOVE_DOCK_DELAY_MS = 320;
/** 只有窗口边缘真正贴到工作区边缘（0–2px）才自动贴边；停在附近不会触发。 */
const NEAR_EDGE_PX = 2;
/** 拖离当前停靠边超过这个距离就取消贴边，保留拖到的位置。 */
const UNDOCK_DISTANCE_PX = 28;
const ANIM_STEPS = 9;
const ANIM_MS = 12;

interface State {
  win: BrowserWindow | null;
  options: CompanionDockOptions | null;
  pollTimer: NodeJS.Timeout | null;
  animTimer: NodeJS.Timeout | null;
  moveTimer: NodeJS.Timeout | null;
  docked: boolean;
  hidden: boolean;
  edge: DockEdge;
  shown: Bounds | null;
  hiddenBounds: Bounds | null;
  strip: Bounds | null;
  /** 最近一次自由摆放的位置；贴边后「取消贴边」/拖出边缘时回到这里。 */
  restore: Bounds | null;
  lastFloating: Bounds | null;
  outsideSince: number;
  lastActivity: number;
  moving: boolean;
  restoring: boolean;
  resizeTimer: NodeJS.Timeout | null;
}

const state: State = {
  win: null,
  options: null,
  pollTimer: null,
  animTimer: null,
  moveTimer: null,
  docked: false,
  hidden: false,
  edge: 'right',
  shown: null,
  hiddenBounds: null,
  strip: null,
  restore: null,
  lastFloating: null,
  outsideSince: 0,
  lastActivity: 0,
  moving: false,
  restoring: false,
  resizeTimer: null
};

function areaOf(bounds: Bounds): Rectangle {
  const display = screen.getDisplayMatching(bounds);
  return display.workArea;
}

function currentBounds(): Bounds | null {
  const win = state.win;
  if (!win || win.isDestroyed()) return null;
  const b = win.getBounds();
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}

function animateTo(target: Bounds, done?: () => void): void {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  if (state.animTimer) clearInterval(state.animTimer);
  const from = win.getBounds();
  let step = 0;
  state.moving = true;
  state.animTimer = setInterval(() => {
    if (!state.win || state.win.isDestroyed()) {
      if (state.animTimer) clearInterval(state.animTimer);
      state.animTimer = null;
      state.moving = false;
      return;
    }
    step += 1;
    const t = step / ANIM_STEPS;
    const next = {
      x: Math.round(from.x + (target.x - from.x) * t),
      y: Math.round(from.y + (target.y - from.y) * t),
      width: Math.round(from.width + (target.width - from.width) * t),
      height: Math.round(from.height + (target.height - from.height) * t)
    };
    state.win.setBounds(next);
    if (step >= ANIM_STEPS) {
      if (state.animTimer) clearInterval(state.animTimer);
      state.animTimer = null;
      state.moving = false;
      done?.();
    }
  }, ANIM_MS);
}

function notifyState(): void {
  const win = state.win;
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.send('companion:dock-state', {
    docked: state.docked,
    hidden: state.hidden,
    edge: state.edge
  });
}

function applyDockedChrome(): void {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  try {
    win.setSkipTaskbar(true);
  } catch {
    // 窗口正在销毁时忽略
  }
}

function applyFloatingChrome(): void {
  const win = state.win;
  if (!win || win.isDestroyed()) return;
  try {
    win.setResizable(true);
    win.setSkipTaskbar(false);
  } catch {
    // ignore
  }
}

/** 贴边可见时改尺寸：保留当前坐标，只按新尺寸重算收起几何。 */
function syncDockedGeometry(): void {
  if (!state.docked || state.hidden || state.moving || state.restoring) return;
  const bounds = currentBounds();
  if (!bounds) return;
  const area = areaOf(bounds);
  // 用户在贴边可见状态改尺寸：保留当前位置，只更新收起几何。
  const placement = dockPlacement(bounds, area, state.edge);
  state.shown = placement.shown;
  state.hiddenBounds = placement.hidden;
  state.strip = placement.strip;
  // 改尺寸只更新回到自由位置时的宽高，不能把“贴边前的坐标”冲掉。
  if (state.restore) {
    state.restore = {
      ...state.restore,
      width: placement.shown.width,
      height: placement.shown.height
    };
  }
}

function setHidden(hidden: boolean, animate = true): void {
  const win = state.win;
  if (!win || win.isDestroyed() || !state.docked) return;
  if (state.hidden === hidden) return;
  const target = hidden ? state.hiddenBounds : state.shown;
  if (!target) return;
  state.hidden = hidden;
  state.outsideSince = 0;
  if (!hidden) {
    try {
      win.showInactive();
      win.moveTop();
    } catch {
      // ignore
    }
    state.options?.onHiddenChange?.(false);
  }
  notifyState();
  const finish = () => {
    // 收起完成后再藏网页视图并暂停媒体，避免滑出过程中画面先消失。
    if (hidden) {
      try {
        if (win.isFocused()) win.blur();
      } catch {
        // ignore
      }
      state.options?.onHiddenChange?.(true);
    }
  };
  if (animate) animateTo(target, finish);
  else {
    win.setBounds(target);
    finish();
  }
}

export function companionDockState(): { docked: boolean; hidden: boolean; edge: DockEdge } {
  return { docked: state.docked, hidden: state.hidden, edge: state.edge };
}

/** 收起态下的呼出位置；未贴边时返回 null。 */
export function companionRestoreBounds(): Bounds | null {
  return state.restore;
}

export function dockCompanion(edge?: DockEdge): boolean {
  const win = state.win;
  const options = state.options;
  if (!win || win.isDestroyed() || !options || !options.enabled()) return false;
  // 被 Windows 贴边手势最大化/全屏时先恢复，否则 setBounds 不会生效（顶部贴边尤其明显）。
  try {
    if (win.isFullScreen()) win.setFullScreen(false);
    if (win.isMaximized()) win.unmaximize();
  } catch {
    // ignore
  }
  const bounds = currentBounds();
  if (!bounds) return false;
  const area = areaOf(bounds);
  // 明确指定（拖到某条边）优先；标题栏/快捷键按设置里记住的边。
  const nextEdge = edge || options.defaultEdge();
  const placement = dockPlacement(bounds, area, nextEdge);
  if (!state.docked) {
    // 记住贴边前的自由位置；拖到边缘时最后一次 moved 已经在边上，
    // 所以这里优先用移动过程中记录的非边缘位置。
    state.restore = { ...(state.lastFloating || placement.shown) };
  }
  state.edge = placement.edge;
  state.shown = placement.shown;
  state.hiddenBounds = placement.hidden;
  state.strip = placement.strip;
  const wasDocked = state.docked;
  state.docked = true;
  applyDockedChrome();
  if (!wasDocked) options.onDockChange?.(true, state.edge);
  state.hidden = false;
  setHidden(true);
  // 收起后不再需要键盘焦点；用户拖出边缘时再恢复。
  return true;
}

export function revealCompanionDock(focus = false): boolean {
  const win = state.win;
  if (!win || win.isDestroyed() || !state.docked) return false;
  if (win.isMinimized()) win.restore();
  if (state.hidden) setHidden(false);
  if (focus) {
    win.show();
    win.focus();
  }
  return true;
}

export function hideCompanionDock(): boolean {
  if (!state.docked) return false;
  if (!state.hidden) setHidden(true);
  return true;
}

export function toggleCompanionDock(edge?: DockEdge): boolean {
  if (!state.docked) return dockCompanion(edge);
  if (state.hidden) return revealCompanionDock(true);
  return hideCompanionDock();
}

export function undockCompanion(keepPosition = false): boolean {
  const win = state.win;
  if (!win || win.isDestroyed() || !state.docked) return false;
  const current = currentBounds();
  // 收起状态下的 bounds 在屏幕外，不能拿来当“保留位置”。
  const visible = !state.hidden;
  const restore = keepPosition && visible ? current || state.restore : state.restore || current;
  const wasHidden = state.hidden;
  state.restoring = true;
  state.docked = false;
  state.hidden = false;
  state.shown = null;
  state.hiddenBounds = null;
  state.strip = null;
  applyFloatingChrome();
  state.options?.onHiddenChange?.(false);
  if (restore) win.setBounds(restore);
  state.restore = null;
  if (restore) state.lastFloating = { ...restore };
  state.options?.onDockChange?.(false, state.edge);
  notifyState();
  if (wasHidden) {
    win.show();
    win.focus();
  }
  setTimeout(() => {
    state.restoring = false;
  }, 120);
  return true;
}

function poll(): void {
  const win = state.win;
  if (!win || win.isDestroyed() || !state.docked) return;
  if (state.moving) return;
  const cursor = screen.getCursorScreenPoint();
  if (state.hidden) {
    if (state.strip && isPointInBounds(cursor, state.strip, 3)) revealCompanionDock(false);
    return;
  }
  const bounds = currentBounds();
  if (!bounds) return;
  if (isPointInBounds(cursor, bounds, 2)) {
    state.outsideSince = 0;
    return;
  }
  const focused = win.isFocused();
  const delay = focused ? HIDE_DELAY_FOCUSED_MS : HIDE_DELAY_MS;
  if (!state.outsideSince) {
    state.outsideSince = Date.now();
    return;
  }
  if (Date.now() - state.outsideSince < delay) return;
  // 有焦点时还要求最近没有键盘/点击活动，避免正在输入时被收起。
  if (focused && Date.now() - state.lastActivity < ACTIVITY_GRACE_MS) return;
  setHidden(true);
}

/** 贴边可见时拖动/缩放：仍然贴着原来的边就更新几何，拖远了就取消贴边。 */
function handleDockedMove(): void {
  if (!state.docked || state.hidden || state.moving || state.restoring) return;
  const bounds = currentBounds();
  if (!bounds) return;
  const area = areaOf(bounds);
  const near = nearestEdge(bounds, area);
  if (near.distance > UNDOCK_DISTANCE_PX) {
    undockCompanion(true);
    return;
  }
  if (near.edge !== state.edge && near.distance <= NEAR_EDGE_PX) {
    dockCompanion(near.edge);
    return;
  }
  syncDockedGeometry();
}

export function attachCompanionDock(win: BrowserWindow, options: CompanionDockOptions): void {
  detachCompanionDock();
  state.win = win;
  state.options = options;
  state.docked = false;
  state.hidden = false;
  state.edge = options.defaultEdge();
  state.shown = null;
  state.hiddenBounds = null;
  state.strip = null;
  state.restore = null;
  state.lastFloating = currentBounds();
  state.outsideSince = 0;
  state.lastActivity = Date.now();
  state.moving = false;
  state.restoring = false;
  state.pollTimer = setInterval(poll, POLL_MS);
  state.pollTimer.unref?.();

  win.on('moved', () => {
    if (state.moving || state.restoring) return;
    if (!state.options?.enabled()) return;
    if (state.moveTimer) clearTimeout(state.moveTimer);
    state.moveTimer = setTimeout(() => {
      state.moveTimer = null;
      if (state.docked) {
        handleDockedMove();
        return;
      }
      const bounds = currentBounds();
      if (!bounds) return;
      const area = areaOf(bounds);
      const near = nearestEdge(bounds, area);
      // 记下最后一次离边缘较远的自由位置，取消贴边时能回到这里。
      if (near.distance > UNDOCK_DISTANCE_PX) state.lastFloating = { ...bounds };
      if (near.distance <= NEAR_EDGE_PX) dockCompanion(near.edge);
    }, MOVE_DOCK_DELAY_MS);
  });

  win.on('resize', () => {
    if (!state.docked) {
      const bounds = currentBounds();
      if (bounds) state.lastFloating = { ...bounds };
      return;
    }
    if (state.resizeTimer) clearTimeout(state.resizeTimer);
    state.resizeTimer = setTimeout(() => {
      state.resizeTimer = null;
      syncDockedGeometry();
    }, 120);
  });

  win.on('closed', () => detachCompanionDock());
}

export function detachCompanionDock(): void {
  if (state.pollTimer) clearInterval(state.pollTimer);
  if (state.animTimer) clearInterval(state.animTimer);
  if (state.moveTimer) clearTimeout(state.moveTimer);
  if (state.resizeTimer) clearTimeout(state.resizeTimer);
  state.pollTimer = null;
  state.animTimer = null;
  state.moveTimer = null;
  state.resizeTimer = null;
  state.win = null;
  state.options = null;
  state.docked = false;
  state.hidden = false;
  state.shown = null;
  state.hiddenBounds = null;
  state.strip = null;
  state.restore = null;
  state.lastFloating = null;
  state.moving = false;
  state.restoring = false;
}

/** 渲染层有键盘/点击时重置自动收起计时。 */
export function noteCompanionActivity(): void {
  state.lastActivity = Date.now();
}
