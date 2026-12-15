import { app, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { StorageCategoryId, StorageCategoryInfo } from '../shared/types';

interface CategoryDef {
  id: StorageCategoryId;
  label: string;
  description: string;
  dirName: string;
}

export const STORAGE_CATEGORIES: CategoryDef[] = [
  { id: 'media', label: '笔记图片与附件', description: '笔记里的图片、附件和白板引用的资源', dirName: 'memo-assets' },
  { id: 'transfer', label: '中转站', description: '中转站暂存的副本、索引与标签', dirName: 'transfer' },
  { id: 'runtime', label: '运行时与模型', description: 'FFmpeg、yt-dlp、onnxruntime、语音与向量模型，可重新下载', dirName: 'runtime' },
  { id: 'downloads', label: '浏览器下载', description: '浏览器下载文件的默认保存目录', dirName: 'downloads' },
  { id: 'cache', label: '缓存与临时文件', description: '音频缓存、临时转写等可随时清理的文件（不含浏览器自身缓存）', dirName: 'app-cache' }
];

const CONFIG_NAME = 'locations.txt';
const UNINSTALL_PATHS_NAME = 'shizi-uninstall-paths.txt';
let cachedConfig: Record<string, string> | null = null;

function configFile(): string {
  if (app.isPackaged) {
    const exeDir = path.dirname(app.getPath('exe'));
    try {
      fs.accessSync(exeDir, fs.constants.W_OK);
      return path.join(exeDir, CONFIG_NAME);
    } catch {
      // 安装目录不可写时降级到数据目录
    }
  }
  return path.join(app.getPath('userData'), CONFIG_NAME);
}

function uninstallPathsFile(): string {
  return path.join(app.getPath('appData'), UNINSTALL_PATHS_NAME);
}

function readConfig(): Record<string, string> {
  if (cachedConfig) return cachedConfig;
  const result: Record<string, string> = {};
  try {
    const raw = fs.readFileSync(configFile(), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const index = line.indexOf('=');
      if (index <= 0) continue;
      const id = line.slice(0, index).trim();
      const value = line.slice(index + 1).trim();
      if (!value || !path.isAbsolute(value)) continue;
      if (STORAGE_CATEGORIES.some((item) => item.id === id)) result[id] = path.resolve(value);
    }
  } catch {
    // 没有配置文件时使用默认值
  }
  cachedConfig = result;
  return result;
}

function writeConfig(config: Record<string, string>): void {
  cachedConfig = config;
  const target = configFile();
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const temp = target + '.tmp';
    const lines = STORAGE_CATEGORIES
      .filter((item) => config[item.id])
      .map((item) => item.id + '=' + config[item.id]);
    fs.writeFileSync(temp, lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
    fs.renameSync(temp, target);
  } catch (error) {
    console.warn('[storage] 写入位置配置失败:', (error as Error).message);
  }
  writeUninstallPaths(config);
}

function writeUninstallPaths(config: Record<string, string>): void {
  try {
    const paths = STORAGE_CATEGORIES
      .map((item) => config[item.id])
      .filter((value): value is string => Boolean(value));
    if (!paths.length) {
      fs.rmSync(uninstallPathsFile(), { force: true });
      return;
    }
    fs.writeFileSync(uninstallPathsFile(), paths.join('\n') + '\n', 'utf8');
  } catch {
    // 卸载清理列表写失败不影响当前功能
  }
}

function samePath(left: string, right: string): boolean {
  return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

export function storageCategoryDefaultPath(id: StorageCategoryId): string {
  const def = STORAGE_CATEGORIES.find((item) => item.id === id);
  if (!def) throw new Error('未知的存储类别');
  return path.join(app.getPath('userData'), def.dirName);
}

/** 某一类数据的实际目录（默认在数据目录下，用户可在设置里改到其他磁盘）。 */
export function storageCategoryPath(id: StorageCategoryId): string {
  const override = readConfig()[id];
  return override || storageCategoryDefaultPath(id);
}

function moveDirContents(from: string, to: string): void {
  if (samePath(from, to)) return;
  if (isInside(to, from) || isInside(from, to)) throw new Error('目标目录不能与当前目录互为父子目录');
  if (fs.existsSync(to)) {
    if (!fs.statSync(to).isDirectory()) throw new Error('目标路径不是文件夹');
    if (fs.readdirSync(to).length > 0) throw new Error('目标文件夹不是空文件夹，请选择空目录或新目录');
  }
  fs.mkdirSync(to, { recursive: true });
  if (!fs.existsSync(from)) return;
  const entries = fs.readdirSync(from, { withFileTypes: true });
  for (const entry of entries) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    fs.cpSync(source, target, { recursive: true, force: true });
  }
  try {
    fs.rmSync(from, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    // 删除旧目录失败时回滚新副本，避免两边各留一份。
    try {
      fs.rmSync(to, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // ignore
    }
    throw new Error('旧目录仍有文件被占用，无法完成迁移：' + (error as Error).message, { cause: error });
  }
}

/** 首次启动把旧版的 tools / models 统一迁到 runtime 分类目录（仅默认位置）。 */
export function ensureStorageLayout(): void {
  try {
    const config = readConfig();
    if (config.runtime) return;
    const runtimeDir = storageCategoryDefaultPath('runtime');
    const legacyFromUser = [
      path.join(app.getPath('userData'), 'tools'),
      path.join(app.getPath('userData'), 'models')
    ];
    const legacyFromInstall = app.isPackaged
      ? [
          path.join(path.dirname(app.getPath('exe')), 'tools'),
          path.join(path.dirname(app.getPath('exe')), 'models')
        ]
      : [];
    for (const [index, source] of [...legacyFromUser, ...legacyFromInstall].entries()) {
      if (!fs.existsSync(source)) continue;
      const name = index % 2 === 0 ? 'tools' : 'models';
      const target = path.join(runtimeDir, name);
      if (fs.existsSync(target) && fs.readdirSync(target).length > 0) continue;
      try {
        moveDirContents(source, target);
        console.log('[storage] migrated legacy runtime dir', source, '->', target);
      } catch (error) {
        console.warn('[storage] runtime migration skipped', source, (error as Error).message);
      }
    }
  } catch (error) {
    console.warn('[storage] ensureStorageLayout failed', (error as Error).message);
  }
}

async function directorySize(dir: string): Promise<number> {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await directorySize(full);
    else if (entry.isFile()) {
      try {
        const stat = await fs.promises.stat(full);
        total += stat.size;
      } catch {
        // ignore
      }
    }
  }
  return total;
}

export async function storageCategoryInfos(): Promise<StorageCategoryInfo[]> {
  const config = readConfig();
  const list: StorageCategoryInfo[] = [];
  for (const def of STORAGE_CATEGORIES) {
    const defaultPath = storageCategoryDefaultPath(def.id);
    const currentPath = config[def.id] || defaultPath;
    let exists = false;
    try {
      exists = fs.existsSync(currentPath);
    } catch {
      exists = false;
    }
    list.push({
      id: def.id,
      label: def.label,
      description: def.description,
      path: currentPath,
      defaultPath,
      custom: Boolean(config[def.id]),
      exists,
      size: exists ? await directorySize(currentPath) : 0
    });
  }
  return list;
}

async function changeCategory(id: StorageCategoryId, toDefault: boolean): Promise<{ canceled: boolean; path?: string; moved?: boolean }> {
  const def = STORAGE_CATEGORIES.find((item) => item.id === id);
  if (!def) throw new Error('未知的存储类别');
  const config = readConfig();
  const current = config[id] || storageCategoryDefaultPath(id);
  let target: string;
  if (toDefault) {
    target = storageCategoryDefaultPath(id);
    if (samePath(current, target)) return { canceled: false, path: target, moved: false };
  } else {
    // 自动化测试钩子：直接指定目标目录并跳过确认弹窗，用于跨盘迁移/降级验证。
    const automationTarget = process.env.BSUB_STORAGE_PICK;
    if (automationTarget) {
      target = path.resolve(automationTarget);
    } else {
      const picked = await dialog.showOpenDialog({
        title: '选择「' + def.label + '」的保存位置',
        defaultPath: path.dirname(current),
        properties: ['openDirectory', 'createDirectory']
      });
      if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
      target = path.resolve(picked.filePaths[0]);
    }
    if (samePath(target, current)) throw new Error('新位置与当前位置相同，无需迁移。');
  }
  if (!process.env.BSUB_STORAGE_PICK || toDefault) {
    const confirm = await dialog.showMessageBox({
      type: 'question',
      buttons: ['迁移并切换', '取消'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: '更改存储位置',
      message: '将「' + def.label + '」移动到新位置？',
      detail: '当前：' + current + '\n新位置：' + target + '\n\n会先完整复制到新位置，校验并删除旧目录；迁移失败会保留旧数据。'
    });
    if (confirm.response !== 0) return { canceled: true };
  }
  moveDirContents(current, target);
  const next = { ...config };
  if (samePath(target, storageCategoryDefaultPath(id))) delete next[id];
  else next[id] = target;
  writeConfig(next);
  return { canceled: false, path: target, moved: true };
}

export function changeStorageCategory(id: StorageCategoryId): Promise<{ canceled: boolean; path?: string; moved?: boolean }> {
  return changeCategory(id, false);
}

export function resetStorageCategory(id: StorageCategoryId): Promise<{ canceled: boolean; path?: string; moved?: boolean }> {
  return changeCategory(id, true);
}

export async function clearStorageCache(): Promise<{ freed: number }> {
  const dir = storageCategoryPath('cache');
  let freed = 0;
  try {
    freed = await directorySize(dir);
  } catch {
    freed = 0;
  }
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      fs.rmSync(path.join(dir, entry.name), { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    }
  }
  return { freed };
}
