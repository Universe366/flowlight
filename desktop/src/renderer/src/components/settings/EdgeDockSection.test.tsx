// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { AppSettings } from '../../../../shared/types';
import { EdgeDockSection } from './EdgeDockSection';

const value = {
  edgeDock: true,
  edgeDockIconVisible: true,
  edgeDockIconOpacity: 0.55,
  edgeDockIconPeek: true,
  edgeDockDoubleClick: true,
  startSurface: 'main',
  companionEdgeDock: true,
  companionDockEdge: 'right'
} as AppSettings['general'];

describe('EdgeDockSection', () => {
  afterEach(cleanup);

  it('主开关同时写 edgeDock 与 edgeDockIconVisible', () => {
    const onChange = vi.fn();
    render(<EdgeDockSection value={value} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('启用贴边图标'));
    expect(onChange).toHaveBeenCalledWith({
      edgeDock: false,
      edgeDockIconVisible: false
    });
  });

  it('双击开关回传局部补丁', () => {
    const onChange = vi.fn();
    render(<EdgeDockSection value={value} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('双击图标展开主窗口'));
    expect(onChange).toHaveBeenCalledWith({ edgeDockDoubleClick: false });
  });

  it('贴边收起草稿回传 companionEdgeDock', () => {
    const onChange = vi.fn();
    render(<EdgeDockSection value={value} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('贴边收起为细边'));
    expect(onChange).toHaveBeenCalledWith({ companionEdgeDock: false });
  });

  it('使用方式预设一次写入启动面与贴边', () => {
    const onChange = vi.fn();
    render(<EdgeDockSection value={value} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '随身助手' }));
    expect(onChange).toHaveBeenCalledWith({
      startSurface: 'companion',
      companionEdgeDock: true
    });
    fireEvent.click(screen.getByRole('button', { name: '完整浏览器' }));
    expect(onChange).toHaveBeenCalledWith({
      startSurface: 'main',
      companionEdgeDock: true
    });
  });

  it('关闭贴边后停靠边选择被禁用', () => {
    render(<EdgeDockSection value={{ ...value, companionEdgeDock: false }} onChange={vi.fn()} />);
    expect((screen.getByLabelText('随身窗口停靠边') as HTMLSelectElement).disabled).toBe(true);
  });
});
