import fs from 'node:fs';
import path from 'node:path';
import { storageCategoryPath } from './storageLocations';

/**
 * 按需下载的运行时二进制（yt-dlp / ffmpeg / onnxruntime）存放目录。
 * 默认在数据目录的 runtime/tools 下；用户可在设置里把 runtime 分类迁到其他磁盘。
 */
export function toolsDir(): string {
  const dir = path.join(storageCategoryPath('runtime'), 'tools');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // 交给调用方报错
  }
  return dir;
}
