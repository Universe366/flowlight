import { app } from 'electron';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const STARTUP_APPROVED_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
/** 固定使用 ASCII 值名，避免旧版写入的 electron.app.流光/旧 AppID 残留导致开机项找不到或重复。 */
const VALUE_NAME = '流光';
const LEGACY_VALUE_NAMES = ['electron.app.流光', 'com.shizi.desktop', 'com.bsub.desktop'];

function regExe(): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(root, 'System32', 'reg.exe');
}

function runReg(args: string[]): void {
  try {
    const result = spawnSync(regExe(), args, { windowsHide: true, stdio: 'ignore' });
    if (result.error) console.warn('[autoStart] reg.exe 失败:', (result.error as Error).message);
  } catch (error) {
    console.warn('[autoStart] reg.exe 调用失败:', (error as Error).message);
  }
}

function startupCommand(): string {
  // 开发态必须带上 app 路径，否则开机只会启动一个 Electron 默认示例窗口。
  return app.isPackaged
    ? `"${process.execPath}" --autostart`
    : `"${process.execPath}" "${app.getAppPath()}" --autostart`;
}

function clearLegacyEntries(): void {
  for (const name of LEGACY_VALUE_NAMES) {
    runReg(['delete', RUN_KEY, '/v', name, '/f']);
    runReg(['delete', STARTUP_APPROVED_KEY, '/v', name, '/f']);
  }
}

/** 开机自启动：Windows 直接写 HKCU\\...\\Run，值名固定为“流光”。 */
export function applyAutoStart(enabled: boolean): void {
  if (process.platform === 'win32') {
    try {
      if (enabled) {
        runReg(['add', RUN_KEY, '/v', VALUE_NAME, '/t', 'REG_SZ', '/d', startupCommand(), '/f']);
        runReg([
          'add',
          STARTUP_APPROVED_KEY,
          '/v',
          VALUE_NAME,
          '/t',
          'REG_BINARY',
          '/d',
          '020000000000000000000000',
          '/f'
        ]);
      } else {
        runReg(['delete', RUN_KEY, '/v', VALUE_NAME, '/f']);
        runReg(['delete', STARTUP_APPROVED_KEY, '/v', VALUE_NAME, '/f']);
      }
      clearLegacyEntries();
    } catch (error) {
      console.warn('[autoStart] 设置失败:', (error as Error).message);
    }
    return;
  }
  if (process.platform !== 'darwin') return;
  try {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ['--autostart'] });
  } catch (error) {
    console.warn('[autoStart] 设置失败:', (error as Error).message);
  }
}

export function autoStartEnabled(): boolean {
  if (process.platform === 'win32') {
    try {
      const result = spawnSync(regExe(), ['query', RUN_KEY, '/v', VALUE_NAME], {
        windowsHide: true,
        stdio: 'ignore'
      });
      return result.status === 0;
    } catch {
      return false;
    }
  }
  try {
    return app.getLoginItemSettings().openAtLogin === true;
  } catch {
    return false;
  }
}
