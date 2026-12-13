import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

/**
 * 按需下载的运行时二进制（yt-dlp / ffmpeg / onnxruntime）存放目录。
 * 安装目录可写就放安装目录（绿色版便携），否则回退用户数据目录。
 */
export function toolsDir(): string {
  const portable = path.join(path.dirname(app.getPath('exe')), 'tools');
  const userData = path.join(app.getPath('userData'), 'tools');
  // 用户把数据目录迁到非系统盘后，运行时二进制也跟随数据目录，不再堆在安装目录/C 盘。
  let customDataDir = false;
  try {
    const pointer = path.join(app.getPath('appData'), 'shizi-location.txt');
    const target = fs.readFileSync(pointer, 'utf8').trim();
    customDataDir = Boolean(target && path.resolve(target) === path.resolve(app.getPath('userData')));
  } catch {
    customDataDir = false;
  }
  // 开发/测试优先用户目录，避免把下载的运行时写进 electron/dist 被一起打包。
  const candidates = app.isPackaged && !customDataDir ? [portable, userData] : [userData, portable];
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // 试下一个
    }
  }
  return candidates[candidates.length - 1];
}
