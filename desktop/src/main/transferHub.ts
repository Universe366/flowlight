import { BrowserWindow, app, clipboard, dialog, nativeImage, nativeTheme, shell } from 'electron';
import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import QRCode from 'qrcode';
import type { AddressInfo, Socket } from 'node:net';
import type {
  TransferBrowseEntry,
  TransferBrowseResult,
  TransferCopyTarget,
  TransferItem,
  TransferKind,
  TransferRoot,
  TransferShareState,
  TransferStartResult
} from '../shared/transfer';

/**
 * 文件中转站（主进程）。
 *
 * 独立窗口 + 本机暂存目录 + 可选的局域网 HTTP 服务。
 * 窗口、索引、复制、删除都从这里走；IPC 在 ./ipc/transfer.ts。
 */

/* ---------------- 常量与工具 ---------------- */

const INDEX_VERSION = 1;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 * 1024;
const MAX_THUMBS = 80;
const PREVIEW_MAX_SIDE = 1280;
/** 列表一次最多带这么多张预览图，避免几十张图把 IPC 消息撑到十几 MB。 */
const PREVIEW_ITEM_LIMIT = 40;
const THUMB_SIDE = 320;
const YIELD_EVERY = 6;

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.avif']);
const ILLEGAL_NAME_CHARS = '<>:"/\\|?*';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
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
}

let items: StoredItem[] | null = null;
let loadPromise: Promise<StoredItem[]> | null = null;
let writeQueue: Promise<void> = Promise.resolve();
let transferWindow: BrowserWindow | null = null;

function transferRoot(): string {
  return path.join(app.getPath('userData'), 'transfer');
}

function filesRoot(): string {
  return path.join(transferRoot(), 'files');
}

function indexPath(): string {
  return path.join(transferRoot(), 'index.json');
}

function storedPathOf(record: StoredItem): string {
  // index.json 可能被手工改过：id / name 一律按文件名处理，避免路径穿越。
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
      originalPath: typeof item.originalPath === 'string' ? item.originalPath : ''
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
    const stat = await fs.stat(file);
    if (stat.size > 30 * 1024 * 1024) {
      // 太大的图解码会明显卡主进程，列表里只留图标。
      return media;
    }
    const image = nativeImage.createFromPath(file);
    if (!image.isEmpty()) {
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
    isImage: isImageName(record.name, record.kind)
  };
}

async function buildTransferItems(list: StoredItem[]): Promise<TransferItem[]> {
  const result: TransferItem[] = [];
  let index = 0;
  let previews = 0;
  for (const record of list) {
    const item = toTransferItem(record);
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
  const list = await ensureItems();
  const sorted = [...list].sort((a, b) => b.createdAt - a.createdAt);
  return buildTransferItems(sorted);
}

function findRecord(list: StoredItem[], id: string): StoredItem {
  const target = String(id || '');
  const record = list.find((item) => item.id === target);
  if (!record) throw new Error('这条内容已经不在中转站里了');
  return record;
}

/** 把一批本地路径复制进中转站；单项失败会清理半成品目录。 */
export async function addTransferPaths(paths: string[]): Promise<TransferItem[]> {
  const list = await ensureItems();
  const added: StoredItem[] = [];
  const errors: string[] = [];
  const sources = Array.isArray(paths) ? paths : [];
  for (const raw of sources) {
    const source = String(raw || '').trim();
    if (!source) continue;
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
      const id = crypto.randomUUID();
      const name = safeName(path.basename(source) || label);
      targetDir = path.join(filesRoot(), id);
      await fs.mkdir(targetDir, { recursive: true });
      const destination = path.join(targetDir, name);
      if (kind === 'folder') {
        await fs.cp(source, destination, { recursive: true, force: false, errorOnExist: true });
      } else {
        await fs.copyFile(source, destination);
      }
      const size = kind === 'folder' ? await folderSize(destination) : (await fs.stat(destination)).size;
      added.push({ id, name, kind, size, createdAt: Date.now(), originalPath: source });
    } catch (error) {
      if (targetDir) {
        try {
          await fs.rm(targetDir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
      errors.push('「' + label + '」：' + messageOf(error));
    }
  }
  if (added.length) {
    list.push(...added);
    await scheduleIndexWrite();
    emitTransferChanged();
  }
  if (errors.length) {
    throw new Error(
      errors.length === 1 ? errors[0] : '有 ' + errors.length + ' 项没有复制成功：\n' + errors.join('\n')
    );
  }
  return added.map(toTransferItem);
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
  return addTransferPaths(result.filePaths);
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
  return addTransferPaths(result.filePaths);
}

function parentWindow(): BrowserWindow | null {
  if (transferWindow && !transferWindow.isDestroyed()) return transferWindow;
  return BrowserWindow.getFocusedWindow();
}

export async function removeTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  await fs.rm(path.join(filesRoot(), record.id), { recursive: true, force: true });
  const next = list.filter((item) => item.id !== record.id);
  items = next;
  thumbCache.delete(record.id);
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

export async function clearTransferItems(): Promise<boolean> {
  const list = await ensureItems();
  for (const record of list) {
    try {
      await fs.rm(path.join(filesRoot(), record.id), { recursive: true, force: true });
    } catch (error) {
      console.warn('[transfer] 删除失败:', messageOf(error));
    }
  }
  // 顺手清掉没有索引记录的孤儿目录。
  try {
    const entries = await fs.readdir(filesRoot(), { withFileTypes: true });
    for (const entry of entries) {
      try {
        await fs.rm(path.join(filesRoot(), entry.name), { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  } catch {
    // files 目录本来就不存在时忽略
  }
  items = [];
  thumbCache.clear();
  await scheduleIndexWrite();
  emitTransferChanged();
  return true;
}

export async function revealTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  const file = storedPathOf(record);
  await fs.access(file);
  shell.showItemInFolder(file);
  return true;
}

export async function openTransferItem(id: string): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  const error = await shell.openPath(storedPathOf(record));
  if (error) throw new Error(error);
  return true;
}

export async function copyTransferPath(id: string, target?: TransferCopyTarget): Promise<boolean> {
  const list = await ensureItems();
  const record = findRecord(list, id);
  const text = target === 'original' ? record.originalPath : storedPathOf(record);
  if (!text) return false;
  clipboard.writeText(text);
  return true;
}

/* ---------------- 本机文件浏览（中转站当文件启动器） ---------------- */

export function transferRoots(): TransferRoot[] {
  const roots: TransferRoot[] = [
    { name: '主目录', path: app.getPath('home'), kind: 'home' },
    { name: '桌面', path: app.getPath('desktop'), kind: 'desktop' },
    { name: '下载', path: app.getPath('downloads'), kind: 'downloads' },
    { name: '文档', path: app.getPath('documents'), kind: 'documents' },
    { name: '图片', path: app.getPath('pictures'), kind: 'pictures' }
  ];
  const seen = new Set<string>();
  return roots.filter((item) => {
    if (!item.path || seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });
}

/** 浏览任意本机目录；不传 path 时从主目录开始。 */
export async function browseTransferPath(raw?: string): Promise<TransferBrowseResult> {
  const requested = String(raw || '').trim() || app.getPath('home');
  const target = path.resolve(requested);
  const stat = await fs.stat(target);
  if (!stat.isDirectory()) throw new Error('只能打开文件夹');
  const entries: TransferBrowseEntry[] = [];
  const dirents = await fs.readdir(target, { withFileTypes: true });
  for (const dirent of dirents.slice(0, 600)) {
    const full = path.join(target, dirent.name);
    try {
      const info = await fs.stat(full);
      const kind: TransferKind = info.isDirectory() ? 'folder' : 'file';
      entries.push({
        name: dirent.name,
        path: full,
        kind,
        size: kind === 'file' ? info.size : 0,
        modifiedAt: info.mtimeMs,
        ext: extOf(dirent.name, kind),
        isImage: kind === 'file' && isImageName(dirent.name, kind)
      });
    } catch {
      // 单个文件无权限不影响整个目录
    }
  }
  entries.sort((left, right) => {
    if (left.kind !== right.kind) return left.kind === 'folder' ? -1 : 1;
    return left.name.localeCompare(right.name, 'zh-CN');
  });
  const parent = path.dirname(target);
  return {
    path: target,
    parent: parent && parent !== target ? parent : null,
    entries
  };
}

/** 本机图片预览：返回 data URL，不把整页文件读进渲染层。 */
export async function previewTransferPath(raw: string): Promise<{ dataUrl: string } | null> {
  const target = path.resolve(String(raw || '').trim());
  if (!target || !isImageName(target, 'file')) return null;
  const stat = await fs.stat(target);
  if (!stat.isFile() || stat.size > 30 * 1024 * 1024) return null;
  const image = nativeImage.createFromPath(target);
  if (image.isEmpty()) return null;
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

/* ---------------- 窗口 ---------------- */

export function getTransferWindow(): BrowserWindow | null {
  return transferWindow && !transferWindow.isDestroyed() ? transferWindow : null;
}

export function emitTransferChanged(): void {
  const win = getTransferWindow();
  if (!win) return;
  try {
    win.webContents.send('transfer:changed');
  } catch {
    // 窗口正在关闭时忽略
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
    return { urls: shareUrls, port: sharePort, token: shareToken };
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
  console.log('[transfer] 局域网服务已开启，端口', port);
  return { urls: shareUrls, port, token };
}

export function stopTransferShare(): boolean {
  const server = shareServer;
  const wasRunning = Boolean(server);
  shareServer = null;
  shareToken = '';
  sharePort = 0;
  shareUrls = [];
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
    token: shareToken
  };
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
    if (request.method === 'GET' && pathname === '/api/list') {
      const list = await ensureItems();
      sendJson(response, 200, {
        ok: true,
        items: [...list]
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((item) => ({
            id: item.id,
            name: item.name,
            kind: item.kind,
            size: item.size,
            createdAt: item.createdAt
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
  if (!record) {
    sendJson(response, 404, { ok: false, error: '条目不存在' });
    return;
  }
  if (record.kind === 'folder') {
    sendJson(response, 400, { ok: false, error: '文件夹不能直接下载，请先在电脑上压缩' });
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

/* ---------------- 局域网页面 ---------------- */

const SHARE_PAGE = [
  '<!doctype html>',
  '<html lang="zh-CN">',
  '<head>',
  '<meta charset="utf-8" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />',
  '<title>拾字 · 文件中转站</title>',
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
  '  .btn.primary { background: #22637a; border-color: #22637a; color: #fff; font-weight: 600; }',
  '  .btn.ghost { padding: 5px 12px; font-size: 12px; color: #5b5f59; }',
  '  .btn:active { transform: translateY(1px); }',
  '  .hint { margin: 10px 0 0; color: #73776f; font-size: 12px; }',
  '  .drop { border: 1px dashed #d4d0c5; border-radius: 12px; padding: 22px 12px; text-align: center; }',
  '  .drop.hot { border-color: #22637a; background: #e6f1f4; }',
  '  #list { list-style: none; margin: 0; padding: 0; }',
  '  #list li { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid #f1efe9; }',
  '  #list li:first-child { border-top: 0; }',
  '  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
  '  .meta { color: #73776f; font-size: 12px; white-space: nowrap; }',
  '  a.dl { color: #22637a; font-size: 13px; text-decoration: none; font-weight: 600; white-space: nowrap; }',
  '  .tag { color: #73776f; font-size: 12px; }',
  '  .banner { background: #fae9e9; border: 1px solid #efc5c5; color: #a03535; border-radius: 10px;',
  '    padding: 9px 12px; margin-bottom: 12px; font-size: 13px; }',
  '  .progress { position: relative; height: 22px; margin-top: 12px; border-radius: 999px; background: #f1efe9; overflow: hidden; }',
  '  #bar { position: absolute; inset: 0 auto 0 0; width: 0; background: #22637a; opacity: .25; transition: width .12s linear; }',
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
  '  <footer>本页由拾字桌面端临时提供 · 在窗口里点「停止」或关闭窗口即关闭服务</footer>',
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
  '          var tag = document.createElement("span");',
  '          tag.className = "tag";',
  '          tag.textContent = "目录";',
  '          li.appendChild(tag);',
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
}
