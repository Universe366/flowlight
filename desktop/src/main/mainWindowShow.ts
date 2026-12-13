/** 主窗口按需显示：随身模式下主窗口可能还没加载，调用方只需要“打开并执行动作”。 */
type MainWindowTask = () => void;

let shower: ((task?: MainWindowTask) => void) | null = null;

export function setMainWindowShower(fn: ((task?: MainWindowTask) => void) | null): void {
  shower = fn;
}

export function showMainWindow(task?: MainWindowTask): void {
  shower?.(task);
}
