import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shizi-memo-assets-'));
const handlers: Array<(request: Request) => Promise<Response>> = [];

vi.mock('electron', () => ({
  app: { getPath: () => dataDir },
  protocol: {
    registerSchemesAsPrivileged: vi.fn(),
    handle: vi.fn((_scheme: string, handler: (request: Request) => Promise<Response>) => {
      handlers.push(handler);
    })
  }
}));

import {
  detectMemoImageType,
  installMemoProtocol,
  MAX_MEMO_IMAGE_BYTES,
  resolveMemoAssetPath,
  saveMemoImage
} from './memoAssets';

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('便签图片资源', () => {
  it('按文件头识别允许的图片格式', () => {
    expect(detectMemoImageType(Buffer.from(PNG_BASE64, 'base64'))?.ext).toBe('png');
    expect(detectMemoImageType(Buffer.from([0xff, 0xd8, 0xff, 0x00]))?.ext).toBe('jpg');
    expect(detectMemoImageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))?.ext).toBe('svg');
    expect(detectMemoImageType(Buffer.from('plain text'))).toBeNull();
  });

  it('只允许 memo-assets 目录内的单层文件名', () => {
    const base = path.join(dataDir, 'memo-assets');
    expect(resolveMemoAssetPath(base, '/abc.png')).toBe(path.join(base, 'abc.png'));
    expect(resolveMemoAssetPath(base, '/../secret.txt')).toBeNull();
    expect(resolveMemoAssetPath(base, '/%2e%2e%2fsecret.txt')).toBeNull();
    expect(resolveMemoAssetPath(base, '/sub/abc.png')).toBeNull();
    expect(resolveMemoAssetPath(base, '/.hidden.png')).toBeNull();
  });

  it('保存图片返回 shizi-memo 地址并真正写盘', () => {
    const saved = saveMemoImage('data:image/png;base64,' + PNG_BASE64);
    expect(saved.url).toMatch(/^shizi-memo:\/\/asset\/[0-9a-f-]{36}\.png$/);
    const fileName = decodeURIComponent(saved.url.split('/').pop() || '');
    expect(fs.existsSync(path.join(dataDir, 'memo-assets', fileName))).toBe(true);
  });

  it('拒绝非图片数据与超过 15MB 的数据', () => {
    expect(() => saveMemoImage(Buffer.from('not an image').toString('base64'))).toThrow('不支持的图片格式');
    const tooLarge = 'A'.repeat(Math.ceil((MAX_MEMO_IMAGE_BYTES * 4) / 3) + 4096);
    expect(() => saveMemoImage(tooLarge)).toThrow('15MB');
  });

  it('协议只读取 memo-assets，拒绝越界与错误 host', async () => {
    installMemoProtocol();
    const handler = handlers[0];
    const saved = saveMemoImage(PNG_BASE64);
    const response = await handler(new Request(saved.url));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const traversal = await handler(new Request('shizi-memo://asset/%2e%2e%2fsecret.txt'));
    expect(traversal.status).toBe(403);

    const wrongHost = await handler(new Request('shizi-memo://other/abc.png'));
    expect(wrongHost.status).toBe(404);
  });
});
