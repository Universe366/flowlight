/** 主窗口按需显示：随身模式下主窗口可能还没加载，调用方只需要“打开并执行动作”。 */
type MainWindowTask = () => void;

let shower: ((task?: MainWindowTask) => void) | null = null;
let messenger: ((channel: string, payload?: unknown) => void) | null = null;

export function setMainWindowShower(fn: ((task?: MainWindowTask) => void) | null): void {
  shower = fn;
}

export function setMainWindowMessenger(fn: ((channel: string, payload?: unknown) => void) | null): void {
  messenger = fn;
}

export function showMainWindow(task?: MainWindowTask): void {
  shower?.(task);
}

/** 打开主窗口（必要时先加载），渲染层就绪后再把事件发给它，用于带上下文跳转。 */
export function showMainWindowWithEvent(channel: string, payload?: unknown): void {
  showMainWindow(() => messenger?.(channel, payload));
}
