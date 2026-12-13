import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareQuitReminders } from './quitReminders';

/**
 * 退出提醒助手的启动参数回归。
 *
 * 打包后 app.getAppPath() 是 resources/app.asar（文件，不是目录），
 * 曾经被当成 spawn 的 cwd，导致异步 ENOENT + 未捕获异常，退出时弹报错窗口。
 */

const mocks = vi.hoisted(() => {
  const spawn = vi.fn(() => ({
    on: vi.fn(),
    unref: vi.fn()
  }));
  return {
    spawn,
    userData: '',
    listAgendaItems: vi.fn(),
    getFocusState: vi.fn()
  };
});

vi.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: (name: string) => (name === 'userData' ? mocks.userData : ''),
    getAppPath: () => 'C:/Program Files/shizi/resources/app.asar',
    getAppUserModelId: () => 'com.shizi.desktop'
  },
  Notification: class {
    static isSupported() {
      return false;
    }
    on() {}
    show() {}
  }
}));

vi.mock('node:child_process', () => ({ spawn: mocks.spawn }));
vi.mock('./library/agenda', () => ({ listAgendaItems: mocks.listAgendaItems }));
vi.mock('./library/focus', () => ({ getFocusState: mocks.getFocusState }));

describe('prepareQuitReminders', () => {
  beforeEach(() => {
    mocks.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'shizi-quit-'));
    mocks.spawn.mockClear();
    mocks.listAgendaItems.mockReturnValue([
      {
        id: 1,
        kind: 'countdown',
        title: '计时 5 分钟',
        startAt: null,
        endAt: Date.now() + 5 * 60_000,
        done: false,
        startNotified: false,
        endNotified: false,
        leadMinutes: 0
      }
    ]);
    mocks.getFocusState.mockReturnValue({ running: false, remainingMs: 0, mode: 'timer' });
  });

  afterEach(() => {
    fs.rmSync(mocks.userData, { recursive: true, force: true });
  });

  it('打包版用 userData 作为 cwd，而不是 app.asar 文件路径', () => {
    const count = prepareQuitReminders();
    expect(count).toBe(1);
    expect(mocks.spawn).toHaveBeenCalledTimes(1);
    const [, , options] = mocks.spawn.mock.calls[0] as unknown as [
      string,
      string[],
      { cwd: string }
    ];
    expect(options.cwd).toBe(mocks.userData);
    expect(options.cwd.endsWith('app.asar')).toBe(false);
    const child = mocks.spawn.mock.results[0].value as { on: ReturnType<typeof vi.fn> };
    // 必须监听 error：否则 spawn 失败会变成未捕获异常。
    expect(child.on).toHaveBeenCalledWith('error', expect.any(Function));
  });
});
