/**
 * 便签图片资源：主进程落盘到 userData/memo-assets，再通过 shizi-memo:// 只读暴露。
 * 只接受 base64 数据并嗅探文件头，调用方无法指定路径或扩展名。
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, protocol } from 'electron';
import type { MemoImageResult } from '../shared/types';

export const MEMO_SCHEME = 'shizi-memo';
export const MEMO_ASSET_HOST = 'asset';
export const MAX_MEMO_IMAGE_BYTES = 15 * 1024 * 1024;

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
  '.svg': 'image/svg+xml'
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
  return path.join(app.getPath('userData'), 'memo-assets');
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

function decodeBase64(data: string): Buffer {
  const raw = data.replace(/^data:[^;,]+;base64,/i, '').trim();
  if (!raw || !/^[A-Za-z0-9+/=\s]+$/.test(raw)) throw new Error('图片数据格式不正确');
  const estimated = Math.ceil((raw.length * 3) / 4);
  if (estimated > MAX_MEMO_IMAGE_BYTES + 1024) {
    throw new Error('图片超过 15MB，无法保存');
  }
  const buffer = Buffer.from(raw, 'base64');
  if (!buffer.length) throw new Error('图片数据为空');
  if (buffer.length > MAX_MEMO_IMAGE_BYTES) throw new Error('图片超过 15MB，无法保存');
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
