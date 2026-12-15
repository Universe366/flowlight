import { app, dialog, session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { checkpointLibrary, closeLibrary, initLibrary } from './library';
import { loadSettings, saveSettings } from './settings';
import { chooseDataRoot } from './dataRootPolicy';

const POINTER_NAME = 'shizi-location.txt';
const LEGACY_POINTER_NAME = 'bsub-desktop-location.txt';
const CLEANUP_NAME = 'shizi-cleanup.txt';
const LEGACY_CLEANUP_NAME = 'bsub-desktop-cleanup.txt';
const DATA_DIR_NAME = 'data';
const MIGRATION_SKIP_MARKER = '.data-migration-skip';
/** 判断目录里是否已有本程序的数据；用于区分空壳目录和真正迁移过的数据。 */
const DATA_MARKERS = [
  'settings.json',
  'library.db',
  'library.db-wal',
  'chat.db',
  'whiteboards.json',
  'permissions.json',
  'session.json',
  'memo-assets',
  'transfer',
  'plugins',
  'models'
];

let pendingMigration: { from: string; to: string } | null = null;

function pointerFile(): string {
  return path.join(app.getPath('appData'), POINTER_NAME);
}

function legacyPointerFile(): string {
  return path.join(app.getPath('appData'), LEGACY_POINTER_NAME);
}

function cleanupFile(): string {
  return path.join(app.getPath('appData'), CLEANUP_NAME);
}

function legacyCleanupFile(): string {
  return path.join(app.getPath('appData'), LEGACY_CLEANUP_NAME);
}

function readCleanupPaths(): string[] {
  const paths: string[] = [];
  for (const file of [cleanupFile(), legacyCleanupFile()]) {
    try {
      paths.push(
        ...fs
          .readFileSync(file, 'utf8')
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
      );
    } catch {
      // 文件不存在时忽略
    }
  }
  return paths;
}

function writeCleanupPaths(paths: string[]): void {
  try {
    const unique = [...new Set(paths.filter(Boolean))];
    fs.rmSync(legacyCleanupFile(), { force: true });
    if (!unique.length) {
      fs.rmSync(cleanupFile(), { force: true });
      return;
    }
    fs.writeFileSync(cleanupFile(), `${unique.join('\n')}\n`, 'utf8');
  } catch {
    // 清理标记写失败不影响迁移本身
  }
}

function rememberOldDataDir(oldDir: string): void {
  writeCleanupPaths([...readCleanupPaths(), path.resolve(oldDir)]);
}

/** 新进程已用新目录启动后，再删除旧目录，避免和仍在运行的旧进程抢文件。 */
export function scheduleOldDataCleanup(): void {
  const paths = readCleanupPaths();
  if (!paths.length) return;
  const current = path.resolve(app.getPath('userData'));
  setTimeout(() => {
    const remaining: string[] = [];
    for (const value of paths) {
      const oldDir = path.resolve(value);
      if (
        oldDir.length <= 3 ||
        samePath(oldDir, current) ||
        isInside(current, oldDir) ||
        isInside(oldDir, current)
      ) {
        continue;
      }
      try {
        fs.rmSync(oldDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
        console.log('[data] removed old data dir', oldDir);
      } catch (error) {
        console.warn('[data] old data dir cleanup failed', oldDir, (error as Error).message);
        remaining.push(oldDir);
      }
    }
    writeCleanupPaths(remaining);
  }, 2500);
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function isSkippable(name: string): boolean {
  return (
    /^(Cache|Code Cache|GPUCache|DawnCache|DawnGraphiteCache|DawnWebGPUCache|ShaderCache|GrShaderCache|Crashpad)$/i.test(
      name
    ) ||
    /^(SingletonLock|SingletonSocket|SingletonCookie|lockfile)$/i.test(name) ||
    /\.(lock|tmp)$/i.test(name) ||
    /-(journal|wal|shm)$/i.test(name)
  );
}

function copyDir(from: string, to: string): number {
  let failed = 0;
  const walk = (source: string, target: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(source, { withFileTypes: true });
    } catch {
      failed += 1;
      return;
    }
    fs.mkdirSync(target, { recursive: true });
    for (const entry of entries) {
      if (isSkippable(entry.name)) continue;
      const sourcePath = path.join(source, entry.name);
      const targetPath = path.join(target, entry.name);
      try {
        if (entry.isDirectory()) {
          walk(sourcePath, targetPath);
        } else if (entry.isFile()) {
          fs.copyFileSync(sourcePath, targetPath);
        }
      } catch {
        failed += 1;
      }
    }
  };
  walk(from, to);
  return failed;
}

function hasUsableData(dir: string): boolean {
  try {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return false;
    return DATA_MARKERS.some((name) => fs.existsSync(path.join(dir, name)));
  } catch {
    return false;
  }
}

/** 安装目录可能位于 Program Files 等只读位置；探测是否真的可写。 */
function ensureWritableDir(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.shizi-write-probe-' + process.pid);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.rmSync(probe, { force: true });
    return true;
  } catch {
    return false;
  }
}

function setDataRoot(dir: string): void {
  const resolved = path.resolve(dir);
  try {
    fs.mkdirSync(resolved, { recursive: true });
  } catch {
    // 目录创建失败时交给 Electron 默认行为
  }
  app.setPath('userData', resolved);
  // Chromium 缓存、Cookie、LocalStorage 也统一落在同一个数据目录里。
  try {
    app.setPath('sessionData', resolved);
  } catch {
    // 旧版 Electron 未提供 sessionData 时忽略
  }
}

/** 安装版默认数据目录：<安装目录>\\data；开发模式沿用 Electron 默认 userData。 */
export function defaultInstallDataDir(): string {
  return path.join(path.dirname(app.getPath('exe')), DATA_DIR_NAME);
}

/** 品牌从「拾字」更名为「流光」后，升级时从同级旧安装目录的 data 迁移数据。 */
function migrateLegacyInstallData(installData: string): void {
  if (hasUsableData(installData)) return;
  const parent = path.dirname(path.dirname(installData));
  for (const name of ['拾字', 'shizi', 'Shizi', '流光', 'Liuguang']) {
    const legacy = path.join(parent, name, DATA_DIR_NAME);
    if (samePath(legacy, installData) || !hasUsableData(legacy)) continue;
    const failed = copyDir(legacy, installData);
    if (!hasUsableData(installData)) continue;
    console.log('[data] migrated legacy install data', legacy, '->', installData);
    if (failed === 0) rememberOldDataDir(legacy);
    return;
  }
  const localAppData =
    process.env.LOCALAPPDATA || path.join(path.dirname(app.getPath('appData')), 'Local');
  const preserved = path.join(localAppData, 'Flowlight', DATA_DIR_NAME);
  if (!samePath(preserved, installData) && hasUsableData(preserved)) {
    const failed = copyDir(preserved, installData);
    if (!hasUsableData(installData)) return;
    console.log('[data] migrated preserved install data', preserved, '->', installData);
    if (failed === 0) rememberOldDataDir(preserved);
  }
}

/** 检测旧版本数据并返回待迁移信息；真正的迁移在 app ready 之后弹窗确认。 */
export function pendingDataMigration(): { from: string; to: string } | null {
  return pendingMigration ? { ...pendingMigration } : null;
}

/** app ready 后调用：询问用户是否把旧 userData 迁移到安装目录 data。返回 true 表示已重启。 */
export async function maybeMigrateDataToInstallDir(): Promise<boolean> {
  const pending = pendingMigration;
  pendingMigration = null;
  if (!pending) return false;
  const { from, to } = pending;
  const result = await dialog.showMessageBox({
    type: 'question',
    buttons: ['迁移并清理旧目录（推荐）', '迁移但保留旧目录', '暂不迁移'],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    title: '迁移数据到安装目录',
    message: '检测到旧版本数据，是否迁移到安装目录的 data 文件夹？',
    detail: '旧位置：' + from + '\n新位置：' + to + '\n\n迁移会复制设置、资料库、登录状态、笔记、白板、中转站等数据，完成后程序会自动重启。\n\n选择“暂不迁移”会继续使用旧位置，之后仍可在设置里迁移。'
  });
  if (result.response === 2) {
    try {
      fs.writeFileSync(path.join(from, MIGRATION_SKIP_MARKER), '1', 'utf8');
    } catch {
      // 写不了标记就下次再问
    }
    return false;
  }
  const keepOld = result.response === 1;
  const targetExisted = fs.existsSync(to);
  try {
    if (hasUsableData(to)) throw new Error('安装目录 data 里已经有数据，不能覆盖');
    const failed = copyDir(from, to);
    if (failed > 0) throw new Error('有 ' + failed + ' 个文件/目录复制失败');
    for (const name of DATA_MARKERS) {
      const source = path.join(from, name);
      if (fs.existsSync(source) && !fs.existsSync(path.join(to, name))) {
        throw new Error('没有复制到 ' + name);
      }
    }
    if (!keepOld) rememberOldDataDir(from);
    app.relaunch();
    app.exit(0);
    return true;
  } catch (error) {
    // 清理半成品目标内容，保证下一次还能安全迁移。
    try {
      if (!targetExisted) {
        for (const name of DATA_MARKERS) fs.rmSync(path.join(to, name), { recursive: true, force: true });
      }
    } catch {
      // 忽略清理失败
    }
    setDataRoot(from);
    await dialog.showMessageBox({
      type: 'error',
      title: '迁移数据失败',
      message: '数据没有迁移成功，程序会继续使用旧位置，旧数据没有丢失。',
      detail: String((error as Error)?.message || error)
    });
    return false;
  }
}

/** 启动时读取自定义数据目录；必须在任何 userData 读写之前调用。 */
export function applyDataDirOverride(): string | null {
  pendingMigration = null;
  try {
    // 测试/开发用临时目录由 index.ts 单独处理。
    if (process.env.BSUB_USER_DATA) return null;
    const original = path.resolve(app.getPath('userData'));
    const current = pointerFile();
    const legacy = legacyPointerFile();
    const file = fs.existsSync(current) ? current : fs.existsSync(legacy) ? legacy : '';
    if (file) {
      const target = fs.readFileSync(file, 'utf8').trim();
      if (target) {
        const resolved = path.resolve(target);
        if (fs.existsSync(resolved)) {
          if (file === legacy) {
            try {
              fs.copyFileSync(legacy, current);
            } catch {
              // 指针复制失败不影响本次启动
            }
          }
          setDataRoot(resolved);
          return resolved;
        }
      }
    }
    // 开发模式沿用 Electron 默认 userData，避免污染 node_modules/electron。
    if (!app.isPackaged) return null;
    const installData = defaultInstallDataDir();
    if (!ensureWritableDir(installData)) {
      // 安装目录不可写（例如 Program Files）：降级到用户目录，并继续使用旧数据。
      console.warn('[data] install data dir not writable, fallback to userData:', installData);
      setDataRoot(original);
      return original;
    }
    // 旧「拾字」安装目录里的数据先迁移到新目录；失败则保留旧数据并继续原有回退逻辑。
    migrateLegacyInstallData(installData);
    const choice = chooseDataRoot({
      installHasData: hasUsableData(installData),
      originalHasData: hasUsableData(original),
      skipMarker: fs.existsSync(path.join(original, MIGRATION_SKIP_MARKER)),
      originalUserData: original,
      installDataDir: installData
    });
    pendingMigration = choice.pendingMigration;
    setDataRoot(choice.root);
    return choice.root;
  } catch {
    return null;
  }
}

/** 选择新目录 → 复制数据 → 写入指向文件。调用方负责重启应用。 */
export async function changeDataDir(): Promise<{
  canceled: boolean;
  target?: string;
  failed?: number;
}> {
  const current = app.getPath('userData');
  const result = await dialog.showOpenDialog({
    title: '选择新的数据保存位置',
    defaultPath: path.dirname(current),
    properties: ['openDirectory', 'createDirectory']
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };

  const target = path.resolve(result.filePaths[0]);
  if (samePath(target, current)) {
    throw new Error('新位置与当前数据目录相同，无需迁移。');
  }
  if (isInside(target, current) || isInside(current, target)) {
    throw new Error('新位置不能是当前数据目录的子目录或父目录，请选择其他目录。');
  }
  if (fs.existsSync(target)) {
    if (!fs.statSync(target).isDirectory()) {
      throw new Error('目标路径不是文件夹。');
    }
    if (fs.readdirSync(target).length > 0) {
      throw new Error('目标文件夹不是空文件夹，请选择空目录，避免与已有文件混在一起。');
    }
  } else {
    fs.mkdirSync(target, { recursive: true });
  }

  const confirm = await dialog.showMessageBox({
    type: 'question',
    buttons: ['迁移并重启', '取消'],
    defaultId: 0,
    cancelId: 1,
    title: '迁移数据位置',
    message: '将迁移数据到新位置',
    detail: `当前：${current}\n迁移到：${target}\n\n会复制设置、字幕库、总结、登录状态和日志；复制完成后应用会自动重启。`
  });
  if (confirm.response !== 0) return { canceled: true };

  checkpointLibrary();
  try {
    saveSettings(loadSettings());
  } catch {
    // 设置写入失败时仍然继续复制已有文件
  }
  closeLibrary();
  try {
    await session.defaultSession.cookies.flushStore();
  } catch {
    // 忽略：复制阶段会记录失败文件
  }
  try {
    session.defaultSession.flushStorageData();
  } catch {
    // 忽略
  }

  try {
    const failed = copyDir(current, target);
    for (const name of ['settings.json', 'library.db']) {
      if (!fs.existsSync(path.join(target, name))) {
        throw new Error(`迁移失败：没有复制到 ${name}，原数据仍保留在 ${current}。`);
      }
    }
    rememberOldDataDir(current);
    // 如果迁回旧位置，不要把新位置本身留在待删除列表里。
    writeCleanupPaths(readCleanupPaths().filter((item) => !samePath(item, target)));
    fs.writeFileSync(pointerFile(), `${target}\n`, 'utf8');
    return { canceled: false, target, failed };
  } catch (error) {
    // 迁移失败时把当前数据库重新打开，避免应用继续运行却没有库。
    try {
      initLibrary();
    } catch {
      // ignore
    }
    throw error;
  }
}
