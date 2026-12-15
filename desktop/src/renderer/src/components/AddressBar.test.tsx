// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TabInfo } from '../../../shared/types';
import { AddressBar } from './AddressBar';

const tab = {
  id: 't1',
  title: '视频页',
  url: 'https://www.bilibili.com/video/BV1',
  loading: false,
  active: true,
  canGoBack: true,
  canGoForward: false,
  suspended: false,
  zoom: 1.25
} as TabInfo;

function installBsub() {
  const api = {
    getSettings: vi.fn(async () => ({
      ok: true as const,
      data: { settings: { general: { searchEngine: 'bing' } }, version: '0.38.13' }
    })),
    onSettingsChanged: vi.fn(() => () => undefined),
    startAddShortcut: vi.fn(async () => ({ ok: true as const, data: { id: 's1', added: true } })),
    addSidebarPage: vi.fn(async () => ({
      ok: true as const,
      data: { page: { id: 'p1', title: 'x', url: 'https://x/' }, added: true }
    })),
    saveSettings: vi.fn(async (next: unknown) => ({ ok: true as const, data: { settings: next } })),
    navigate: vi.fn(async () => ({ ok: true as const, data: null })),
    back: vi.fn(),
    forward: vi.fn(),
    reload: vi.fn(),
    stop: vi.fn(),
    zoomReset: vi.fn(),
    listBrowseHistory: vi.fn(async () => ({
      ok: true as const,
      data: [
        { id: 1, url: 'https://www.bilibili.com/video/BV1', title: '历史里的视频', visitedAt: 1 },
        { id: 2, url: 'https://example.com/post', title: '历史文章', visitedAt: 2 }
      ]
    })),
    listBookmarks: vi.fn(async () => ({
      ok: true as const,
      data: [{ id: 3, url: 'https://example.com/book', title: '书签文章', createdAt: 3 }]
    })),
    readClipboard: vi.fn(async () => 'https://example.com/paste'),
    writeClipboard: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined),
    zoomIn: vi.fn(async () => undefined),
    zoomOut: vi.fn(async () => undefined),
    newTab: vi.fn(),
    setPlaybackRate: vi.fn(async () => ({ ok: true as const, data: 1.5 })),
    toggleMediaPanel: vi.fn(async () => undefined),
    popupMenu: vi.fn(
      async (_items: Array<{ id?: string; label?: string }>): Promise<string | null> => null
    )
  };
  Object.defineProperty(window, 'bsub', { configurable: true, value: api });
  return api;
}

function props(overrides: Record<string, unknown> = {}) {
  return {
    tab,
    bookmarked: false,
    onToggleBookmark: vi.fn(),
    onSelectionAction: vi.fn(),
    onOpenHub: vi.fn(),
    onOpenReader: vi.fn(),
    onOpenStart: vi.fn(),
    onOpenLibrary: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides
  };
}

describe('AddressBar', () => {
  beforeEach(() => installBsub());
  afterEach(cleanup);

  it('选中地址栏网址时显示划词工具条并可复制', () => {
    const onSelectionAction = vi.fn();
    const { container } = render(<AddressBar {...props({ onSelectionAction })} />);
    const input = container.querySelector('.address-field input') as HTMLInputElement;
    fireEvent.focus(input);
    input.setSelectionRange(0, 18);
    fireEvent.mouseUp(input);
    const toolbar = document.querySelector('.address-selection-toolbar') as HTMLElement;
    expect(toolbar).toBeTruthy();
    fireEvent.click(within(toolbar).getByRole('button', { name: '复制' }));
    expect(onSelectionAction).toHaveBeenCalledWith({ action: 'copy', text: expect.any(String) });
  });

  it('聚焦全选时不再弹出划词工具条', () => {
    render(<AddressBar {...props()} />);
    const input = screen.getByDisplayValue('bilibili.com/video/BV1');
    fireEvent.focus(input);
    expect(document.querySelector('.address-selection-toolbar')).toBeNull();
    // 聚焦只选中地址，不立刻弹建议、不让网页视图整块让位。
    expect(document.querySelector('.address-suggest')).toBeNull();
  });

  it('搜索、书签、历史合并成一个建议面板', async () => {
    render(<AddressBar {...props()} />);
    const input = screen.getByDisplayValue('bilibili.com/video/BV1');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'example' } });
    await screen.findByText(/书签文章/);
    expect(document.querySelectorAll('.address-suggest')).toHaveLength(1);
    expect(screen.getByText(/用必应搜索「example」/)).toBeTruthy();
    expect(screen.getByText('★ 书签文章')).toBeTruthy();
  });

  it('可以一键清空地址栏', () => {
    render(<AddressBar {...props()} />);
    const input = screen.getByDisplayValue('bilibili.com/video/BV1') as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.click(screen.getByTitle('清空地址栏'));
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
  });

  it('深色模式按钮反映状态并触发切换', () => {
    const onToggleDark = vi.fn();
    const view = render(<AddressBar {...props({ appDark: false, onToggleDark })} />);
    fireEvent.click(screen.getByTitle('切换深色模式（程序 + 网页）'));
    expect(onToggleDark).toHaveBeenCalledTimes(1);

    view.rerender(<AddressBar {...props({ appDark: true, onToggleDark })} />);
    expect(screen.getByTitle('切换浅色模式')).toBeTruthy();
  });

  it('展示紧凑 URL，并把菜单收敛为浏览器中心入口', async () => {
    render(<AddressBar {...props()} />);
    expect(screen.getByDisplayValue('bilibili.com/video/BV1')).toBeTruthy();
    fireEvent.focus(screen.getByDisplayValue('bilibili.com/video/BV1'));
    expect(screen.getByDisplayValue(tab.url)).toBeTruthy();
    fireEvent.click(screen.getByTitle('菜单'));
    const api = window.bsub as unknown as {
      popupMenu: { mock: { calls: Array<[Array<{ label?: string }>]> } };
    };
    await vi.waitFor(() => {
      const items = api.popupMenu.mock.calls.at(-1)?.[0] || [];
      const labels = items.map((item) => String(item.label || ''));
      // 历史、书签、下载、标签页直接作为一级菜单项，不再收进「浏览器中心」。
      for (const label of ['历史记录', '书签', '下载', '标签页']) {
        expect(labels).toContain(label);
      }
    });
  });

  it('按前后退/刷新调用 IPC，无历史时禁用', () => {
    const api = installBsub();
    render(<AddressBar {...props()} />);
    expect((screen.getByTitle(/后退/) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTitle(/前进/) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTitle(/后退/));
    fireEvent.click(screen.getByTitle('刷新'));
    expect(api.back).toHaveBeenCalled();
    expect(api.reload).toHaveBeenCalled();
  });

  it('输入地址回车导航，Esc 复原', () => {
    const api = installBsub();
    render(<AddressBar {...props()} />);
    const input = screen.getByDisplayValue('bilibili.com/video/BV1');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'BV1xx411c7mD' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(api.navigate).toHaveBeenCalledWith('BV1xx411c7mD');

    fireEvent.change(input, { target: { value: '临时输入' } });
    // 第一次 Esc 只收起建议，第二次才放弃编辑并复原地址。
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByDisplayValue('临时输入')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.getByDisplayValue('bilibili.com/video/BV1')).toBeTruthy();
  });

  it('书签、起始页与菜单项回调', async () => {
    const api = installBsub();
    const p = props({ bookmarked: true });
    render(<AddressBar {...p} />);

    fireEvent.click(screen.getByTitle(/编辑书签/));
    expect(p.onToggleBookmark).toHaveBeenCalled();

    fireEvent.click(screen.getByTitle('主页'));
    expect(p.onOpenStart).toHaveBeenCalled();

    fireEvent.click(screen.getByTitle(/^工作台：/));
    expect(p.onOpenLibrary).toHaveBeenCalled();

    // 菜单走系统菜单：用 popupMenu 的返回值驱动回调。
    api.popupMenu.mockResolvedValueOnce('history');
    fireEvent.click(screen.getByTitle('菜单'));
    await vi.waitFor(() => expect(p.onOpenHub).toHaveBeenCalledWith('history'));

    api.popupMenu.mockResolvedValueOnce('reader');
    fireEvent.click(screen.getByTitle('菜单'));
    await vi.waitFor(() => expect(p.onOpenReader).toHaveBeenCalled());

    fireEvent.click(screen.getByTitle('设置'));
    expect(p.onOpenSettings).toHaveBeenCalled();
  });

  it('顶部按钮把当前页收藏为起始页网址', async () => {
    const api = installBsub();
    render(<AddressBar {...props()} />);
    fireEvent.click(screen.getByTitle('添加到起始页'));
    await vi.waitFor(() =>
      expect(api.startAddShortcut).toHaveBeenCalledWith({
        url: 'https://www.bilibili.com/video/BV1',
        title: '视频页'
      })
    );
    await vi.waitFor(() => expect(screen.getByTitle('已添加到起始页')).toBeTruthy());
  });

  it('倍速按钮展示当前倍速并打开页内面板', () => {
    const api = installBsub();
    render(<AddressBar {...props({ tab: { ...tab, playbackRate: 1.5 } })} />);
    const button = screen.getByTitle(/播放速度 1\.5×/);
    fireEvent.click(button);
    expect(api.toggleMediaPanel).toHaveBeenCalled();
  });

  it('没有标签页时阅读模式与书签禁用', () => {
    render(<AddressBar {...props({ tab: null, bookmarked: false })} />);
    expect((screen.getByTitle(/收藏此页/) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTitle('主页')).toBeTruthy();
  });

  it('聚焦后给出历史建议，方向键与回车打开', async () => {
    const api = installBsub();
    render(<AddressBar {...props()} />);
    const input = screen.getByDisplayValue('bilibili.com/video/BV1');
    fireEvent.focus(input);
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    const first = await screen.findByText('历史文章', undefined, { timeout: 2000 });
    expect(api.listBrowseHistory).toHaveBeenCalled();
    expect(screen.getByText('历史文章')).toBeTruthy();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(api.navigate).toHaveBeenCalledWith('https://www.bilibili.com/video/BV1');
    expect(first).toBeTruthy();
  });

  it('没有建议时回车仍然按地址导航', () => {
    const api = installBsub();
    render(<AddressBar {...props()} />);
    const input = screen.getByDisplayValue('bilibili.com/video/BV1');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'example.org' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(api.navigate).toHaveBeenCalledWith('example.org');
  });
});


describe('AddressBar 搜索引擎', () => {
  afterEach(cleanup);

  it('可以切换并写回设置', async () => {
    const api = installBsub();
    render(<AddressBar {...props()} />);
    fireEvent.click(screen.getByTitle('切换搜索引擎'));
    fireEvent.click(screen.getByText('Google'));
    await vi.waitFor(() =>
      expect(api.saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          general: expect.objectContaining({ searchEngine: 'google' })
        })
      )
    );
  });
});

describe('AddressBar 原生菜单', () => {
  afterEach(cleanup);

  it('工具栏配置可以隐藏顶部按钮', () => {
    installBsub();
    render(
      <AddressBar
        {...props()}
        toolbar={{
          back: false,
          forward: false,
          reload: false,
          engine: false,
          speed: false,
          zoom: false,
          bookmark: false,
          startFavorite: false,
          library: false,
          home: false,
          downloads: false,
          dark: false,
          settings: false,
          menu: true,
          order: [],
          hidden: [
            'speed',
            'zoom',
            'bookmark',
            'startFavorite',
            'library',
            'home',
            'downloads',
            'dark',
            'settings'
          ]
        }}
      />
    );
    for (const title of [
      '后退',
      '前进',
      '刷新',
      '切换搜索引擎',
      '添加到起始页',
      '工作台：资料库 / 成片',
      '主页',
      '设置'
    ]) {
      expect(screen.queryByTitle(title)).toBeNull();
    }
  });

  it('有 popupMenu 时走系统菜单，选中后派发动作', async () => {
    const api = installBsub();
    api.popupMenu.mockResolvedValue('bookmarks');
    const p = props();
    const { container } = render(<AddressBar {...p} />);
    fireEvent.click(container.querySelector('button[title="菜单"]') as HTMLElement);
    await vi.waitFor(() => expect(api.popupMenu).toHaveBeenCalled());
    expect(p.onOpenHub).toHaveBeenCalledWith('bookmarks');
  });
});
