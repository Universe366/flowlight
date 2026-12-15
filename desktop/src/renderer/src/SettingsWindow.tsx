import { SettingsPage } from './SettingsPage';

/** 独立设置窗口的根组件：关闭/跳字幕面板都交给主进程处理。 */
export function SettingsWindow() {
  return (
    <SettingsPage
      standalone
      onClose={() => {
        void window.bsub.closeSettingsWindow?.();
      }}
      onOpenSubtitles={() => {
        void window.bsub.openSubtitlesFromSettings?.();
      }}
    />
  );
}
