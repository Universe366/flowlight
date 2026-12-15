import { BrowserWindow, Menu, ipcMain, screen, type Rectangle } from 'electron';
import { clampIcon, ICON_SIZE, snapIcon, type IconEdge } from './edgeDockMath';

interface IconPosition { x: number; y: number }

export interface EdgeDockOptions {
  win: BrowserWindow;
  enabled?: () => boolean;
  /** 图标闲置透明度 0.3–1 */
  iconOpacity?: () => number;
  /** 停在边缘时半隐藏 */
  iconPeek?: () => boolean;
  /** 双击图标是否展开主窗口（单击固定打开随身窗口） */
  doubleClickMain?: () => boolean;
  /** 是否显示常驻图标（默认 true）。 */
  iconVisible?: () => boolean;
  /** 品牌图标 data URL；为空时回退「拾」字。 */
  iconDataUrl?: string;
  loadIconPosition?: () => IconPosition | null;
  saveIconPosition?: (position: IconPosition) => void;
  /** 收起/展开时同步桌宠窗口的显隐。 */
  onDockChange?: (docked: boolean) => void;
  /** 点击图标时执行（默认恢复主窗口）；用于打开随身窗口。 */
  onActivate?: () => void;
  /** 右键菜单里的「隐藏贴边图标」。 */
  onHideIcon?: () => void;
  /** 外部徽标窗口（桌宠窗口）；提供后不再创建独立图标窗口。 */
  dockSurface?: {
    show: (x: number, y: number, offset: IconPosition) => Promise<Electron.WebContents | null>;
    hide: () => void;
    move: (x: number, y: number) => void;
    setOffset: (offset: IconPosition) => void;
    contents: () => Electron.WebContents | null;
  };
}

let active: EdgeDock | null = null;

export function dispatchPetDockEvent(event: Electron.IpcMainEvent, type: string): void {
  active?.handleDockEvent(event, type);
}

export function refreshDockIcon(): void {
  active?.refreshIcon();
}

export function dockMainWindow(): void {
  void active?.dock();
}

function edgeOffsets(edge: IconEdge): IconPosition {
  if (edge === 'left') return { x: -ICON_SIZE / 2, y: 0 };
  if (edge === 'right') return { x: ICON_SIZE / 2, y: 0 };
  if (edge === 'top') return { x: 0, y: -ICON_SIZE / 2 };
  if (edge === 'bottom') return { x: 0, y: ICON_SIZE / 2 };
  return { x: 0, y: 0 };
}

export class EdgeDock {
  private docked = false;
  private savedBounds: Rectangle | null = null;
  private iconWin: BrowserWindow | null = null;
  private suppressed = false;
  private iconPos: IconPosition = { x: 0, y: 0 };
  private iconEdge: IconEdge = null;
  private offsets: IconPosition = { x: 0, y: 0 };
  private moveTimer: NodeJS.Timeout | null = null;
  private dragTimer: NodeJS.Timeout | null = null;
  private fadeTimer: NodeJS.Timeout | null = null;
  private dragOffset: IconPosition | null = null;
  private dragStart: IconPosition | null = null;
  private dragDistance = 0;
  private lastClickAt = 0;
  private clickTimer: NodeJS.Timeout | null = null;
  private readonly onShow = () => {
    this.docked = false;
    this.offsets = this.idleOffsets();
    if (this.iconVisible()) void this.ensureIcon();
  };

  constructor(private readonly options: EdgeDockOptions) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    active = this;
    options.win.on('show', this.onShow);
    options.win.on('closed', () => this.dispose());
    ipcMain.on('edge-dock:restore', this.handleRestore);
    ipcMain.on('edge-dock:hover', this.handleHoverOpacity);
    ipcMain.on('edge-dock:leave', this.handleLeaveOpacity);
    ipcMain.on('edge-dock:pointer-down', this.handlePointerDown);
    ipcMain.on('edge-dock:context-menu', this.handleContextMenu);
    ipcMain.on('edge-dock:pointer-up', this.handlePointerUp);
    const saved = options.loadIconPosition?.();
    if (saved) {
      const areas = screen.getAllDisplays().map((display) => display.workArea);
      const area =
        areas.find(
          (item) =>
            saved.x >= item.x - ICON_SIZE &&
            saved.x <= item.x + item.width &&
            saved.y >= item.y - ICON_SIZE &&
            saved.y <= item.y + item.height
        ) || screen.getPrimaryDisplay().workArea;
      this.iconPos = clampIcon(saved.x, saved.y, area);
    } else {
      const area = screen.getPrimaryDisplay().workArea;
      this.iconPos = {
        x: area.x + area.width - ICON_SIZE - 8,
        y: area.y + Math.round(area.height / 2 - ICON_SIZE / 2)
      };
    }
    // 启动时就吸附到最近的边缘，并按住设置决定是否半隐藏；不要等第一次拖拽/收窗才生效。
    const display = screen.getDisplayMatching({
      x: this.iconPos.x,
      y: this.iconPos.y,
      width: ICON_SIZE,
      height: ICON_SIZE
    });
    const placement = snapIcon(
      this.iconPos.x,
      this.iconPos.y,
      display.workArea,
      ICON_SIZE,
      30,
      this.options.iconPeek?.() !== false
    );
    this.iconPos = { x: placement.x, y: placement.y };
    this.iconEdge = placement.edge;
    this.offsets = { x: placement.offsetX, y: placement.offsetY };
    // 图标常驻：主窗口开着也在，点击可把主窗口收起。
    if (this.iconVisible()) void this.ensureIcon();
  }

  private fromIcon(event: Electron.IpcMainEvent): boolean {
    const surface = this.options.dockSurface?.contents?.();
    if (surface) return event.sender === surface;
    return Boolean(this.iconWin && !this.iconWin.isDestroyed() && event.sender === this.iconWin.webContents);
  }

  async dock(): Promise<void> {
    if (this.docked) return;
    const win = this.options.win;
    if (win.isDestroyed()) return;
    this.savedBounds = win.getBounds();
    const display = screen.getDisplayMatching(this.savedBounds);
    const fallback = {
      x: display.workArea.x + display.workArea.width - ICON_SIZE - 8,
      y: display.workArea.y + 140
    };
    const base = this.iconPos.x || this.iconPos.y ? this.iconPos : fallback;
    const placement = snapIcon(base.x, base.y, display.workArea, ICON_SIZE, 30, this.options.iconPeek?.() !== false);
    this.iconPos = { x: placement.x, y: placement.y };
    this.iconEdge = placement.edge;
    this.offsets = { x: placement.offsetX, y: placement.offsetY };
    await this.ensureIcon();
    this.docked = true;
    this.options.onDockChange?.(true);
    this.fadeWindow(1, 0, 170, () => {
      if (win.isDestroyed()) return;
      win.hide();
      win.setOpacity(1);
    });
  }

  showIconNow(): void {
    if (!this.iconVisible()) return;
    void this.ensureIcon();
  }

  private iconVisible(): boolean {
    return !this.suppressed && this.options.iconVisible?.() !== false;
  }

  /** 互斥用：随身窗口打开时把图标让出去，不销毁设置。 */
  setSuppressed(value: boolean): void {
    if (this.suppressed === value) return;
    this.suppressed = value;
    if (value) {
      this.closeIcon();
    } else if (this.iconVisible()) {
      void this.ensureIcon();
    }
  }

  isSuppressed(): boolean {
    return this.suppressed;
  }

  private idleOpacity(): number {
    const value = Number(this.options.iconOpacity?.());
    if (!Number.isFinite(value)) return 0.55;
    return Math.min(1, Math.max(0.3, value));
  }

  private applyIdleOpacity(): void {
    if (!this.iconWin || this.iconWin.isDestroyed()) return;
    this.iconWin.setOpacity(this.idleOpacity());
  }

  refreshIcon(): void {
    if (this.iconVisible()) void this.ensureIcon();
    else this.closeIcon();
  }

  private async ensureIcon(): Promise<void> {
    try {
      if (this.suppressed) return;
      if (this.options.dockSurface) {
        await this.options.dockSurface.show(this.iconPos.x, this.iconPos.y, this.offsets);
        return;
      }
      if (this.iconWin && !this.iconWin.isDestroyed()) {
        this.iconWin.setBounds({ ...this.iconPos, width: ICON_SIZE, height: ICON_SIZE });
        this.iconWin.showInactive();
        this.applyIdleOpacity();
        this.sendOffset();
        return;
      }
      const icon = new BrowserWindow({
        ...this.iconPos,
        width: ICON_SIZE,
        height: ICON_SIZE,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        resizable: false,
        movable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        hasShadow: false,
        show: false,
        webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false }
      });
      this.iconWin = icon;
      icon.setAlwaysOnTop(true, 'floating');
      await icon.loadURL(this.iconHtml()).catch(() => undefined);
      if (icon.isDestroyed()) return;
      icon.showInactive();
      this.applyIdleOpacity();
      this.sendOffset();
      icon.on('closed', () => {
        if (this.iconWin === icon) this.iconWin = null;
      });
    } catch (error) {
      // 窗口/桌宠在启动或退出过程中被销毁是正常竞态，不要让未捕获拒绝弹报错窗口。
      if (!/destroyed/i.test((error as Error)?.message || '')) {
        console.warn('[edge-dock] 图标初始化失败:', (error as Error)?.message || error);
      }
    }
  }

  private sendOffset(): void {
    if (this.options.dockSurface) {
      this.options.dockSurface.setOffset(this.offsets);
      return;
    }
    if (!this.iconWin || this.iconWin.isDestroyed()) return;
    this.iconWin.webContents.send('edge-dock:offset', this.offsets);
  }

  private fadeWindow(from: number, to: number, duration: number, done: () => void): void {
    const win = this.options.win;
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    const start = Date.now();
    win.setOpacity(from);
    this.fadeTimer = setInterval(() => {
      if (win.isDestroyed()) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        return;
      }
      const t = Math.min(1, (Date.now() - start) / duration);
      win.setOpacity(from + (to - from) * t);
      if (t >= 1) {
        if (this.fadeTimer) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        done();
      }
    }, 16);
  }

  private idleOffsets(): IconPosition {
    if (!this.iconEdge || this.options.iconPeek?.() === false) return { x: 0, y: 0 };
    return edgeOffsets(this.iconEdge);
  }

  private readonly handleHover = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event) || this.dragTimer) return;
    // 不论主窗口是否收起，贴边半隐藏的图标都要在 hover 时回到屏内。
    this.offsets = { x: 0, y: 0 };
    this.sendOffset();
  };

  private readonly handleLeave = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event)) return;
    setTimeout(() => {
      if (this.dragTimer) return;
      this.offsets = this.idleOffsets();
      this.sendOffset();
    }, 180);
  };

  private readonly handleRestore = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event)) return;
    this.activate();
  };

  readonly handleDockEvent = (
    event: Electron.IpcMainEvent,
    type: string,
    _payload?: unknown
  ): void => {
    const ok = this.fromIcon(event);
    if (!ok) return;
    if (type === 'hover') this.handleHover(event);
    else if (type === 'leave') this.handleLeave(event);
    else if (type === 'pointer-down') this.handlePointerDown(event);
    else if (type === 'pointer-up') this.handlePointerUp(event);
  };

  private readonly handleContextMenu = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event)) return;
    const win = this.options.win;
    const visible = Boolean(win && !win.isDestroyed() && win.isVisible() && !this.docked);
    const menu = Menu.buildFromTemplate([
      { label: '打开随身窗口', click: () => this.options.onActivate?.() },
      {
        label: visible ? '收起主窗口' : '展开主窗口',
        click: () => {
          if (visible) void this.dock();
          else this.restoreToMain();
        }
      },
      { type: 'separator' },
      { label: '隐藏贴边图标', click: () => this.options.onHideIcon?.() }
    ]);
    menu.popup({ window: this.iconWin && !this.iconWin.isDestroyed() ? this.iconWin : undefined });
  };

  private readonly handleHoverOpacity = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event) || !this.iconWin || this.iconWin.isDestroyed()) return;
    this.iconWin.setOpacity(1);
  };

  private readonly handleLeaveOpacity = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event)) return;
    this.applyIdleOpacity();
  };

  private activate(): void {
    const now = Date.now();
    if (now - this.lastClickAt < 320) {
      // 双击：展开主窗口（低频动作放在双击，避免单击误触主窗口）。
      this.lastClickAt = 0;
      if (this.clickTimer) clearTimeout(this.clickTimer);
      this.clickTimer = null;
      if (this.options.doubleClickMain?.() !== false) this.toggleMain();
      return;
    }
    this.lastClickAt = now;
    if (this.clickTimer) clearTimeout(this.clickTimer);
    this.clickTimer = setTimeout(() => {
      this.clickTimer = null;
      this.lastClickAt = 0;
      this.options.onActivate?.();
    }, 240);
  }

  private toggleMain(): void {
    const win = this.options.win;
    if (!win || win.isDestroyed()) return;
    if (win.isVisible() && !this.docked) {
      void this.dock();
    } else {
      this.restoreToMain();
    }
  }

  /** 供随身窗口的「展开」按钮调用。 */
  restoreToMain(): void {
    this.restore();
  }

  private readonly handlePointerDown = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event) || !this.iconWin) return;
    this.offsets = { x: 0, y: 0 };
    this.sendOffset();
    const cursor = screen.getCursorScreenPoint();
    this.dragOffset = { x: cursor.x - this.iconPos.x, y: cursor.y - this.iconPos.y };
    this.dragStart = cursor;
    this.dragDistance = 0;
    if (this.dragTimer) clearInterval(this.dragTimer);
    this.dragTimer = setInterval(() => this.dragTick(), 16);
  };

  private dragTick(): void {
    if (!this.dragOffset || !this.iconWin) return;
    const cursor = screen.getCursorScreenPoint();
    if (this.dragStart) {
      this.dragDistance = Math.max(
        this.dragDistance,
        Math.abs(cursor.x - this.dragStart.x) + Math.abs(cursor.y - this.dragStart.y)
      );
    }
    const display = screen.getDisplayMatching({ x: cursor.x, y: cursor.y, width: 1, height: 1 });
    const next = clampIcon(cursor.x - this.dragOffset.x, cursor.y - this.dragOffset.y, display.workArea);
    this.iconPos = next;
    if (this.options.dockSurface) this.options.dockSurface.move(next.x, next.y);
    else this.iconWin.setPosition(next.x, next.y);
  }

  private readonly handlePointerUp = (event: Electron.IpcMainEvent): void => {
    if (!this.fromIcon(event)) return;
    if (this.dragTimer) clearInterval(this.dragTimer);
    this.dragTimer = null;
    this.dragOffset = null;
    const moved = this.dragDistance >= 5;
    this.dragStart = null;
    if (!moved) {
      this.activate();
      return;
    }
    const display = screen.getDisplayMatching({
      x: this.iconPos.x,
      y: this.iconPos.y,
      width: ICON_SIZE,
      height: ICON_SIZE
    });
    const placement = snapIcon(this.iconPos.x, this.iconPos.y, display.workArea, ICON_SIZE, 30, this.options.iconPeek?.() !== false);
    this.iconPos = { x: placement.x, y: placement.y };
    this.iconEdge = placement.edge;
    this.offsets = { x: placement.offsetX, y: placement.offsetY };
    if (this.options.dockSurface) this.options.dockSurface.move(placement.x, placement.y);
    else this.iconWin?.setPosition(placement.x, placement.y);
    this.sendOffset();
    this.options.saveIconPosition?.(this.iconPos);
  };

  private restore(): void {
    if (!this.docked) return;
    const win = this.options.win;
    this.docked = false;
    if (this.savedBounds) win.setBounds(this.savedBounds);
    win.setOpacity(0);
    if (win.isMinimized()) win.restore();
    win.show();
    win.moveTop();
    win.focus();
    this.fadeWindow(0, 1, 170, () => undefined);
    this.options.onDockChange?.(false);
    this.offsets = this.idleOffsets();
    if (this.iconVisible()) void this.ensureIcon();
  }

  private closeIcon(): void {
    if (this.options.dockSurface) this.options.dockSurface.hide();
    if (this.iconWin && !this.iconWin.isDestroyed()) this.iconWin.destroy();
    this.iconWin = null;
  }

  private iconHtml(): string {
    const face = this.options.iconDataUrl
      ? `<img class="app-icon" src="${this.options.iconDataUrl}" alt="">`
      : '拾';
    const html = `<!doctype html><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;background:transparent;overflow:hidden;user-select:none}
      #s{width:${ICON_SIZE}px;height:${ICON_SIZE}px;display:grid;place-items:center;
        transform:translate(var(--ox,0px),var(--oy,0px))}
      #b{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;
        background:${this.options.iconDataUrl ? 'transparent' : 'linear-gradient(145deg,#3568ff,#7c5cff)'};color:#fff;
        font:700 17px/1 'Microsoft YaHei',sans-serif;
        box-shadow:0 4px 12px rgba(0,0,0,.22);transition:transform .12s ease}
      #b:hover{transform:scale(1.08)}
      #b .app-icon{width:32px;height:32px;border-radius:9px;display:block;object-fit:contain}
      </style><div id="s"><div id="b">${face}</div></div>
      <script>
        const { ipcRenderer } = require('electron');
        const s = document.getElementById('s');
        const b = document.getElementById('b');
        ipcRenderer.on('edge-dock:offset', (_event, offset) => {
          s.style.setProperty('--ox', offset.x + 'px');
          s.style.setProperty('--oy', offset.y + 'px');
        });
        b.addEventListener('mouseenter', () => ipcRenderer.send('edge-dock:hover'));
        b.addEventListener('mouseleave', () => ipcRenderer.send('edge-dock:leave'));
        b.addEventListener('contextmenu', (event) => {
          event.preventDefault();
          ipcRenderer.send('edge-dock:context-menu');
        });
        b.addEventListener('mousedown', (event) => {
          event.preventDefault();
          ipcRenderer.send('edge-dock:pointer-down', { x: event.screenX, y: event.screenY });
        });
        window.addEventListener('mouseup', () => ipcRenderer.send('edge-dock:pointer-up'));
      </script>`;
    return 'data:text/html;charset=utf-8,' + encodeURIComponent(html);
  }

  dispose(): void {
    active = null;
    this.options.win.removeListener('show', this.onShow);
    ipcMain.removeListener('edge-dock:restore', this.handleRestore);
    ipcMain.removeListener('edge-dock:hover', this.handleHoverOpacity);
    ipcMain.removeListener('edge-dock:leave', this.handleLeaveOpacity);
    ipcMain.removeListener('edge-dock:pointer-down', this.handlePointerDown);
    ipcMain.removeListener('edge-dock:context-menu', this.handleContextMenu);
    ipcMain.removeListener('edge-dock:pointer-up', this.handlePointerUp);
    if (this.moveTimer) clearTimeout(this.moveTimer);
    if (this.dragTimer) clearInterval(this.dragTimer);
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    if (this.clickTimer) clearTimeout(this.clickTimer);
    this.closeIcon();
  }
}
