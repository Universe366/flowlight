import { BrowserWindow, app, clipboard, dialog, nativeImage, nativeTheme, shell } from 'electron';
import { storageCategoryPath } from './storageLocations';
import type { WebContents } from 'electron';
import { createReadStream, createWriteStream, existsSync, readFileSync, promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import type { AddressInfo, Socket } from 'node:net';
import type {
  TransferAddResult,
  TransferAddSkip,
  TransferBrowseEntry,
  TransferBrowseResult,
  TransferConfig,
  TransferCopyTarget,
  TransferItem,
  TransferKind,
  TransferProgress,
  TransferRoot,
  TransferShareState,
  TransferStartResult,
  TransferUsage
} from '../shared/transfer';
import { sendFolderZip, zipFileName } from './transferZip';

/**
 * 文件中转站（主进程）。
 *
 * 独立窗口 + 本机暂存目录 + 可选的局域网 HTTP 服务。
 * 窗口、索引、复制、删除都从这里走；IPC 在 ./ipc/transfer.ts。
 */

/* ---------------- 常量与工具 ---------------- */

const INDEX_VERSION = 2;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;
const MAX_THUMBS = 80;
const PREVIEW_MAX_SIDE = 1280;
/** 列表一次最多带这么多张预览图，避免几十张图把 IPC 消息撑到十几 MB。 */
const PREVIEW_ITEM_LIMIT = 40;
const THUMB_SIDE = 320;
const YIELD_EVERY = 6;
const BROWSE_PAGE_SIZE = 500;
const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 16;
const SHARE_TTL = 24 * 60 * 60 * 1000;
const DEFAULT_AUTO_CLEAN_DAYS = 30;
const execFileAsync = promisify(execFile);

const IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.jfif',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.avif',
  '.svg'
]);
const ILLEGAL_NAME_CHARS = '<>:"/\\|?*';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.zip': 'application/zip',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.srt': 'text/plain; charset=utf-8',
  '.ass': 'text/plain; charset=utf-8'
};

function messageOf(error: unknown): string {
  const err = error as NodeJS.ErrnoException | undefined;
  if (!err) return String(error);
  if (err.code === 'EACCES' || err.code === 'EPERM') return '没有权限访问这个位置';
  if (err.code === 'ENOSPC') return '磁盘空间不足';
  if (err.code === 'ENOENT') return '文件或文件夹不存在';
  return err.message || String(error);
}

function yieldToLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/* ---------------- 数据模型 ---------------- */

/** index.json 里的持久化条目：只存可重建的信息，绝对路径由 userData 推出来。 */
interface StoredItem {
  id: string;
  name: string;
  kind: TransferKind;
  size: number;
  createdAt: number;
  originalPath: string;
  favorite?: boolean;
  tags?: string[];
  lastOpenedAt?: number;
  deletedAt?: number;
  order?: number;
  /** 相对 filesRoot 的路径；根条目为空，移入文件夹后才有值。 */
  relativePath?: string;
}

let items: StoredItem[] | null = null;
let loadPromise: Promise<StoredItem[]> | null = null;
let writeQueue: Promise<void> = Promise.resolve();
let transferWindow: BrowserWindow | null = null;
let config: TransferConfig | null = null;
let autoCleanRan = false;
const cancelledBatches = new Set<string>();

function transferRoot(): string {
  return storageCategoryPath('transfer');
}

const STORAGE_POINTER = 'storage.txt';
let storageDirCache: string | null = null;

/** 同步读取自定义副本目录，保证 filesRoot() 在所有代码路径都可用。 */
function customStorageDir(): string {
  if (storageDirCache !== null) return storageDirCache;
  try {
    const raw = readFileSync(path.join(transferRoot(), STORAGE_POINTER), 'utf8').trim();
    if (raw && path.isAbsolute(raw) && existsSync(raw)) {
      storageDirCache = path.resolve(raw);
      return storageDirCache;
    }
  } catch {
    // 没配置或文件损坏时回退默认目录
  }
  storageDirCache = '';
  return '';
}

function filesRoot(): string {
  const custom = customStorageDir();
  if (custom) return path.join(custom, 'files');
  return path.join(transferRoot(), 'files');
}

/** 供备份/迁移读取：中转站副本当前实际所在目录。 */
export function transferFilesDir(): string {
  return filesRoot();
}

function indexPath(): string {
  return path.join(transferRoot(), 'index.json');
}

function storedPathOf(record: StoredItem): string {
  // index.json 可能被手工改过：id / name 一律按文件名处理，避免路径穿越。
  if (record.relativePath) {
    const relative = path.normalize(record.relativePath);
    if (!path.isAbsolute(relative) && !relative.startsWith('..')) {
      return path.join(filesRoot(), relative);
    }
  }
  return path.join(filesRoot(), path.basename(record.id), path.basename(record.name));
}

function isStoredItem(value: unknown): value is StoredItem {
  const item = value as Partial<StoredItem> | null;
  return Boolean(
    item &&
      typeof item.id === 'string' &&
      item.id.length > 0 &&
      typeof item.name === 'string' &&
      item.name.length > 0 &&
      (item.kind === 'file' || item.kind === 'folder') &&
      typeof item.size === 'number' &&
      typeof item.createdAt === 'number'
  );
}

async function loadIndexFile(): Promise<StoredItem[]> {
  const file = indexPath();
  let raw: string;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('[transfer] 读取索引失败:', messageOf(error));
    }
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as { version?: number; items?: unknown };
    const list = Array.isArray(parsed.items) ? parsed.items : [];
    return list.filter(isStoredItem).map((item) => ({
      id: item.id,
      name: item.name,
      kind: item.kind,
      size: Math.max(0, Math.round(item.size)),
      createdAt: item.createdAt,
      originalPath: typeof item.originalPath === 'string' ? item.originalPath : '',
      ...(typeof item.favorite === 'boolean' ? { favorite: item.favorite } : {}),
      ...(Array.isArray(item.tags) ? { tags: normalizeTags(item.tags) } : {}),
      ...(typeof item.lastOpenedAt === 'number' && item.lastOpenedAt > 0
        ? { lastOpenedAt: item.lastOpenedAt }
        : {}),
        ...(typeof item.deletedAt === 'number' && item.deletedAt > 0
          ? { deletedAt: item.deletedAt }
          : {}),
        ...(typeof item.order === 'number' && Number.isFinite(item.order)
          ? { order: item.order }
          : {}),
        ...(typeof item.relativePath === 'string' && item.relativePath
          ? { relativePath: item.relativePath }
          : {})
    }));
  } catch (error) {
    // 索引坏了先留一份备份，别把用户已复制的文件变成孤儿。
    console.warn('[transfer] 索引解析失败:', messageOf(error));
    try {
      await fs.rename(file, path.join(transferRoot(), 'index.corrupt-' + Date.now() + '.json'));
    } catch {
      // ignore
    }
    return [];
  }
}

async function ensureItems(): Promise<StoredItem[]> {
  if (items) return items;
  if (!loadPromise) loadPromise = loadIndexFile();
  items = await loadPromise;
  return items;
}

async function persistIndex(): Promise<void> {
  const file = indexPath();
  const data = JSON.stringify({ version: INDEX_VERSION, items: items || [] }, null, 2);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, data, 'utf8');
  await fs.rename(tmp, file);
}

/** 串行写盘，避免两次复制互相覆盖索引。 */
function scheduleIndexWrite(): Promise<void> {
  writeQueue = writeQueue.then(() =>
    persistIndex().catch((error) => console.warn('[transfer] 保存索引失败:', messageOf(error)))
  );
  return writeQueue;
}

function safeName(raw: string): string {
  const base = path.basename(String(raw || '').trim());
  let out = '';
  for (const ch of base) {
    const code = ch.codePointAt(0) || 0;
    out += code < 32 || ILLEGAL_NAME_CHARS.includes(ch) ? '_' : ch;
  }
  out = out.replace(/[. ]+$/, '').trim();
  if (out.length > 120) out = out.slice(0, 120);
  return out || '未命名';
}

function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of raw) {
    const tag = String(value || '').trim().slice(0, MAX_TAG_LENGTH);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

function withPreservedExt(name: string, proposed: string): string {
  const ext = path.extname(name);
  if (!ext) return proposed;
  if (path.extname(proposed)) return proposed;
  return proposed + ext;
}

function extOf(name: string, kind: TransferKind): string {
  if (kind === 'folder') return '';
  return path.extname(name).toLowerCase();
}

function isImageName(name: string, kind: TransferKind): boolean {
  return kind === 'file' && IMAGE_EXTS.has(extOf(name, kind));
}

async function folderSize(dir: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const target = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await folderSize(target);
    else if (entry.isFile()) {
      try {
        total += (await fs.stat(target)).size;
      } catch {
        // ignore
      }
    }
  }
  return total;
}

/* ---------------- 缩略图 ---------------- */

const thumbCache = new Map<string, { thumb?: string; preview?: string }>();

const DIRECT_IMAGE_EXTS = new Set(['.webp', '.gif', '.bmp', '.ico', '.avif', '.svg', '.jfif']);

/** WebP / GIF / AVIF / SVG 等格式交给 Chromium 原生解码，避免 nativeImage 只认 PNG/JPEG。 */
async function directImageDataUrl(file: string, ext: string, maxBytes: number): Promise<string | null> {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    const buffer = await fs.readFile(file);
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
    return 'data:' + mime + ';base64,' + buffer.toString('base64');
  } catch {
    return null;
  }
}

function dataUrlOf(buffer: Buffer): string {
  return 'data:image/jpeg;base64,' + buffer.toString('base64');
}

/** 图片条目生成缩略图/预览图；失败时返回空对象，不影响列表。 */
async function imageMedia(record: StoredItem): Promise<{ thumb?: string; preview?: string }> {
  const cached = thumbCache.get(record.id);
  if (cached) return cached;
  let media: { thumb?: string; preview?: string } = {};
    try {
      const file = storedPathOf(record);
      const ext = extOf(record.name, record.kind);
      if (DIRECT_IMAGE_EXTS.has(ext)) {
        const direct = await directImageDataUrl(file, ext, 12 * 1024 * 1024);
        if (direct) {
          thumbCache.set(record.id, { thumb: direct, preview: direct });
          return { thumb: direct, preview: direct };
        }
      }
      const stat = await fs.stat(file);
    if (stat.size > 30 * 1024 * 1024) {
      // 太大的图解码会明显卡主进程，列表里只留图标。
      return media;
    }
      const image = nativeImage.createFromPath(file);
      if (image.isEmpty()) {
        const direct = await directImageDataUrl(file, ext, 12 * 1024 * 1024);
        if (direct) {
          thumbCache.set(record.id, { thumb: direct, preview: direct });
          return { thumb: direct, preview: direct };
        }
      } else {
      const size = image.getSize();
      const thumb = image.resize({ width: THUMB_SIDE, quality: 'good' });
      const longSide = Math.max(size.width, size.height);
      let preview = image;
      if (longSide > PREVIEW_MAX_SIDE) {
        preview =
          size.width >= size.height
            ? image.resize({ width: PREVIEW_MAX_SIDE, quality: 'good' })
            : image.resize({ height: PREVIEW_MAX_SIDE, quality: 'good' });
      }
      media = { thumb: dataUrlOf(thumb.toJPEG(72)), preview: dataUrlOf(preview.toJPEG(82)) };
    }
  } catch {
    media = {};
  }
  if (thumbCache.size >= MAX_THUMBS) {
    const oldest = thumbCache.keys().next().value;
    if (oldest) thumbCache.delete(oldest);
  }
  thumbCache.set(record.id, media);
  return media;
}

/* ---------------- 条目读写 ---------------- */

function toTransferItem(record: StoredItem): TransferItem {
  const ext = extOf(record.name, record.kind);
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    size: record.size,
    createdAt: record.createdAt,
    originalPath: record.originalPath,
    storedPath: storedPathOf(record),
    ext,
    isImage: isImageName(record.name, record.kind),
    ...(record.favorite ? { favorite: true } : {}),
      ...(record.tags?.length ? { tags: record.tags } : {}),
      ...(record.lastOpenedAt ? { lastOpenedAt: record.lastOpenedAt } : {}),
      ...(record.deletedAt ? { deletedAt: record.deletedAt } : {}),
      ...(typeof record.order === 'number' ? { order: record.order } : {})
  };
}

async function buildTransferItems(list: StoredItem[]): Promise<TransferItem[]> {
  const result: TransferItem[] = [];
  let index = 0;
  let previews = 0;
  for (const record of list) {
    const item = toTransferItem(record);
    if (record.originalPath) {
      try {
        await fs.access(record.originalPath);
        item.sourceExists = true;
      } catch {
        item.sourceExists = false;
      }
    }
    if (item.isImage) {
      const media = await imageMedia(record);
      if (media.thumb) item.thumb = media.thumb;
      if (media.preview && previews < PREVIEW_ITEM_LIMIT) {
        item.preview = media.preview;
        previews += 1;
      }
    }
    result.push(item);
    index += 1;
    if (index % YIELD_EVERY === 0) await yieldToLoop();
  }
  return result;
}

export async function listTransferItems(): Promise<TransferItem[]> {
  await maybeAutoCleanTrash();
  const list = await ensureItems();
    const sorted = list
      .filter((item) => !item.deletedAt && !item.relativePath)
      .sort((a, b) => (b.order ?? b.createdAt) - (a.order ?? a.createdAt));
  return buildTransferItems(sorted);
}

export async function listTransferTrash(): Promise<TransferItem[]> {
  await maybeAutoCleanTrash();
  const list = await ensureItems();
    const sorted = list
      .filter((item) => Boolean(item.deletedAt))
      .sort(
        (a, b) =>
          (b.order ?? b.deletedAt ?? b.createdAt) - (a.order ?? a.deletedAt ?? a.createdAt)
      );
  return buildTransferItems(sorted);
}

/* ---------------- 配置 / 容量 / 回收站 ---------------- */

function configPath(): string {
  return path.join(transferRoot(), 'config.json');
}

async function ensureConfig(): Promise<TransferConfig> {
  if (config) return config;
  try {
    const raw = await fs.readFile(configPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<TransferConfig>;
    const days = Number(parsed.autoCleanDays);
    config = {
      autoCleanDays: Number.isFinite(days)
        ? Math.min(365, Math.max(0, Math.round(days)))
        : DEFAULT_AUTO_CLEAN_DAYS,
      storageDir: customStorageDir()
    };
    } catch {
      config = { autoCleanDays: DEFAULT_AUTO_CLEAN_DAYS, storageDir: customStorageDir() };
    }
    config.storageDir = customStorageDir();
    return config;
}

export async function getTransferConfig(): Promise<TransferConfig> {
  return { ...(await ensureConfig()) };
}

export async function setTransferConfig(rawDays: number): Promise<TransferConfig> {
    const days = Number(rawDays);
    const next: TransferConfig = {
      autoCleanDays: Number.isFinite(days)
        ? Math.min(365, Math.max(0, Math.round(days)))
        : DEFAULT_AUTO_CLEAN_DAYS,
      storageDir: customStorageDir()
    };
  config = next;
  const file = configPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
  await fs.rename(tmp, file);
  await maybeAutoCleanTrash(true);
  return { ...next };
}

function storagePointerPath(): string {
  return path.join(transferRoot(), STORAGE_POINTER);
}

function samePath(left: string, right: string): boolean {
  return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

function isInsidePath(child: string, parent: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export async function pickTransferStorageDir(): Promise<{ canceled: boolean; dir?: string }> {
  const current = customStorageDir() || app.getPath('userData');
  const result = await dialog.showOpenDialog({
    title: '选择中转站文件保存目录',
    defaultPath: current,
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };
  return { canceled: false, dir: path.resolve(result.filePaths[0]) };
}

/**
 * 切换中转站副本目录：先把现有副本复制到新目录，写指针，最后删除旧副本。
 * 传 null / 空字符串表示恢复到 userData/transfer/files。
 */
export async function setTransferStorageDir(rawDir: string | null): Promise<TransferConfig> {
  const currentFiles = filesRoot();
  const currentBase = customStorageDir() || transferRoot();
  const requested = String(rawDir ?? '').trim();
  const targetBase = requested ? path.resolve(requested) : transferRoot();
  const targetFiles = path.join(targetBase, 'files');

  if (!requested) {
    if (!customStorageDir()) return getTransferConfig();
  } else {
    if (!path.isAbsolute(requested)) throw new Error('请选择绝对路径');
    if (samePath(targetBase, currentBase)) return getTransferConfig();
    if (isInsidePath(targetBase, currentBase) || isInsidePath(currentBase, targetBase)) {
      throw new Error('新目录不能和当前目录互为子目录');
    }
    if (isInsidePath(targetBase, transferRoot())) {
      throw new Error('不能把中转站文件放进应用元数据目录');
    }
  }

  await fs.mkdir(targetBase, { recursive: true });
  if (existsSync(targetFiles)) {
    const entries = await fs.readdir(targetFiles);
    if (entries.length) throw new Error('目标目录里的 files 文件夹不是空的，请选择其他目录');
    await fs.rm(targetFiles, { recursive: true, force: true });
  }

  const tempFiles = targetFiles + '.migrating-' + Date.now();
  await fs.rm(tempFiles, { recursive: true, force: true });
  let copied = false;
  try {
    if (existsSync(currentFiles)) {
      await fs.cp(currentFiles, tempFiles, { recursive: true });
      copied = true;
    }
    await fs.mkdir(path.dirname(targetFiles), { recursive: true });
    if (copied) await fs.rename(tempFiles, targetFiles);
    else await fs.mkdir(targetFiles, { recursive: true });
  } catch (error) {
    await fs.rm(tempFiles, { recursive: true, force: true }).catch(() => undefined);
    await fs.rm(targetFiles, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }

  const pointer = storagePointerPath();
  if (requested) {
    await fs.mkdir(path.dirname(pointer), { recursive: true });
    await fs.writeFile(pointer + '.tmp', targetBase + '\n', 'utf8');
    await fs.rename(pointer + '.tmp', pointer);
  } else {
    await fs.rm(pointer, { force: true });
  }
  storageDirCache = requested ? targetBase : '';
  config = { autoCleanDays: (await ensureConfig()).autoCleanDays, storageDir: storageDirCache };
  thumbCache.clear();
  items = null;
  loadPromise = null;
  if (!samePath(currentFiles, targetFiles)) {
    await fs.rm(currentFiles, { recursive: true, force: true }).catch(() => undefined);
  }
  emitTransferChanged();
  return getTransferConfig();
}

/** 按界面顺序重排；ids 从新到旧（列表从上到下）。 */
export async function reorderTransferItems(ids: string[]): Promise<boolean> {
  const list = await ensureItems();
  const clean = Array.from(new Set(ids.map((id) => String(id || '')).filter(Boolean)));
  if (!clean.length) return true;
  const now = Date.now();
  clean.forEach((id, index) => {
    const record = list.find((item) => item.id === id);
    if (record) record.order = now - index;
  });
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

async function purgeRecords(records: StoredItem[]): Promise<void> {
  const list = await ensureItems();
  const folderPaths = records
    .filter((record) => record.kind === 'folder')
    .map((record) => storedPathOf(record) + path.sep);
  const expanded = list.filter(
    (item) =>
      records.some((record) => record.id === item.id) ||
      folderPaths.some((folder) => storedPathOf(item).startsWith(folder))
  );
  const victims = new Set(expanded.map((record) => record.id));
  for (const record of expanded) {
    try {
      const stored = storedPathOf(record);
      await fs.rm(stored, { recursive: true, force: true });
      if (!record.relativePath) {
        await fs.rm(path.join(filesRoot(), record.id), { recursive: true, force: true });
      }
    } catch (error) {
      console.warn('[transfer] 彻底删除失败:', messageOf(error));
    }
    thumbCache.delete(record.id);
  }
  items = list.filter((record) => !victims.has(record.id));
  await scheduleIndexWrite();
  emitTransferChanged();
}

export async function maybeAutoCleanTrash(force = false): Promise<void> {
  if (autoCleanRan && !force) return;
  autoCleanRan = true;
  const { autoCleanDays } = await ensureConfig();
  if (!autoCleanDays) return;
  const cutoff = Date.now() - autoCleanDays * 24 * 60 * 60 * 1000;
  const list = await ensureItems();
  const expired = list.filter((record) => record.deletedAt && record.deletedAt < cutoff);
  if (expired.length) await purgeRecords(expired);
}

export async function transferUsage(): Promise<TransferUsage> {
  const { autoCleanDays } = await ensureConfig();
  const list = await ensureItems();
  let activeCount = 0;
  let activeSize = 0;
  let trashCount = 0;
  let trashSize = 0;
  for (const record of list) {
    if (record.deletedAt) {
      trashCount += 1;
      trashSize += record.size || 0;
    } else {
      activeCount += 1;
      activeSize += record.size || 0;
    }
  }
  return { activeCount, activeSize, trashCount, trashSize, autoCleanDays };
}

export async function restoreTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  if (!record.deletedAt) return true;
  delete record.deletedAt;
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

export async function purgeTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  await purgeRecords([record]);
  return true;
}

export async function clearTransferTrash(): Promise<boolean> {
  const list = await ensureItems();
  const trash = list.filter((record) => Boolean(record.deletedAt));
  if (trash.length) await purgeRecords(trash);
  return true;
}

function findRecord(list: StoredItem[], id: string): StoredItem {
  const target = String(id || '');
  const record = list.find((item) => item.id === target);
  if (!record) throw new Error('这条内容已经不在中转站里了');
  return record;
}

/** 把一批本地路径复制进中转站；单项失败会清理半成品目录。 */
function isBatchCancelled(batchId: string): boolean {
  return cancelledBatches.has(batchId);
}

function throwIfCancelled(batchId: string): void {
  if (isBatchCancelled(batchId)) throw new Error('已取消');
}

async function copyFileWithProgress(
  source: string,
  destination: string,
  batchId: string,
  onBytes: (bytes: number) => void
): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const input = createReadStream(source);
  const output = createWriteStream(destination, { flags: 'wx' });
  let outputError: Error | null = null;
  output.on('error', (error: Error) => {
    outputError = error;
  });
  try {
    for await (const chunk of input) {
      throwIfCancelled(batchId);
      if (outputError) throw outputError;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      await new Promise<void>((resolve, reject) => {
        output.write(buffer, (error) => (error ? reject(error) : resolve()));
      });
      onBytes(buffer.length);
    }
    await new Promise<void>((resolve, reject) => {
      output.once('error', reject);
      output.end(resolve);
    });
  } catch (error) {
    input.destroy();
    output.destroy();
    throw error;
  }
}

async function copyFolderWithProgress(
  source: string,
  destination: string,
  batchId: string,
  onBytes: (bytes: number) => void
): Promise<void> {
  await fs.mkdir(destination, { recursive: true });
  const entries = await fs.readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    throwIfCancelled(batchId);
    const from = path.join(source, entry.name);
    const to = path.join(destination, entry.name);
    if (entry.isDirectory()) await copyFolderWithProgress(from, to, batchId, onBytes);
    else if (entry.isFile()) await copyFileWithProgress(from, to, batchId, onBytes);
  }
}

export async function addTransferPaths(
  paths: string[],
  options: { batchId?: string; allowDuplicate?: boolean } = {}
): Promise<TransferAddResult> {
  const list = await ensureItems();
  const added: StoredItem[] = [];
  const skipped: TransferAddSkip[] = [];
  const failed: TransferAddSkip[] = [];
  const sources = (Array.isArray(paths) ? paths : []).map((item) => String(item || '').trim()).filter(Boolean);
  const batchId = String(options.batchId || crypto.randomUUID());
  const total = sources.length;
  let cancelled = false;
  let lastEmit = 0;
  const active = list.filter((record) => !record.deletedAt);
  const emitProgress = (progress: Omit<TransferProgress, 'batchId'>) => {
    const now = Date.now();
    if (progress.phase === 'copying' && now - lastEmit < 120) return;
    lastEmit = now;
    broadcastTransferProgress({ ...progress, batchId });
  };

  for (let index = 0; index < sources.length; index += 1) {
    if (isBatchCancelled(batchId)) {
      cancelled = true;
      break;
    }
    const source = sources[index];
    const label = path.basename(source) || source;
    let targetDir = '';
    try {
      const root = path.resolve(transferRoot()) + path.sep;
      if (path.resolve(source).startsWith(root)) {
        throw new Error('不能把中转站目录里的内容再放回来');
      }
      const stat = await fs.stat(source);
      const kind: TransferKind = stat.isDirectory() ? 'folder' : 'file';
      if (!stat.isDirectory() && !stat.isFile()) throw new Error('只支持文件和文件夹');
      if (path.parse(path.resolve(source)).root === path.resolve(source)) {
        throw new Error('不能把磁盘根目录整个加入中转站');
      }
      const name = safeName(path.basename(source) || label);
      const duplicate = options.allowDuplicate
        ? undefined
        : active.find(
            (record) =>
              record.name === name &&
              record.kind === kind &&
              (kind === 'folder' || record.size === stat.size)
          );
      if (duplicate) {
        skipped.push({ name: label, reason: '同名同大小已在中转站里' });
        continue;
      }
      const id = crypto.randomUUID();
      targetDir = path.join(filesRoot(), id);
      await fs.mkdir(targetDir, { recursive: true });
      const destination = path.join(targetDir, name);
      const expectedBytes = kind === 'folder' ? await folderSize(source) : stat.size;
      let copiedBytes = 0;
      const onBytes = (bytes: number) => {
        copiedBytes += bytes;
        emitProgress({
          phase: 'copying',
          name: label,
          index: index + 1,
          total,
          bytes: copiedBytes,
          totalBytes: expectedBytes
        });
      };
      emitProgress({
        phase: 'copying',
        name: label,
        index: index + 1,
        total,
        bytes: 0,
        totalBytes: expectedBytes
      });
      if (kind === 'folder') {
        await copyFolderWithProgress(source, destination, batchId, onBytes);
      } else {
        await copyFileWithProgress(source, destination, batchId, onBytes);
      }
      const size = kind === 'folder' ? copiedBytes : (await fs.stat(destination)).size;
        const record: StoredItem = {
          id,
          name,
          kind,
          size,
          createdAt: Date.now(),
          order: Date.now(),
          originalPath: source,
          tags: []
        };
      added.push(record);
      active.push(record);
    } catch (error) {
      if (targetDir) {
        try {
          await fs.rm(targetDir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
      if (isBatchCancelled(batchId) || messageOf(error) === '已取消') {
        cancelled = true;
        break;
      }
      failed.push({ name: label, reason: messageOf(error) });
    }
  }

  cancelledBatches.delete(batchId);
  if (added.length) {
    list.push(...added);
    await scheduleIndexWrite();
    emitTransferChanged();
  }
  emitProgress({
    phase: cancelled ? 'cancelled' : 'done',
    name: '',
    index: added.length,
    total,
    bytes: 0,
    totalBytes: 0
  });
  return {
    added: await buildTransferItems(added),
    skipped,
    failed,
    ...(cancelled ? { cancelled: true } : {})
  };
}

export function cancelTransferAdd(batchId: string): boolean {
  const id = String(batchId || '');
  if (!id) return false;
  cancelledBatches.add(id);
  return true;
}

export async function pickTransferFiles(): Promise<TransferItem[]> {
  const options: Electron.OpenDialogOptions = {
    title: '选择要放入中转站的文件',
    buttonLabel: '放入中转站',
    properties: ['openFile', 'multiSelections']
  };
  const parent = parentWindow();
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths.length) return [];
  return (await addTransferPaths(result.filePaths)).added;
}

/** 在中转站里新建空文件夹；不会碰任何原文件。 */
export async function createTransferFolder(rawName?: string): Promise<TransferItem> {
  const list = await ensureItems();
  const requested = String(rawName ?? '').trim();
  const name = safeName(requested || '新建文件夹');
  const id = crypto.randomUUID();
  const targetDir = path.join(filesRoot(), id);
  await fs.mkdir(path.join(targetDir, name), { recursive: true });
    const record: StoredItem = {
      id,
      name,
      kind: 'folder',
      size: 0,
      createdAt: Date.now(),
      order: Date.now(),
      originalPath: ''
    };
  list.push(record);
  await scheduleIndexWrite();
  emitTransferChanged();
  return toTransferItem(record);
}

/** 重命名中转站条目：只改副本文件名，原文件与 originalPath 保持不变。 */
export async function renameTransferItem(id: string, rawName: string): Promise<TransferItem> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  const requested = String(rawName ?? '').trim();
  if (!requested) throw new Error('名称不能为空');
  const name = safeName(
    record.kind === 'file' ? withPreservedExt(record.name, requested) : requested
  );
  if (name === record.name) return toTransferItem(record);
  const from = storedPathOf(record);
  const to = path.join(path.dirname(from), name);
  await fs.access(from);
  // Windows 大小写不敏感：只改大小写时 to 指向同一个文件，不能当成冲突。
  const samePath = process.platform === 'win32' ? from.toLowerCase() === to.toLowerCase() : from === to;
  if (!samePath) {
    try {
      await fs.access(to);
      throw new Error('同一位置已经有「' + name + '」了');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  await fs.rename(from, to);
  record.name = name;
  thumbCache.delete(record.id);
  await scheduleIndexWrite();
  emitTransferChanged();
  const item = toTransferItem(record);
  if (item.isImage) {
    const media = await imageMedia(record);
    if (media.thumb) item.thumb = media.thumb;
    if (media.preview) item.preview = media.preview;
  }
  return item;
}

function uniqueActiveName(list: StoredItem[], proposed: string, kind: TransferKind): string {
  const ext = kind === 'file' ? path.extname(proposed) : '';
  const base = ext ? proposed.slice(0, -ext.length) : proposed;
  const taken = new Set(
    list.filter((record) => !record.deletedAt).map((record) => record.name.toLowerCase())
  );
  let name = proposed;
  let index = 2;
  while (taken.has(name.toLowerCase())) {
    name = base + ' (' + index + ')' + ext;
    index += 1;
  }
  return name;
}

export async function duplicateTransferItem(id: string): Promise<TransferItem> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  if (record.deletedAt) throw new Error('回收站里的内容不能复制');
  const newId = crypto.randomUUID();
  const proposed = record.kind === 'folder' ? record.name + ' 副本' : record.name.replace(/(\.[^.]+)?$/, ' 副本$1');
  const name = uniqueActiveName(list, safeName(proposed), record.kind);
  const targetDir = path.join(filesRoot(), newId);
  await fs.mkdir(targetDir, { recursive: true });
  await fs.cp(storedPathOf(record), path.join(targetDir, name), { recursive: true, force: false, errorOnExist: true });
    const copy: StoredItem = {
      id: newId,
      name,
      kind: record.kind,
      size: record.size,
      createdAt: Date.now(),
      order: Date.now(),
      originalPath: record.originalPath,
    ...(record.tags?.length ? { tags: [...record.tags] } : {})
  };
  list.push(copy);
  await scheduleIndexWrite();
  emitTransferChanged();
  const item = toTransferItem(copy);
  if (item.isImage) {
    const media = await imageMedia(copy);
    if (media.thumb) item.thumb = media.thumb;
    if (media.preview) item.preview = media.preview;
  }
  return item;
}

/** 把渲染层截图/剪贴板图片直接存进中转站。 */
export async function addTransferImage(dataUrl: string, rawName?: string): Promise<TransferItem> {
  const match = /^data:image\/(png|jpeg|jpg|webp|gif|bmp|avif|svg\+xml);base64,([\s\S]+)$/i.exec(
    String(dataUrl || '')
  );
  if (!match) throw new Error('图片格式不支持');
  const list = await ensureItems();
  const rawExt = match[1].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt === 'svg+xml' ? 'svg' : rawExt;
  const stamp = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const fallback =
    '截图-' +
    stamp.getFullYear() +
    pad(stamp.getMonth() + 1) +
    pad(stamp.getDate()) +
    '-' +
    pad(stamp.getHours()) +
    pad(stamp.getMinutes()) +
    pad(stamp.getSeconds()) +
    '.' +
    ext;
  const requested = String(rawName || '').trim() || fallback;
  const withExt = path.extname(requested) ? requested : requested + '.' + ext;
  const name = uniqueActiveName(list, safeName(withExt), 'file');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) throw new Error('图片内容为空');
  if (buffer.length > 30 * 1024 * 1024) throw new Error('图片太大（上限 30 MB）');
  const id = crypto.randomUUID();
  const dir = path.join(filesRoot(), id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buffer);
    const record: StoredItem = {
      id,
      name,
      kind: 'file',
      size: buffer.length,
      createdAt: Date.now(),
      order: Date.now(),
      originalPath: '',
      tags: []
    };
  list.push(record);
  await scheduleIndexWrite();
  emitTransferChanged();
  const item = toTransferItem(record);
  const media = await imageMedia(record);
  if (media.thumb) item.thumb = media.thumb;
  if (media.preview) item.preview = media.preview;
  return item;
}

/** 粘贴系统剪贴板：优先文件列表（Windows），其次图片。 */
export async function pasteTransferClipboard(): Promise<TransferAddResult> {
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }'
        ],
        { timeout: 2500, windowsHide: true }
      );
      const paths = String(stdout || '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (paths.length) return addTransferPaths(paths);
    } catch {
      // 剪贴板里没有文件、或 PowerShell 不可用时继续尝试图片
    }
  }
  const image = await clipboardImage();
  if (!image.isEmpty()) {
    const item = await addTransferImage(image.toDataURL());
    return { added: [item], skipped: [], failed: [] };
  }
  return { added: [], skipped: [], failed: [] };
}

async function clipboardImage(): Promise<Electron.NativeImage> {
  try {
    const items = await clipboard.read();
    for (const item of items) {
      const type = item.types.find((value) => value.startsWith('image/'));
      if (!type) continue;
      const payload = (await item.getType(type)) as Blob;
      if (!payload || typeof payload.arrayBuffer !== 'function') continue;
      const image = nativeImage.createFromBuffer(Buffer.from(await payload.arrayBuffer()));
      if (!image.isEmpty()) return image;
    }
  } catch {
    // 剪贴板没有图片或平台不支持读取
  }
  return nativeImage.createEmpty();
}

export async function toggleTransferFavorite(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  record.favorite = !record.favorite;
  await scheduleIndexWrite();
  emitTransferChanged();
  return Boolean(record.favorite);
}

export async function setTransferTags(id: string, rawTags: unknown): Promise<string[]> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  record.tags = normalizeTags(rawTags);
  await scheduleIndexWrite();
  emitTransferChanged();
  return record.tags;
}

export async function touchTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  record.lastOpenedAt = Date.now();
  await scheduleIndexWrite();
  return true;
}

export async function pickTransferFolder(): Promise<TransferItem[]> {
  const options: Electron.OpenDialogOptions = {
    title: '选择要放入中转站的文件夹',
    buttonLabel: '放入中转站',
    properties: ['openDirectory', 'multiSelections']
  };
  const parent = parentWindow();
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths.length) return [];
  return (await addTransferPaths(result.filePaths)).added;
}

/** 只选路径，不复制；渲染层拿到后统一走带进度/可取消的 transferAdd。 */
export async function pickTransferPaths(kind: 'files' | 'folder'): Promise<string[]> {
  const options: Electron.OpenDialogOptions =
    kind === 'folder'
      ? {
          title: '选择要放入中转站的文件夹',
          buttonLabel: '选择',
          properties: ['openDirectory', 'multiSelections']
        }
      : {
          title: '选择要放入中转站的文件',
          buttonLabel: '选择',
          properties: ['openFile', 'multiSelections']
        };
  const parent = parentWindow();
  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths.length) return [];
  return result.filePaths;
}

export async function openTransferRoot(): Promise<boolean> {
  const root = filesRoot();
  await fs.mkdir(root, { recursive: true });
  const error = await shell.openPath(root);
  if (error) throw new Error(error);
  return true;
}

function parentWindow(): BrowserWindow | null {
  if (transferWindow && !transferWindow.isDestroyed()) return transferWindow;
  return BrowserWindow.getFocusedWindow();
}

export async function removeTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  if (!record.deletedAt) record.deletedAt = Date.now();
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

export async function clearTransferItems(): Promise<boolean> {
  const list = await ensureItems();
  const now = Date.now();
  for (const record of list) {
    if (!record.deletedAt) record.deletedAt = now;
  }
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

export async function revealTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  if (record.deletedAt) throw new Error('这条在回收站里，请先恢复');
  const file = storedPathOf(record);
  await fs.access(file);
  shell.showItemInFolder(file);
  return true;
}

export async function openTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  if (record.deletedAt) throw new Error('这条在回收站里，请先恢复');
  const error = await shell.openPath(storedPathOf(record));
  if (error) throw new Error(error);
  record.lastOpenedAt = Date.now();
  await scheduleIndexWrite();
  return true;
}

export async function copyTransferPath(id: string, target?: TransferCopyTarget): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  const text = target === 'original' ? record.originalPath : storedPathOf(record);
  if (!text) return false;
  if (target === 'original') {
    try {
      await fs.access(text);
    } catch {
      throw new Error('原文件已经移动或删除，原路径已失效');
    }
  }
  await clipboard.writeText(text);
  return true;
}

/* ---------------- 本机文件浏览（中转站当文件启动器） ---------------- */

let driveCache: { at: number; roots: TransferRoot[] } | null = null;

async function driveRoots(): Promise<TransferRoot[]> {
  if (process.platform !== 'win32') return [];
  if (driveCache && Date.now() - driveCache.at < 30_000) return driveCache.roots;
  try {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-PSDrive -PSProvider FileSystem | ForEach-Object { $_.Root }'
      ],
      { timeout: 2500, windowsHide: true }
    );
    const roots: TransferRoot[] = [];
    for (const line of String(stdout || '').split(/\r?\n/)) {
      const value = line.trim();
      if (!/^[a-zA-Z]:\\$/.test(value)) continue;
      roots.push({ name: value.slice(0, 2), path: value, kind: 'drive' });
    }
    driveCache = { at: Date.now(), roots };
    return roots;
  } catch {
    driveCache = { at: Date.now(), roots: [] };
    return [];
  }
}

export async function transferRoots(): Promise<TransferRoot[]> {
  const roots: TransferRoot[] = [
    { name: '主目录', path: app.getPath('home'), kind: 'home' },
    { name: '桌面', path: app.getPath('desktop'), kind: 'desktop' },
    { name: '下载', path: app.getPath('downloads'), kind: 'downloads' },
    { name: '文档', path: app.getPath('documents'), kind: 'documents' },
    { name: '图片', path: app.getPath('pictures'), kind: 'pictures' }
  ];
  const drives = await driveRoots();
  const seen = new Set<string>();
  const result: TransferRoot[] = [];
  for (const item of [...roots, ...drives]) {
    if (!item.path) continue;
    const key = item.path.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }
  return result;
}

/** 浏览任意本机目录；不传 path 时从主目录开始。offset/limit 用于分页。 */
export async function browseTransferPath(
  raw?: string,
  rawOffset = 0,
  rawLimit = BROWSE_PAGE_SIZE
): Promise<TransferBrowseResult> {
  const requested = String(raw || '').trim() || app.getPath('home');
  const target = path.resolve(requested);
  const stat = await fs.stat(target);
  if (!stat.isDirectory()) throw new Error('只能打开文件夹');
  const dirents = await fs.readdir(target, { withFileTypes: true });
  dirents.sort((left, right) => {
    const leftFolder = left.isDirectory();
    const rightFolder = right.isDirectory();
    if (leftFolder !== rightFolder) return leftFolder ? -1 : 1;
    return left.name.localeCompare(right.name, 'zh-CN', { numeric: true });
  });
  const total = dirents.length;
  const offset = Math.min(Math.max(0, Math.round(Number(rawOffset) || 0)), total);
  const limit = Math.min(2000, Math.max(1, Math.round(Number(rawLimit) || BROWSE_PAGE_SIZE)));
  const page = dirents.slice(offset, offset + limit);
  const entries: TransferBrowseEntry[] = [];
  let thumbBudget = 40;
  for (const dirent of page) {
    const full = path.join(target, dirent.name);
    try {
      const info = await fs.stat(full);
      const kind: TransferKind = info.isDirectory() ? 'folder' : 'file';
        const isImage = kind === 'file' && isImageName(dirent.name, kind);
        const ext = extOf(dirent.name, kind);
        let thumb: string | undefined;
        if (isImage && thumbBudget > 0) {
          thumbBudget -= 1;
          thumb = await browseThumb(full, ext);
        }
        entries.push({
        name: dirent.name,
        path: full,
        kind,
        size: kind === 'file' ? info.size : 0,
        modifiedAt: info.mtimeMs,
          ext,
          isImage,
          ...(thumb ? { thumb } : {})
        });
    } catch {
      // 单个文件无权限不影响整个目录
    }
  }
  const parent = path.dirname(target);
  return {
    path: target,
    parent: parent && parent !== target ? parent : null,
    entries,
    total,
    offset,
    hasMore: offset + page.length < total
  };
}

/** 本机图片预览：返回 data URL，不把整页文件读进渲染层。 */
export async function previewTransferPath(raw: string): Promise<{ dataUrl: string } | null> {
  const target = path.resolve(String(raw || '').trim());
  if (!target || !isImageName(target, 'file')) return null;
  const stat = await fs.stat(target);
  if (!stat.isFile() || stat.size > 30 * 1024 * 1024) return null;
  const ext = path.extname(target).toLowerCase();
  if (DIRECT_IMAGE_EXTS.has(ext)) {
    const direct = await directImageDataUrl(target, ext, 24 * 1024 * 1024);
    return direct ? { dataUrl: direct } : null;
  }
  const image = nativeImage.createFromPath(target);
  if (image.isEmpty()) {
    const direct = await directImageDataUrl(target, ext, 24 * 1024 * 1024);
    return direct ? { dataUrl: direct } : null;
  }
  const size = image.getSize();
  const longSide = Math.max(size.width, size.height);
  const resized =
    longSide > PREVIEW_MAX_SIDE
      ? size.width >= size.height
        ? image.resize({ width: PREVIEW_MAX_SIDE, quality: 'good' })
        : image.resize({ height: PREVIEW_MAX_SIDE, quality: 'good' })
      : image;
  return { dataUrl: dataUrlOf(resized.toJPEG(84)) };
}

/** 文件夹浏览里的图片缩略图；PNG/JPEG 走 nativeImage，其他交给 Chromium。 */
async function browseThumb(file: string, ext: string): Promise<string | undefined> {
  if (DIRECT_IMAGE_EXTS.has(ext)) {
    return (await directImageDataUrl(file, ext, 8 * 1024 * 1024)) || undefined;
  }
  try {
    const image = nativeImage.createFromPath(file);
    if (image.isEmpty()) {
      return (await directImageDataUrl(file, ext, 8 * 1024 * 1024)) || undefined;
    }
    return dataUrlOf(image.resize({ width: THUMB_SIDE, quality: 'good' }).toJPEG(72));
  } catch {
    return undefined;
  }
}

export async function openAnyPath(raw: string): Promise<boolean> {
  const target = path.resolve(String(raw || '').trim());
  if (!target) return false;
  await fs.access(target);
  const error = await shell.openPath(target);
  if (error) throw new Error(error);
  return true;
}

export async function revealAnyPath(raw: string): Promise<boolean> {
  const target = path.resolve(String(raw || '').trim());
  if (!target) return false;
  await fs.access(target);
  shell.showItemInFolder(target);
  return true;
}

/** 在指定目录下新建一个不重名的「新建文件夹」。 */
export async function createFolderInPath(rawParent: string): Promise<string> {
  const parent = path.resolve(String(rawParent || '').trim());
  const stat = await fs.stat(parent);
  if (!stat.isDirectory()) throw new Error('只能在这里新建文件夹');
  let name = '新建文件夹';
  let index = 2;
  for (;;) {
    const candidate = path.join(parent, name);
    try {
      await fs.access(candidate);
      name = '新建文件夹 (' + index + ')';
      index += 1;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await fs.mkdir(candidate);
      return candidate;
    }
  }
}

/** 重命名本机路径（本机文件浏览用）；返回新路径。 */
export async function renameAnyPath(raw: string, rawName: string): Promise<string> {
  const target = path.resolve(String(raw || '').trim());
  const requested = String(rawName ?? '').trim();
  if (!requested) throw new Error('名称不能为空');
  const name = safeName(withPreservedExt(path.basename(String(raw || '')), requested));
  const from = target;
  const to = path.join(path.dirname(from), name);
  if (from === to) return to;
  await fs.access(from);
  const samePath = process.platform === 'win32' ? from.toLowerCase() === to.toLowerCase() : from === to;
  if (!samePath) {
    try {
      await fs.access(to);
      throw new Error('同一位置已经有「' + name + '」了');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  await fs.rename(from, to);
  const list = await ensureItems();
  const record = findRecordByStoredPath(list, from);
  if (record) {
    const oldStored = storedPathOf(record);
    const newStored = path.join(path.dirname(oldStored), name);
    for (const item of list) {
      const stored = storedPathOf(item);
      if (stored !== oldStored && !stored.startsWith(oldStored + path.sep)) continue;
      const next = newStored + stored.slice(oldStored.length);
      const relative = path.relative(filesRoot(), next);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) delete item.relativePath;
      else item.relativePath = relative;
      if (item.id === record.id) item.name = name;
    }
    await scheduleIndexWrite();
    emitTransferChanged();
  }
  return to;
}

/** 删除中转站副本里的一个子项（只允许 transfer 目录内）；同时刷新所属条目的大小。 */
export async function removeAnyPath(raw: string): Promise<boolean> {
  const target = path.resolve(String(raw || '').trim());
  const root = path.resolve(filesRoot()) + path.sep;
  if (!target.startsWith(root) || target === path.resolve(filesRoot())) {
    throw new Error('只能删除中转站里的副本');
  }
  const list = await ensureItems();
  const record = findRecordByStoredPath(list, target) || list.find((item) => {
    const stored = storedPathOf(item);
    return target.startsWith(stored + path.sep);
  });
  if (!record) throw new Error('这条内容已经不在中转站里了');
  const exact = target === storedPathOf(record);
  await fs.rm(target, { recursive: true, force: true });
  if (exact) {
    const folder = storedPathOf(record) + path.sep;
    items = list.filter(
      (item) => item.id !== record.id && !storedPathOf(item).startsWith(folder)
    );
  } else if (record.kind === 'folder') {
    record.size = await folderSize(storedPathOf(record));
  }
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

function findRecordByStoredPath(list: StoredItem[], target: string): StoredItem | null {
  const resolved = path.resolve(target);
  const lower = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  return (
    list.find((item) => {
      const stored = path.resolve(storedPathOf(item));
      return (process.platform === 'win32' ? stored.toLowerCase() : stored) === lower;
    }) || null
  );
}

/**
 * 把中转站里的文件/文件夹移动到另一个中转站文件夹。
 * 目标必须在 filesRoot 内；移动后同步 index 的相对路径，根条目会从根列表隐藏。
 */
export async function moveTransferPath(rawSource: string, rawTargetDir: string): Promise<string> {
  const source = path.resolve(String(rawSource || '').trim());
  const targetDir = path.resolve(String(rawTargetDir || '').trim());
  const root = path.resolve(filesRoot());
  if (!source.startsWith(root + path.sep) || !targetDir.startsWith(root)) {
    throw new Error('只能在中转站内部移动');
  }
  const targetStat = await fs.stat(targetDir);
  if (!targetStat.isDirectory()) throw new Error('目标不是文件夹');
  const sourceStat = await fs.stat(source);
  if (sourceStat.isDirectory() && (targetDir === source || targetDir.startsWith(source + path.sep))) {
    throw new Error('不能把文件夹移动到它自己里面');
  }
  const list = await ensureItems();
  const record = findRecordByStoredPath(list, source);
  const name = path.basename(source);
  const rootTarget = targetDir === root;
  const destination = rootTarget && record
    ? path.join(root, record.id, name)
    : path.join(targetDir, name);
  if (destination === source) return destination;
  try {
    await fs.access(destination);
    throw new Error('目标文件夹里已经有「' + name + '」了');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.rename(source, destination);
  if (record) {
    const oldStored = storedPathOf(record);
    for (const item of list) {
      const stored = storedPathOf(item);
      if (stored !== oldStored && !stored.startsWith(oldStored + path.sep)) continue;
      const next = destination + stored.slice(oldStored.length);
      const relative = path.relative(root, next);
      if (rootTarget && item.id === record.id) delete item.relativePath;
      else if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) delete item.relativePath;
      else item.relativePath = relative;
    }
    const targetRecord = findRecordByStoredPath(list, targetDir);
    if (targetRecord?.kind === 'folder') {
      targetRecord.size = await folderSize(storedPathOf(targetRecord));
    }
    await scheduleIndexWrite();
    emitTransferChanged();
  }
  return destination;
}

const DRAG_ICON = nativeImage.createFromBuffer(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  )
);

/** 从列表把文件/文件夹拖到资源管理器或聊天窗口。 */
export async function startDragTransfer(id: string, contents: WebContents): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  contents.startDrag({ file: storedPathOf(record), icon: DRAG_ICON });
  return true;
}

export async function startDragAnyPath(raw: string, contents: WebContents): Promise<boolean> {
  const target = path.resolve(String(raw || '').trim());
  await fs.access(target);
  contents.startDrag({ file: target, icon: DRAG_ICON });
  return true;
}

/* ---------------- 窗口 ---------------- */

export function getTransferWindow(): BrowserWindow | null {
  return transferWindow && !transferWindow.isDestroyed() ? transferWindow : null;
}

export function emitTransferChanged(): void {
  // 独立窗口和随身窗口里的嵌入视图都要收到。
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    try {
      win.webContents.send('transfer:changed');
    } catch {
      // 窗口正在关闭时忽略
    }
  }
}

function broadcastTransferProgress(progress: TransferProgress): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    try {
      win.webContents.send('transfer:progress', progress);
    } catch {
      // ignore
    }
  }
}

/** 打开（或聚焦）文件中转站独立窗口。 */
export function openTransferWindow(): BrowserWindow | null {
  const existing = getTransferWindow();
  if (existing) {
    if (existing.isMinimized()) existing.restore();
    existing.show();
    existing.focus();
    return existing;
  }
  const win = new BrowserWindow({
    width: 760,
    height: 600,
    minWidth: 560,
    minHeight: 420,
    frame: false,
    show: false,
    resizable: true,
    maximizable: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#12110f' : '#f6f5f1',
    title: '文件中转站',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  transferWindow = win;
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) {
    void win.loadURL(rendererUrl + '?window=transfer');
  } else {
    void win.loadFile(path.join(__dirname, '../renderer/index.html'), {
      query: { window: 'transfer' }
    });
  }
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    win.show();
    win.focus();
  });
  win.on('closed', () => {
    if (transferWindow === win) transferWindow = null;
    // 窗口关掉就不再对外提供局域网服务，避免用户以为已经停了。
    stopTransferShare();
  });
  return win;
}

/* ---------------- 局域网服务 ---------------- */

let shareServer: http.Server | null = null;
let shareToken = '';
let sharePort = 0;
let shareUrls: string[] = [];
let shareExpiresAt = 0;
const shareSockets = new Set<Socket>();

function lanUrls(port: number, token: string): string[] {
  const urls: { url: string; rank: number }[] = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      const address = info.address;
      let rank = 3;
      if (address.startsWith('192.168.')) rank = 0;
      else if (address.startsWith('10.')) rank = 1;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) rank = 2;
      urls.push({
        url: 'http://' + address + ':' + port + '/?t=' + token,
        rank
      });
    }
  }
  urls.sort((a, b) => a.rank - b.rank);
  return urls.map((item) => item.url);
}

export async function startTransferShare(): Promise<TransferStartResult> {
  if (shareServer && sharePort) {
    return { urls: shareUrls, port: sharePort, token: shareToken, expiresAt: shareExpiresAt };
  }
  const token = crypto.randomBytes(16).toString('hex');
  const server = http.createServer((request, response) => {
    void handleShareRequest(request, response, token);
  });
  server.on('connection', (socket) => {
    shareSockets.add(socket);
    socket.on('close', () => shareSockets.delete(socket));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        server.removeListener('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(0, '0.0.0.0');
    });
  } catch (error) {
    try {
      server.close();
    } catch {
      // ignore
    }
    throw error;
  }
  const address = server.address();
  const port = address && typeof address === 'object' ? (address as AddressInfo).port : 0;
  if (!port) {
    try {
      server.close();
    } catch {
      // ignore
    }
    throw new Error('局域网服务启动失败：系统没有分配端口');
  }
  shareServer = server;
  shareToken = token;
  sharePort = port;
  shareUrls = lanUrls(port, token);
  shareExpiresAt = Date.now() + SHARE_TTL;
  console.log('[transfer] 局域网服务已开启，端口', port);
  return { urls: shareUrls, port, token, expiresAt: shareExpiresAt };
}

export function stopTransferShare(): boolean {
  const server = shareServer;
  const wasRunning = Boolean(server);
  shareServer = null;
  shareToken = '';
  sharePort = 0;
  shareUrls = [];
  shareExpiresAt = 0;
  for (const socket of shareSockets) {
    try {
      socket.destroy();
    } catch {
      // ignore
    }
  }
  shareSockets.clear();
  if (server) {
    try {
      server.close();
    } catch {
      // ignore
    }
    try {
      server.closeAllConnections();
    } catch {
      // 老版本 Node 没有这个方法
    }
  }
  if (wasRunning) console.log('[transfer] 局域网服务已关闭');
  return wasRunning;
}

export function transferShareState(): TransferShareState {
  return {
    running: Boolean(shareServer && sharePort),
    urls: shareUrls,
    port: sharePort,
    token: shareToken,
    expiresAt: shareExpiresAt
  };
}

/** 更换局域网令牌：旧地址立即失效，重新生成二维码。 */
export async function rotateTransferShare(): Promise<TransferStartResult> {
  stopTransferShare();
  return startTransferShare();
}

/** 给渲染层生成二维码；主进程生成可以避开渲染层 canvas/CSP 差异。 */
export async function transferShareQr(raw: string): Promise<{ dataUrl: string }> {
  const url = String(raw || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('地址无效');
  const dataUrl = await QRCode.toDataURL(url, {
    margin: 1,
    width: 240,
    errorCorrectionLevel: 'M',
    color: { dark: '#101820', light: '#ffffff' }
  });
  return { dataUrl: String(dataUrl) };
}

function tokenMatches(request: http.IncomingMessage, url: URL, expected: string): boolean {
  const header = request.headers['x-transfer-token'];
  const provided = url.searchParams.get('t') || (typeof header === 'string' ? header : '');
  if (!provided || !expected) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function sendJson(response: http.ServerResponse, status: number, payload: unknown): void {
  if (response.writableEnded || response.destroyed) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store'
  });
  response.end(body);
}

function sendHtml(response: http.ServerResponse, html: string): void {
  if (response.writableEnded || response.destroyed) return;
  const body = Buffer.from(html, 'utf8');
  response.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store'
  });
  response.end(body);
}

function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return "attachment; filename=\"" + (ascii || 'transfer.bin') + "\"; filename*=UTF-8''" + encodeURIComponent(name);
}

async function handleShareRequest(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  expectedToken: string
): Promise<void> {
  let url: URL;
  try {
    url = new URL(request.url || '/', 'http://127.0.0.1');
  } catch {
    sendJson(response, 400, { ok: false, error: '请求地址无效' });
    return;
  }
  const pathname = url.pathname;
  try {
    if (request.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      sendHtml(response, SHARE_PAGE);
      return;
    }
    if (!pathname.startsWith('/api/')) {
      sendJson(response, 404, { ok: false, error: 'not found' });
      return;
    }
    if (!tokenMatches(request, url, expectedToken)) {
      sendJson(response, 401, { ok: false, error: '令牌无效或已过期，请用窗口里显示的地址重新打开' });
      return;
    }
    if (shareExpiresAt && Date.now() > shareExpiresAt) {
      sendJson(response, 401, { ok: false, error: '令牌已过期，请在电脑上更换令牌' });
      return;
    }
    if (request.method === 'GET' && pathname === '/api/list') {
      const list = await ensureItems();
      sendJson(response, 200, {
        ok: true,
        items: [...list]
          .filter((item) => !item.deletedAt)
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((item) => ({
            id: item.id,
            name: item.name,
            kind: item.kind,
            size: item.size,
            createdAt: item.createdAt,
            favorite: Boolean(item.favorite),
            tags: item.tags || []
          }))
      });
      return;
    }
    if (request.method === 'POST' && pathname === '/api/upload') {
      await handleShareUpload(request, response, url);
      return;
    }
    if (request.method === 'GET' && pathname.startsWith('/api/file/')) {
      await serveShareFile(response, pathname.slice('/api/file/'.length));
      return;
    }
    if (request.method === 'GET' && pathname.startsWith('/api/zip/')) {
      await serveShareZip(response, pathname.slice('/api/zip/'.length));
      return;
    }
    sendJson(response, 404, { ok: false, error: 'not found' });
  } catch (error) {
    sendJson(response, 500, { ok: false, error: messageOf(error) });
  }
}

async function handleShareUpload(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  url: URL
): Promise<void> {
  const rawName = url.searchParams.get('name') || '';
  if (!rawName.trim()) {
    sendJson(response, 400, { ok: false, error: '缺少 name 参数' });
    return;
  }
  const name = safeName(rawName);
  const list = await ensureItems();
  const id = crypto.randomUUID();
  const dir = path.join(filesRoot(), id);
  const tmp = path.join(dir, '.upload.part');
  try {
    await fs.mkdir(dir, { recursive: true });
    const out = createWriteStream(tmp, { flags: 'wx' });
    // 先挂上 error 监听：写盘失败时既要有明确错误，也不能让进程因为未处理的 error 事件崩掉。
    let writeError: Error | null = null;
    out.on('error', (error: Error) => {
      writeError = error;
    });
    let size = 0;
    try {
      for await (const chunk of request) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > MAX_UPLOAD_BYTES) throw new Error('文件太大（上限 5 GB）');
        await new Promise<void>((resolve, reject) => {
          out.write(buffer, (error) => (error ? reject(error) : resolve()));
        });
        if (writeError) throw writeError;
      }
      // 等 close 再 rename：Windows 上句柄没释放时改名会 EBUSY。
      await new Promise<void>((resolve) => {
        out.once('close', () => resolve());
        out.end();
      });
      if (writeError) throw writeError;
    } catch (error) {
      out.destroy();
      throw error;
    }
    const destination = path.join(dir, name);
    await fs.rename(tmp, destination);
    list.push({ id, name, kind: 'file', size, createdAt: Date.now(), originalPath: '' });
    await scheduleIndexWrite();
    emitTransferChanged();
    sendJson(response, 200, { ok: true, id, name, size });
  } catch (error) {
    try {
      await fs.rm(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    sendJson(response, 400, { ok: false, error: messageOf(error) });
  }
}

async function serveShareFile(response: http.ServerResponse, rawId: string): Promise<void> {
  let id = rawId;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    id = rawId;
  }
  const list = await ensureItems();
  const record = list.find((item) => item.id === id);
  if (!record || record.deletedAt) {
    sendJson(response, 404, { ok: false, error: '条目不存在' });
    return;
  }
  if (record.kind === 'folder') {
    sendJson(response, 400, { ok: false, error: '文件夹请用打包下载' });
    return;
  }
  const file = storedPathOf(record);
  const stat = await fs.stat(file);
  response.writeHead(200, {
    'Content-Type': MIME_BY_EXT[record.name.slice(record.name.lastIndexOf('.')).toLowerCase()] || 'application/octet-stream',
    'Content-Length': String(stat.size),
    'Content-Disposition': contentDisposition(record.name),
    'Cache-Control': 'no-store'
  });
  const stream = createReadStream(file);
  stream.on('error', () => response.destroy());
  stream.pipe(response);
}

async function serveShareZip(response: http.ServerResponse, rawId: string): Promise<void> {
  let id = rawId;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    id = rawId;
  }
  const list = await ensureItems();
  const record = list.find((item) => item.id === id && !item.deletedAt);
  if (!record) {
    sendJson(response, 404, { ok: false, error: '条目不存在' });
    return;
  }
  if (record.kind !== 'folder') {
    sendJson(response, 400, { ok: false, error: '只有文件夹可以打包下载' });
    return;
  }
  response.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': contentDisposition(zipFileName(record.name)),
    'Cache-Control': 'no-store'
  });
  try {
    await sendFolderZip(storedPathOf(record), response);
    response.end();
  } catch (error) {
    console.warn('[transfer] 打包下载失败:', messageOf(error));
    response.destroy();
  }
}

/* ---------------- 局域网页面 ---------------- */

const SHARE_PAGE = [
  '<!doctype html>',
  '<html lang="zh-CN">',
  '<head>',
  '<meta charset="utf-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
  '<title>流光 · 文件中转站</title>',
  '<style>',
  '  :root { color-scheme: light dark; }',
  '  * { box-sizing: border-box; }',
  '  body { margin: 0; padding: 20px 16px 40px; background: #f6f5f1; color: #1b1c19;',
  '    font: 15px/1.6 "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; }',
  '  .wrap { max-width: 640px; margin: 0 auto; }',
  '  h1 { margin: 0 0 2px; font-size: 20px; letter-spacing: .01em; }',
  '  h2 { margin: 0; font-size: 14px; color: #5b5f59; font-weight: 600; }',
  '  .sub { margin: 0 0 18px; color: #73776f; font-size: 12px; }',
  '  .card { background: #fff; border: 1px solid #e7e4dc; border-radius: 14px; padding: 16px; margin-bottom: 14px; }',
  '  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }',
  '  .btn { appearance: none; border: 1px solid #d4d0c5; background: #fff; color: #1b1c19; border-radius: 999px;',
  '    padding: 9px 16px; font: inherit; font-size: 14px; cursor: pointer; }',
  '  .btn.primary { background: #4f5bff; border-color: #4f5bff; color: #fff; font-weight: 600; }',
  '  .btn.ghost { padding: 5px 12px; font-size: 12px; color: #5b5f59; }',
  '  .btn:active { transform: translateY(1px); }',
  '  .hint { margin: 10px 0 0; color: #73776f; font-size: 12px; }',
  '  .drop { border: 1px dashed #d4d0c5; border-radius: 12px; padding: 22px 12px; text-align: center; }',
  '  .drop.hot { border-color: #4f5bff; background: #eceeff; }',
  '  #list { list-style: none; margin: 0; padding: 0; }',
  '  #list li { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid #f1efe9; }',
  '  #list li:first-child { border-top: 0; }',
  '  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
  '  .meta { color: #73776f; font-size: 12px; white-space: nowrap; }',
  '  a.dl { color: #4f5bff; font-size: 13px; text-decoration: none; font-weight: 600; white-space: nowrap; }',
  '  .tag { color: #73776f; font-size: 12px; }',
  '  .banner { background: #fae9e9; border: 1px solid #efc5c5; color: #a03535; border-radius: 10px;',
  '    padding: 9px 12px; margin-bottom: 12px; font-size: 13px; }',
  '  .progress { position: relative; height: 22px; margin-top: 12px; border-radius: 999px; background: #f1efe9; overflow: hidden; }',
  '  #bar { position: absolute; inset: 0 auto 0 0; width: 0; background: #4f5bff; opacity: .25; transition: width .12s linear; }',
  '  #ptext { position: relative; display: block; text-align: center; font-size: 11px; line-height: 22px; color: #1b1c19; }',
  '  footer { color: #73776f; font-size: 11px; text-align: center; margin-top: 18px; }',
  '  @media (prefers-color-scheme: dark) {',
  '    body { background: #12110f; color: #f0ece6; }',
  '    .card { background: #1a1816; border-color: #332f2a; }',
  '    h2, .meta, .hint, .sub, footer, .tag { color: #b4aca2; }',
  '    .btn { background: #1a1816; border-color: #464039; color: #f0ece6; }',
  '    .btn.primary { background: #8ac6da; border-color: #8ac6da; color: #061114; }',
  '    .drop { border-color: #464039; }',
  '    .drop.hot { border-color: #8ac6da; background: #12313a; }',
  '    #list li { border-top-color: #23201d; }',
  '    .progress { background: #23201d; }',
  '    a.dl { color: #8ac6da; }',
  '    .banner { background: #351b26; border-color: #5c2a38; color: #f0b3c2; }',
  '  }',
  '</style>',
  '</head>',
  '<body>',
  '<div class="wrap">',
  '  <h1>文件中转站</h1>',
  '  <p class="sub">同一个 WiFi / 局域网直连，文件不经过云端</p>',
  '  <div id="banner" class="banner" hidden></div>',
  '  <section class="card" id="drop">',
  '    <div class="drop">',
  '      <button class="btn primary" id="pick">选择文件上传</button>',
  '      <p class="hint">也可以把文件拖到这里</p>',
  '      <input id="file" type="file" multiple hidden />',
  '      <div class="progress" id="progress" hidden><div id="bar"></div><span id="ptext"></span></div>',
  '    </div>',
  '  </section>',
  '  <section class="card">',
  '    <div class="row"><h2>中转站里的文件</h2><button class="btn ghost" id="refresh">刷新</button></div>',
  '    <ul id="list"></ul>',
  '    <p class="hint" id="empty" hidden>中转站还是空的，先上传一个文件。</p>',
  '  </section>',
  '  <footer>本页由流光桌面端临时提供 · 在窗口里点「停止」或关闭窗口即关闭服务</footer>',
  '</div>',
  '<script>',
  '  (function () {',
  '    var params = new URLSearchParams(location.search);',
  '    var token = params.get("t") || "";',
  '    var banner = document.getElementById("banner");',
  '    var list = document.getElementById("list");',
  '    var empty = document.getElementById("empty");',
  '    var progress = document.getElementById("progress");',
  '    var bar = document.getElementById("bar");',
  '    var ptext = document.getElementById("ptext");',
  '    var drop = document.getElementById("drop");',
  '    var input = document.getElementById("file");',
  '    function showBanner(text) {',
  '      banner.textContent = text;',
  '      banner.hidden = !text;',
  '    }',
  '    function api(pathname) {',
  '      return pathname + (pathname.indexOf("?") >= 0 ? "&" : "?") + "t=" + encodeURIComponent(token);',
  '    }',
  '    function formatSize(bytes) {',
  '      if (!bytes) return "0 B";',
  '      var units = ["B", "KB", "MB", "GB"];',
  '      var value = bytes;',
  '      var i = 0;',
  '      while (value >= 1024 && i < units.length - 1) { value = value / 1024; i += 1; }',
  '      return (i === 0 ? Math.round(value) : value.toFixed(1)) + " " + units[i];',
  '    }',
  '    function render(items) {',
  '      list.textContent = "";',
  '      empty.hidden = items.length > 0;',
  '      items.forEach(function (item) {',
  '        var li = document.createElement("li");',
  '        var name = document.createElement("span");',
  '        name.className = "name";',
  '        name.textContent = item.name;',
  '        name.title = item.name;',
  '        var meta = document.createElement("span");',
  '        meta.className = "meta";',
  '        meta.textContent = (item.kind === "folder" ? "文件夹" : formatSize(item.size));',
  '        li.appendChild(name);',
  '        li.appendChild(meta);',
  '        if (item.kind === "file") {',
  '          var link = document.createElement("a");',
  '          link.className = "dl";',
  '          link.href = api("/api/file/" + encodeURIComponent(item.id));',
  '          link.setAttribute("download", item.name);',
  '          link.textContent = "下载";',
  '          li.appendChild(link);',
  '        } else {',
  '          var zip = document.createElement("a");',
  '          zip.className = "dl";',
  '          zip.href = api("/api/zip/" + encodeURIComponent(item.id));',
  '          zip.setAttribute("download", item.name + ".zip");',
  '          zip.textContent = "打包下载";',
  '          li.appendChild(zip);',
  '        }',
  '        list.appendChild(li);',
  '      });',
  '    }',
  '    function refresh() {',
  '      if (!token) { showBanner("链接里缺少令牌，请用桌面端窗口里显示的地址打开。"); return; }',
  '      fetch(api("/api/list"), { cache: "no-store" })',
  '        .then(function (response) { return response.json(); })',
  '        .then(function (data) {',
  '          if (!data || !data.ok) { showBanner((data && data.error) || "读取列表失败"); return; }',
  '          showBanner("");',
  '          render(data.items || []);',
  '        })',
  '        .catch(function () { showBanner("连接已断开，请确认桌面端还开着局域网服务。"); });',
  '    }',
  '    function setProgress(text, ratio) {',
  '      progress.hidden = !text;',
  '      ptext.textContent = text || "";',
  '      bar.style.width = Math.max(0, Math.min(1, ratio || 0)) * 100 + "%";',
  '    }',
  '    function upload(files) {',
  '      if (!files || !files.length) return;',
  '      var index = 0;',
  '      function next() {',
  '        if (index >= files.length) { setProgress("", 0); refresh(); return; }',
  '        var file = files[index];',
  '        index += 1;',
  '        var xhr = new XMLHttpRequest();',
  '        xhr.open("POST", api("/api/upload") + "&name=" + encodeURIComponent(file.name));',
  '        xhr.upload.onprogress = function (event) {',
  '          if (event.lengthComputable) {',
  '            setProgress("正在上传 " + file.name + "  " + Math.round((event.loaded / event.total) * 100) + "%", event.loaded / event.total);',
  '          }',
  '        };',
  '        xhr.onload = function () {',
  '          if (xhr.status >= 200 && xhr.status < 300) {',
  '            setProgress("已上传 " + file.name, 1);',
  '          } else {',
  '            var reason = "上传失败";',
  '            try { reason = JSON.parse(xhr.responseText).error || reason; } catch (error) { /* ignore */ }',
  '            showBanner(file.name + "：" + reason);',
  '          }',
  '          next();',
  '        };',
  '        xhr.onerror = function () { showBanner(file.name + "：网络中断"); next(); };',
  '        xhr.send(file);',
  '      }',
  '      next();',
  '    }',
  '    document.getElementById("pick").addEventListener("click", function () { input.click(); });',
  '    document.getElementById("refresh").addEventListener("click", refresh);',
  '    input.addEventListener("change", function () { upload(input.files); input.value = ""; });',
  '    ["dragenter", "dragover"].forEach(function (type) {',
  '      drop.addEventListener(type, function (event) { event.preventDefault(); drop.classList.add("hot"); });',
  '    });',
  '    ["dragleave", "drop"].forEach(function (type) {',
  '      drop.addEventListener(type, function (event) { event.preventDefault(); drop.classList.remove("hot"); });',
  '    });',
  '    drop.addEventListener("drop", function (event) {',
  '      event.preventDefault();',
  '      if (event.dataTransfer && event.dataTransfer.files) upload(event.dataTransfer.files);',
  '    });',
  '    refresh();',
  '  })();',
  '</script>',
  '</body>',
  '</html>'
].join('\n');

/* ---------------- 生命周期 ---------------- */

export function disposeTransferHub(): void {
  stopTransferShare();
  const win = getTransferWindow();
  transferWindow = null;
  if (win) {
    try {
      win.destroy();
    } catch {
      // ignore
    }
  }
  thumbCache.clear();
  items = null;
  loadPromise = null;
  config = null;
  autoCleanRan = false;
  cancelledBatches.clear();
  driveCache = null;
}
