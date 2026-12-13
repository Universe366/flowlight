import { afterEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { createRequire } from 'node:module';
import { sendFolderZip, zipFileName } from './transferZip';

const require = createRequire(import.meta.url);
// 只测试里用（运行时依赖 onnxruntime-node 自带），生产代码是自写的 store 模式 zip。
const AdmZip = require('adm-zip') as new (buffer: Buffer) => {
  getEntries(): Array<{ entryName: string; isDirectory: boolean; getData(): Buffer }>;
};

const dirs: string[] = [];

async function makeFolder(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shizi-zip-'));
  dirs.push(root);
  await fs.mkdir(path.join(root, 'sub'), { recursive: true });
  await fs.mkdir(path.join(root, 'empty'), { recursive: true });
  await fs.writeFile(path.join(root, 'a.txt'), 'hello zip', 'utf8');
  await fs.writeFile(path.join(root, 'sub', 'b.txt'), 'nested', 'utf8');
  return root;
}

async function zipOf(folder: string): Promise<Buffer> {
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on('data', (chunk: Buffer) => chunks.push(chunk));
  await sendFolderZip(folder, output);
  output.end();
  await new Promise<void>((resolve) => output.on('end', resolve));
  return Buffer.concat(chunks);
}

describe('transferZip', () => {
  afterEach(async () => {
    for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
  });

  it('把文件夹打成可解压的 zip，保留子目录与空目录', async () => {
    const folder = await makeFolder();
    const buffer = await zipOf(folder);
    expect(buffer.subarray(0, 4).toString('hex')).toBe('504b0304');
    const zip = new AdmZip(buffer);
    const names = zip.getEntries().map((entry) => entry.entryName).sort();
    expect(names).toEqual(['a.txt', 'empty/', 'sub/', 'sub/b.txt']);
    const file = zip.getEntries().find((entry) => entry.entryName === 'sub/b.txt');
    expect(file?.getData().toString('utf8')).toBe('nested');
  });

  it('给压缩包文件名补 .zip', () => {
    expect(zipFileName('资料')).toBe('资料.zip');
    expect(zipFileName('a.zip')).toBe('a.zip');
    expect(zipFileName('a/b')).toBe('a_b.zip');
  });
});
