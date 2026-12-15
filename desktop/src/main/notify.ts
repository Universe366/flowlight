import { Notification } from 'electron';

export interface SystemNotificationInput {
  title: string;
  body: string;
  silent?: boolean;
  onClick?: () => void;
}

/**
 * 统一系统通知入口：任务提醒、专注结束、下载完成、长任务结束、听写与退出后提醒共用。
 * 不支持通知的环境静默跳过；通知失败不影响主流程。
 */
export function showSystemNotification(input: SystemNotificationInput): boolean {
  if (!Notification.isSupported()) return false;
  try {
    const notification = new Notification({
      title: input.title,
      body: String(input.body || '').slice(0, 180),
      silent: input.silent === true
    });
    if (input.onClick) notification.on('click', input.onClick);
    notification.show();
    return true;
  } catch (error) {
    console.warn('[notify] 系统通知失败:', (error as Error).message);
    return false;
  }
}
