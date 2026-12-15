// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppSettings } from '../../../../shared/types';
import { AddressSearchGroup } from './AddressSearchGroup';
import { AppearanceGroup } from './AppearanceGroup';
import { ReadingGroup } from './ReadingGroup';
import { SessionsGroup } from './SessionsGroup';

const value = {
  theme: 'system',
  closeToTray: true,
  suspendMinutes: 5,
  cacheSubtitles: true,
  subtitleCacheDays: 30,
  fontScale: 1,
  sidebarWidth: 300,
  sidebarPosition: 'left',
  sidebarCollapsed: false,
  autoFollow: true,
  wizardDone: false,
  restoreSession: true,
  selectionToolbar: true,
  searchEngine: 'bilibili',
  searchEngineCustom: '',
  verticalTabs: false,
  petEnabled: false,
  petX: 0,
  petY: 0
} as AppSettings['general'];

function props(overrides: Record<string, unknown> = {}) {
  return { value, onChange: vi.fn(), ...overrides };
}

function Groups({ value, onChange }: { value: AppSettings['general']; onChange: (patch: Partial<AppSettings['general']>) => void }) {
  return (
    <>
      <AppearanceGroup value={value} onChange={onChange} />
      <SessionsGroup value={value} onChange={onChange} />
      <AddressSearchGroup value={value} onChange={onChange} />
      <ReadingGroup value={value} onChange={onChange} />
    </>
  );
}

describe('GeneralSection', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('渲染主题与界面密度', () => {
    render(<Groups {...props()} />);
    expect(
      screen.getByRole('button', { name: '主题：跟随系统' }).getAttribute('aria-pressed')
    ).toBe('true');
    expect(screen.getByRole('button', { name: '舒适' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('切换主题、密度与开关都回传局部补丁', () => {
    const p = props();
    render(<Groups {...p} />);
    fireEvent.click(screen.getByRole('button', { name: '主题：深色' }));
    expect(p.onChange).toHaveBeenCalledWith({ theme: 'dark' });
    fireEvent.click(screen.getByRole('button', { name: '紧凑' }));
    expect(p.onChange).toHaveBeenCalledWith({ density: 'compact' });
    fireEvent.click(screen.getByLabelText('关闭窗口时缩到托盘'));
    expect(p.onChange).toHaveBeenCalledWith({ closeToTray: false });
  });

  it('垂直标签栏开关回传补丁', () => {
    const p = props();
    render(<Groups {...p} />);
    fireEvent.click(screen.getByLabelText(/垂直标签栏/));
    expect(p.onChange).toHaveBeenCalledWith({ verticalTabs: true });
  });

  it('关闭字幕缓存后隐藏天数输入', () => {
    const p = props({ value: { ...value, cacheSubtitles: false } });
    render(<Groups {...p} />);
    expect(screen.queryByText(/字幕缓存天数/)).toBeNull();
  });

  it('高级外观默认折叠，展开后可调圆角、字号与动效', () => {
    render(<Groups {...props()} />);
    expect(screen.queryByLabelText('界面圆角')).toBeNull();
    expect(screen.queryByLabelText('界面字号')).toBeNull();
    expect(screen.queryByLabelText('侧栏宽度')).toBeNull();
    expect(screen.getByLabelText(/液态玻璃/)).toBeTruthy();

    fireEvent.click(screen.getByText('高级外观'));
    expect(screen.getByLabelText(/界面圆角/)).toBeTruthy();
    expect(screen.getByLabelText(/界面字号/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('界面动效'));
  });

  it('液态玻璃开关回传补丁', () => {
    const p = props();
    render(<Groups {...p} />);
    fireEvent.click(screen.getByLabelText(/液态玻璃/));
    expect(p.onChange).toHaveBeenCalledWith({ uiGlass: false });
  });
});
