import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { spawnSyncMock, writeLogMock } = vi.hoisted(() => ({
  spawnSyncMock: vi.fn(),
  writeLogMock: vi.fn()
}));

vi.mock('node:child_process', () => ({ spawnSync: spawnSyncMock }));
vi.mock('./log', () => ({ writeLog: writeLogMock }));
vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getAppPath: () => 'C:\\\\app',
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: () => ({ openAtLogin: false })
  }
}));

import { applyAutoStart, autoStartEnabled } from './autoStart';

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED_KEY =
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';

const originalPlatform = process.platform;

function powershellScript(args: string[]): string {
  const index = args.indexOf('-EncodedCommand');
  return index >= 0 ? Buffer.from(args[index + 1], 'base64').toString('utf16le') : '';
}

describe('开机自启动（Windows 注册表）', () => {
  beforeEach(() => {
    spawnSyncMock.mockReset();
    writeLogMock.mockReset();
    delete process.env.BSUB_USER_DATA;
    Object.defineProperty(process, 'platform', { value: 'win32' });
  });
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  it('开启：写 Run + StartupApproved，并回读校验', () => {
    spawnSyncMock.mockImplementation((_exe: string, args: string[]) => {
      return { status: 0, error: undefined, args };
    });
    expect(applyAutoStart(true)).toBe(true);
    const calls = spawnSyncMock.mock.calls.map((call) => call[1] as string[]);
    const addRun = calls.find((args) => args[0] === 'add' && args[1] === RUN_KEY);
    expect(addRun).toBeTruthy();
    expect(addRun).toContain('流光');
    expect(addRun?.[addRun.indexOf('/d') + 1]).toContain('--autostart');
    const addApproved = calls.find((args) => args[0] === 'add' && args[1] === APPROVED_KEY);
    expect(addApproved).toContain('REG_BINARY');
    expect(addApproved).toContain('020000000000000000000000');
    // reg.exe 的最后一次调用应该是 query 回读校验。
    const regCalls = calls.filter((args) => args[0] !== '-NoProfile');
    expect(regCalls.at(-1)?.[0]).toBe('query');
    // 开启时还会注册一个登录计划任务（Run 键在某些 Win11 上“显示已启用但不执行”）。
    const ps = calls.find((args) => args.includes('-EncodedCommand'));
    expect(ps).toBeTruthy();
    const script = powershellScript(ps as string[]);
    expect(script).toContain('Register-ScheduledTask');
    expect(script).toContain('Flowlight Autostart');
    expect(script).toContain('AtLogOn');
    expect(script).toContain('--autostart');
  });

  it('写注册表失败时返回 false 且记录失败日志（不能假装成功）', () => {
    spawnSyncMock.mockImplementation((_exe: string, args: string[]) =>
      args[0] === 'add' ? { status: 1, error: undefined } : { status: 0, error: undefined }
    );
    expect(applyAutoStart(true)).toBe(false);
    expect(writeLogMock).toHaveBeenCalled();
  });

  it('写入成功但回读校验失败时返回 false', () => {
    let queried = false;
    spawnSyncMock.mockImplementation((_exe: string, args: string[]) => {
      if (args[0] === 'query') {
        queried = true;
        return { status: 1, error: undefined };
      }
      return { status: 0, error: undefined };
    });
    expect(applyAutoStart(true)).toBe(false);
    expect(queried).toBe(true);
  });

  it('关闭：删除 Run 与 StartupApproved 中的值', () => {
    spawnSyncMock.mockReturnValue({ status: 0, error: undefined });
    expect(applyAutoStart(false)).toBe(true);
    const calls = spawnSyncMock.mock.calls.map((call) => call[1] as string[]);
    expect(
      calls.some((args) => args[0] === 'delete' && args[1] === RUN_KEY && args.includes('流光'))
    ).toBe(true);
    expect(
      calls.some((args) => args[0] === 'delete' && args[1] === APPROVED_KEY && args.includes('流光'))
    ).toBe(true);
    expect(calls.some((args) => args[0] === 'query')).toBe(false);
    const ps = calls.find((args) => args.includes('-EncodedCommand'));
    expect(ps).toBeTruthy();
    expect(powershellScript(ps as string[])).toContain('Unregister-ScheduledTask');
  });

  it('autoStartEnabled 以 reg query 的退出码为准', () => {
    spawnSyncMock.mockReturnValue({ status: 0, error: undefined });
    expect(autoStartEnabled()).toBe(true);
    spawnSyncMock.mockReturnValue({ status: 1, error: undefined });
    expect(autoStartEnabled()).toBe(false);
  });

  it('BSUB_USER_DATA 隔离运行时不能改本机真实开机启动项', () => {
    process.env.BSUB_USER_DATA = 'C:\\\\tmp\\\\shizi-test';
    expect(applyAutoStart(true)).toBe(false);
    expect(spawnSyncMock).not.toHaveBeenCalled();
    delete process.env.BSUB_USER_DATA;
  });
});
