import { loadSettings } from './settings';
import { addTransferPaths } from './transferHub';

/** 下载完成后的可选联动：默认加入中转站，设置里可关闭。失败只记日志，不影响下载。 */
export function maybeAddDownloadToTransfer(savedPath: string): void {
  const target = String(savedPath || '').trim();
  if (!target) return;
  try {
    if (loadSettings().general.downloadToTransfer === false) return;
  } catch {
    return;
  }
  void addTransferPaths([target]).catch((error) => {
    console.warn('[download] 自动加入中转站失败:', (error as Error)?.message || String(error));
  });
}
