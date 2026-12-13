import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import type { Writable } from 'node:stream';

/**
 * 极简 ZIP（store 模式）：
 * 手机端点「打包下载」时边读边写，不把整个文件夹读进内存，也不依赖系统压缩工具。
 * 只支持 <4GB 的普通文件夹；不支持符号链接（会跳过）和 ZIP64。
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32Update(crc: number, buffer: Buffer): number {
  let value = crc ^ 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    value = CRC_TABLE[(value ^ buffer[index]) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function dosTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

interface ZipFileEntry {
  abs: string;
  rel: string;
  size: number;
  mtime: Date;
}

interface CentralRecord {
  name: Buffer;
  crc: number;
  size: number;
  offset: number;
  time: number;
  date: number;
  isDir: boolean;
}

async function collectFiles(root: string): Promise<{ files: ZipFileEntry[]; dirs: string[] }> {
  const files: ZipFileEntry[] = [];
  const dirs: string[] = [];
  async function walk(dir: string, prefix: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const rel = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        dirs.push(rel);
        await walk(abs, rel);
      } else if (entry.isFile()) {
        const info = await fs.stat(abs);
        files.push({ abs, rel, size: info.size, mtime: info.mtime });
      }
    }
  }
  await walk(root, '');
  files.sort((left, right) => left.rel.localeCompare(right.rel, 'zh-CN'));
  dirs.sort((left, right) => left.localeCompare(right, 'zh-CN'));
  return { files, dirs };
}

function writeChunk(output: Writable, chunk: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    if (output.destroyed) {
      reject(new Error('连接已断开'));
      return;
    }
    const ok = output.write(chunk, (error) => (error ? reject(error) : undefined));
    if (ok) resolve();
    else output.once('drain', resolve);
  });
}

export async function sendFolderZip(
  folderPath: string,
  output: Writable
): Promise<void> {
  const { files, dirs } = await collectFiles(folderPath);
  const totalBytes = files.reduce((sum, item) => sum + item.size, 0);
  if (totalBytes > 4 * 1024 * 1024 * 1024) {
    throw new Error('文件夹太大（超过 4 GB），请先在电脑上压缩');
  }
  const central: CentralRecord[] = [];
  let offset = 0;
  const now = new Date();

  const writeEntryHeader = async (
    name: Buffer,
    size: number,
    crc: number,
    time: number,
    date: number
  ): Promise<void> => {
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800 | 0x0008, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(size, 18);
    header.writeUInt32LE(size, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28);
    await writeChunk(output, header);
    await writeChunk(output, name);
  };

  const writeDescriptor = async (crc: number, size: number): Promise<void> => {
    const descriptor = Buffer.alloc(16);
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptor.writeUInt32LE(crc, 4);
    descriptor.writeUInt32LE(size, 8);
    descriptor.writeUInt32LE(size, 12);
    await writeChunk(output, descriptor);
  };

  // 目录项（保留空目录）
  for (const dir of dirs) {
    const name = Buffer.from(dir.replace(/\\/g, '/') + '/', 'utf8');
    const stamp = dosTime(now);
    await writeEntryHeader(name, 0, 0, stamp.time, stamp.date);
    central.push({ name, crc: 0, size: 0, offset, time: stamp.time, date: stamp.date, isDir: true });
    offset += 30 + name.length;
  }

  for (const entry of files) {
    const name = Buffer.from(entry.rel.replace(/\\/g, '/'), 'utf8');
    const stamp = dosTime(entry.mtime);
    await writeEntryHeader(name, 0, 0, stamp.time, stamp.date);
    const localOffset = offset;
    offset += 30 + name.length;
    let crc = 0;
    let size = 0;
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(entry.abs);
      stream.on('data', (chunk: string | Buffer) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        crc = crc32Update(crc, buffer);
        size += buffer.length;
        stream.pause();
        writeChunk(output, buffer)
          .then(() => stream.resume())
          .catch((error) => {
            stream.destroy();
            reject(error);
          });
      });
      stream.on('error', reject);
      stream.on('end', () => resolve());
    });
    await writeDescriptor(crc, size);
    offset += size + 16;
    central.push({
      name,
      crc,
      size,
      offset: localOffset,
      time: stamp.time,
      date: stamp.date,
      isDir: false
    });
  }

  const centralStart = offset;
  for (const record of central) {
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(record.isDir ? 0x0800 : 0x0800 | 0x0008, 8);
    header.writeUInt16LE(0, 10);
    header.writeUInt16LE(record.time, 12);
    header.writeUInt16LE(record.date, 14);
    header.writeUInt32LE(record.crc, 16);
    header.writeUInt32LE(record.size, 20);
    header.writeUInt32LE(record.size, 24);
    header.writeUInt16LE(record.name.length, 28);
    header.writeUInt16LE(0, 30);
    header.writeUInt16LE(0, 32);
    header.writeUInt16LE(0, 34);
    header.writeUInt16LE(0, 36);
    header.writeUInt32LE(record.isDir ? 0x10 : 0, 38);
    header.writeUInt32LE(record.offset, 42);
    await writeChunk(output, header);
    await writeChunk(output, record.name);
    offset += 46 + record.name.length;
  }
  const centralSize = offset - centralStart;

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralStart, 16);
  end.writeUInt16LE(0, 20);
  await writeChunk(output, end);
}

export function zipFileName(name: string): string {
  const base = String(name || 'transfer').replace(/[\\/:*?"<>|]/g, '_');
  return base.toLowerCase().endsWith('.zip') ? base : base + '.zip';
}
