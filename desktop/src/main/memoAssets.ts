/**
 * 便签图片资源：主进程落盘到 userData/memo-assets，再通过 shizi-memo:// 只读暴露。
 * 只接受 base64 数据并嗅探文件头，调用方无法指定路径或扩展名。
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { protocol } from 'electron';
import type { MemoFileResult, MemoImageResult } from '../shared/types';
import { storageCategoryPath } from './storageLocations';

export const MEMO_SCHEME = 'shizi-memo';
export const MEMO_ASSET_HOST = 'asset';
export const MAX_MEMO_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_MEMO_FILE_BYTES = 25 * 1024 * 1024;

const IMAGE_TYPES = {
  png: { ext: 'png', mime: 'image/png' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  gif: { ext: 'gif', mime: 'image/gif' },
  webp: { ext: 'webp', mime: 'image/webp' },
  bmp: { ext: 'bmp', mime: 'image/bmp' },
  avif: { ext: 'avif', mime: 'image/avif' },
  svg: { ext: 'svg', mime: 'image/svg+xml' }
} as const;

export type MemoImageType = (typeof IMAGE_TYPES)[keyof typeof IMAGE_TYPES];

const EXT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.json': 'application/json',
  '.zip': 'application/zip',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

function startsWith(buffer: Buffer, bytes: number[], offset = 0): boolean {
  if (buffer.length < offset + bytes.length) return false;
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

/** 只认文件头，不信任调用方给的扩展名。 */
export function detectMemoImageType(buffer: Buffer): MemoImageType | null {
  if (!buffer.length) return null;
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return IMAGE_TYPES.png;
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return IMAGE_TYPES.jpeg;
  if (buffer.subarray(0, 6).toString('latin1') === 'GIF87a' || buffer.subarray(0, 6).toString('latin1') === 'GIF89a') {
    return IMAGE_TYPES.gif;
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return IMAGE_TYPES.webp;
  }
  if (buffer.subarray(0, 2).toString('latin1') === 'BM') return IMAGE_TYPES.bmp;
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('latin1');
    if (brand === 'avif' || brand === 'avis') return IMAGE_TYPES.avif;
  }
  // SVG 是文本：允许 XML 声明/注释/DOCTYPE 在 <svg> 之前。
  const head = buffer.subarray(0, 4096).toString('utf8').replace(/^\uFEFF/, '');
  if (/^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(head)) {
    return IMAGE_TYPES.svg;
  }
  return null;
}

export function memoAssetsDir(): string {
  return storageCategoryPath('media');
}

export function memoAssetUrl(fileName: string): string {
  return `${MEMO_SCHEME}://${MEMO_ASSET_HOST}/${encodeURIComponent(fileName)}`;
}

/**
 * 把请求路径限制在 memo-assets 目录内：只接受单层文件名，拒绝 /、\\、.. 与空名。
 * 返回 null 表示非法路径（调用方统一按 403/404 处理）。
 */
export function resolveMemoAssetPath(baseDir: string, requestPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  const name = decoded.replace(/^\/+/, '');
  if (!name || name === '.' || name === '..' || name.includes('\0')) return null;
  if (/[\\/]/.test(name) || name.startsWith('.')) return null;
  const base = path.resolve(baseDir);
  const target = path.resolve(base, name);
  if (!target.startsWith(base + path.sep)) return null;
  return target;
}

function decodeBase64(
  data: string,
  maxBytes = MAX_MEMO_IMAGE_BYTES,
  tooLarge = '图片超过 15MB，无法保存'
): Buffer {
  const raw = data.replace(/^data:[^;,]+;base64,/i, '').trim();
  if (!raw) throw new Error('文件数据为空');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(raw)) throw new Error('文件数据格式不正确');
  const estimated = Math.ceil((raw.length * 3) / 4);
  if (estimated > maxBytes + 1024) {
    throw new Error(tooLarge);
  }
  const buffer = Buffer.from(raw, 'base64');
  if (!buffer.length) throw new Error('文件数据为空');
  if (buffer.length > maxBytes) throw new Error(tooLarge);
  return buffer;
}

/** 校验、嗅探并落盘；文件名为随机 UUID，避免覆盖与路径注入。 */
export function saveMemoImage(base64: string): MemoImageResult {
  const buffer = decodeBase64(base64);
  const type = detectMemoImageType(buffer);
  if (!type) throw new Error('不支持的图片格式，仅支持 PNG/JPEG/GIF/WebP/BMP/AVIF/SVG');
  const dir = memoAssetsDir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${randomUUID()}.${type.ext}`;
  fs.writeFileSync(path.join(dir, fileName), buffer, { flag: 'wx' });
  return { url: memoAssetUrl(fileName) };
}

/** 从用户选择的本地图片路径直接读取并落盘（避免 renderer 把大图转成 base64）。 */
export function saveMemoImageFromPath(filePath: string): MemoImageResult {
  const target = path.resolve(String(filePath || ''));
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error('只能选择本地文件');
  if (stat.size > MAX_MEMO_IMAGE_BYTES) throw new Error('图片超过 15MB，无法保存');
  const buffer = fs.readFileSync(target);
  const type = detectMemoImageType(buffer);
  if (!type) throw new Error('不支持的图片格式，仅支持 PNG/JPEG/GIF/WebP/BMP/AVIF/SVG');
  const dir = memoAssetsDir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${randomUUID()}.${type.ext}`;
  fs.writeFileSync(path.join(dir, fileName), buffer, { flag: 'wx' });
  return { url: memoAssetUrl(fileName) };
}

/** 附件展示名：只保留文件名本身，去掉路径分隔符、控制字符与方括号（避免破坏 Markdown 链接）。 */
export function sanitizeMemoFileName(name: string): string {
  const base = String(name || '')
    .replace(/[\\/]/g, '/')
    .split('/')
    .pop() || '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[[\]]/g, '')
    .trim()
    .slice(0, 120);
  return cleaned || '附件';
}

/** 保存任意附件；只接受 base64，文件类型由展示名的扩展名决定并限制为短字母数字。 */
export function saveMemoFile(base64: string, name: string): MemoFileResult {
  const buffer = decodeBase64(base64, MAX_MEMO_FILE_BYTES, '文件超过 25MB，无法保存');
  const displayName = sanitizeMemoFileName(name);
  const rawExt = path.extname(displayName).replace(/^\./, '').toLowerCase();
  const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : 'bin';
  const dir = memoAssetsDir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, fileName), buffer, { flag: 'wx' });
  return { url: memoAssetUrl(fileName), name: displayName, size: buffer.length };
}

/** 从用户选择的本地附件路径直接落盘（避免 renderer 把大文件转成 base64）。 */
export function saveMemoFileFromPath(filePath: string, name: string): MemoFileResult {
  const target = path.resolve(String(filePath || ''));
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error('只能选择本地文件');
  if (stat.size > MAX_MEMO_FILE_BYTES) throw new Error('文件超过 25MB，无法保存');
  const displayName = sanitizeMemoFileName(name || path.basename(target));
  const rawExt = path.extname(displayName).replace(/^\./, '').toLowerCase();
  const ext = /^[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : 'bin';
  const dir = memoAssetsDir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(dir, fileName), fs.readFileSync(target), { flag: 'wx' });
  return { url: memoAssetUrl(fileName), name: displayName, size: stat.size };
}

/** 把 shizi-memo://asset/<file> 解析回磁盘路径；非法 URL 返回 null。 */
export function memoAssetPathFromUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== `${MEMO_SCHEME}:` || url.hostname !== MEMO_ASSET_HOST) return null;
    return resolveMemoAssetPath(memoAssetsDir(), url.pathname);
  } catch {
    return null;
  }
}

/** 这些扩展名双击会直接执行代码；附件可以保存，但不允许从笔记里一键拉起。 */
const BLOCKED_OPEN_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.msp', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse',
  '.wsf', '.wsh', '.scr', '.lnk', '.reg', '.hta', '.jar', '.pif', '.cpl', '.msc', '.gadget'
]);

export function isBlockedMemoOpenTarget(filePath: string): boolean {
  return BLOCKED_OPEN_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/** 必须在 app ready 之前调用。 */
export function installMemoScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEMO_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ]);
}

/** app ready 之后调用：shizi-memo://asset/<uuid>.<ext> -> userData/memo-assets/<file>。 */
export function installMemoProtocol(): void {
  protocol.handle(MEMO_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== MEMO_ASSET_HOST) {
        return new Response('not found', { status: 404 });
      }
      const target = resolveMemoAssetPath(memoAssetsDir(), url.pathname);
      if (!target) return new Response('forbidden', { status: 403 });
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return new Response('not found', { status: 404 });
      }
      const body = fs.readFileSync(target);
      const mime = EXT_MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
      return new Response(body, {
        status: 200,
        headers: {
          'content-type': mime,
          'cache-control': 'private, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff'
        }
      });
    } catch {
      return new Response('bad request', { status: 400 });
    }
  });
}
