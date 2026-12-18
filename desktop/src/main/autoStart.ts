import { app } from 'electron';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { writeLog } from './log';

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const STARTUP_APPROVED_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
/** 固定使用 ASCII 值名，避免旧版写入的 electron.app.流光/旧 AppID 残留导致开机项找不到或重复。 */
const VALUE_NAME = '流光';
const LEGACY_VALUE_NAMES = ['electron.app.流光', 'com.shizi.desktop', 'com.bsub.desktop'];
/** 登录计划任务名（ASCII，方便 schtasks/计划任务界面查询）。 */
export const LOGON_TASK_NAME = 'Flowlight Autostart';

function regExe(): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(root, 'System32', 'reg.exe');
}

function systemExe(...segments: string[]): string {
  const root = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  return path.join(root, ...segments);
}

function powershellExe(): string {
  return systemExe('System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function schtasksExe(): string {
  return systemExe('System32', 'schtasks.exe');
}

function psQuote(value: string): string {
  return value.replace(/'/g, "''");
}

/** 通过编码后的 PowerShell 脚本调 ScheduledTasks 模块（非提权也能注册当前用户的登录任务）。 */
function runPowerShell(script: string): boolean {
  try {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const result = spawnSync(
      powershellExe(),
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-NonInteractive', '-EncodedCommand', encoded],
      { windowsHide: true, stdio: 'ignore' }
    );
    if (result.error) {
      console.warn('[autoStart] powershell 失败:', (result.error as Error).message);
      return false;
    }
    return result.status === 0;
  } catch (error) {
    console.warn('[autoStart] powershell 调用失败:', (error as Error).message);
    return false;
  }
}

/**
 * Windows 11 上 Explorer 的启动项队列（Run 键）并不可靠：任务管理器里显示“已启用”，
 * 但登录后可能一直不执行本应用。登录触发的计划任务走 Task Scheduler，能稳定在登录时拉起。
 * 用当前用户的 Interactive/Limited 令牌注册，不需要 UAC。
 */
function ensureLogonTask(): boolean {
  const actionArgs = app.isPackaged ? '--autostart' : `"${app.getAppPath()}" --autostart`;
  const script = [
    "$ErrorActionPreference='Stop'",
    '$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name',
    `$action=New-ScheduledTaskAction -Execute '${psQuote(process.execPath)}' -Argument '${psQuote(actionArgs)}'`,
    '$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user',
    '$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited',
    '$settings=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable',
    `Register-ScheduledTask -TaskName '${LOGON_TASK_NAME}' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null`
  ].join('; ');
  const ok = runPowerShell(script);
  if (!ok) {
    console.warn('[autoStart] 创建登录计划任务失败');
    writeLog('startup.log', 'autostart logon task failed');
  }
  return ok;
}

function removeLogonTask(): void {
  runPowerShell(
    `Unregister-ScheduledTask -TaskName '${LOGON_TASK_NAME}' -Confirm:$false -ErrorAction SilentlyContinue`
  );
}

/** 登录计划任务是否存在（只读查询，供启动日志与自检用）。 */
export function logonTaskExists(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    const result = spawnSync(schtasksExe(), ['/query', '/tn', LOGON_TASK_NAME], {
      windowsHide: true,
      stdio: 'ignore'
    });
    return result.status === 0;
  } catch {
    return false;
  }
}

/** 返回 reg.exe 是否成功；删除不存在的值会返回非 0，属预期，用 quiet 静默。 */
function runReg(args: string[], quiet = false): boolean {
  try {
    const result = spawnSync(regExe(), args, { windowsHide: true, stdio: 'ignore' });
    if (result.error) {
      console.warn('[autoStart] reg.exe 失败:', (result.error as Error).message);
      return false;
    }
    if (result.status !== 0 && !quiet) {
      console.warn('[autoStart] reg.exe 返回非 0:', args[0], result.status);
    }
    return result.status === 0;
  } catch (error) {
    console.warn('[autoStart] reg.exe 调用失败:', (error as Error).message);
    return false;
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
    runReg(['delete', RUN_KEY, '/v', name, '/f'], true);
    runReg(['delete', STARTUP_APPROVED_KEY, '/v', name, '/f'], true);
  }
}

/** 开机自启动：Windows 直接写 HKCU\\...\\Run，值名固定为“流光”。 */
export function applyAutoStart(enabled: boolean): boolean {
  // BSUB_USER_DATA 是隔离的测试数据目录（smoke / 探针）：不要拿测试 defaults 去改本机真实的启动项，
  // 否则一次 npm run smoke 就会把用户正在用的流光开机项删掉。
  if (process.env.BSUB_USER_DATA) return false;
  if (process.platform === 'win32') {
    try {
      if (enabled) {
        const wroteRun = runReg([
          'add',
          RUN_KEY,
          '/v',
          VALUE_NAME,
          '/t',
          'REG_SZ',
          '/d',
          startupCommand(),
          '/f'
        ]);
        const wroteApproved = runReg([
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
        if (!wroteRun || !wroteApproved) {
          console.warn('[autoStart] 写入开机启动项失败');
          writeLog('startup.log', 'autostart write failed');
          return false;
        }
        // Run 键在部分 Windows 11 上显示“已启用”但登录时根本不执行；再注册一个登录计划任务兜底。
        ensureLogonTask();
      } else {
        runReg(['delete', RUN_KEY, '/v', VALUE_NAME, '/f'], true);
        runReg(['delete', STARTUP_APPROVED_KEY, '/v', VALUE_NAME, '/f'], true);
        removeLogonTask();
      }
      clearLegacyEntries();
      if (enabled && !autoStartEnabled()) {
        console.warn('[autoStart] 写入后校验失败：注册表里读不到开机启动项');
        writeLog('startup.log', 'autostart verify failed');
        return false;
      }
      return true;
    } catch (error) {
      console.warn('[autoStart] 设置失败:', (error as Error).message);
      return false;
    }
  }
  if (process.platform !== 'darwin') return true;
  try {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ['--autostart'] });
    return true;
  } catch (error) {
    console.warn('[autoStart] 设置失败:', (error as Error).message);
    return false;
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
