import { describe, expect, it, vi } from 'vitest';

const { fromWebContents } = vi.hoisted(() => ({ fromWebContents: vi.fn() }));

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: (sender: unknown) => fromWebContents(sender) }
}));

import { dialogParent, type IpcContext } from './shared';

function windowStub(destroyed = false) {
  return { isDestroyed: () => destroyed } as never;
}

describe('dialogParent —— 独立窗口里的对话框要挂在发起调用的窗口上', () => {
  it('优先使用发送 IPC 的设置窗口（而不是主窗口）', () => {
    const sender = windowStub();
    const main = windowStub();
    fromWebContents.mockReturnValueOnce(sender);
    const event = { sender: {} } as never;
    expect(dialogParent({ win: main } as unknown as IpcContext, event)).toBe(sender);
  });

  it('拿不到发送窗口时回退主窗口', () => {
    const main = windowStub();
    fromWebContents.mockReturnValueOnce(null);
    expect(
      dialogParent({ win: main } as unknown as IpcContext, { sender: {} } as never)
    ).toBe(main);
  });

  it('发送窗口已经销毁时回退主窗口', () => {
    const main = windowStub();
    fromWebContents.mockReturnValueOnce(windowStub(true));
    expect(
      dialogParent({ win: main } as unknown as IpcContext, { sender: {} } as never)
    ).toBe(main);
  });

  it('没有 event 时也能安全回退', () => {
    const main = windowStub();
    expect(dialogParent({ win: main } as unknown as IpcContext)).toBe(main);
  });
});
