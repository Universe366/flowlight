// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TransferFiles, sortTransferEntries, type TransferEntryView } from './TransferFiles';

const entries: TransferEntryView[] = [
  { key: 'b', name: 'b.txt', kind: 'file', size: 200, modifiedAt: 2000, isImage: false, path: 'C:/b.txt' },
  { key: 'a', name: 'a.txt', kind: 'file', size: 100, modifiedAt: 1000, isImage: false, path: 'C:/a.txt' },
  { key: 'f', name: 'folder', kind: 'folder', size: 0, modifiedAt: 500, isImage: false, path: 'C:/folder' }
];

const baseProps = {
  layout: 'list' as const,
  sortKey: 'name' as const,
  sortDir: 'asc' as const,
  onSort: () => undefined,
  selectedKeys: [] as string[],
  onSelect: () => undefined,
  onDragStart: () => undefined,
  renamingKey: null,
  renameValue: '',
  onRenameChange: () => undefined,
  onRenameCommit: () => undefined,
  onRenameCancel: () => undefined,
  onOpen: () => undefined,
  onMenu: () => undefined,
  empty: null
};

describe('TransferFiles', () => {
  afterEach(cleanup);

  it('把文件夹排在文件前面，并按名称自然排序', () => {
    expect(sortTransferEntries(entries, 'name', 'asc').map((entry) => entry.name)).toEqual([
      'folder',
      'a.txt',
      'b.txt'
    ]);
    expect(sortTransferEntries(entries, 'size', 'desc').map((entry) => entry.name)).toEqual([
      'folder',
      'b.txt',
      'a.txt'
    ]);
  });

  it('列表视图渲染名称、类型、大小，双击打开', () => {
    const onOpen = vi.fn();
    const { container } = render(<TransferFiles {...baseProps} entries={entries} onOpen={onOpen} />);
    expect(screen.getByText('a.txt')).toBeTruthy();
    expect(screen.getAllByText('TXT 文件')).toHaveLength(2);
    expect(screen.getByText('100 B')).toBeTruthy();

    fireEvent.doubleClick(container.querySelectorAll('.transfer-file-row')[1]);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onOpen.mock.calls[0][0].name).toBe('a.txt');
  });

  it('双击文件夹同样触发打开，交给上层原地进入', () => {
    const onOpen = vi.fn();
    const { container } = render(<TransferFiles {...baseProps} entries={entries} onOpen={onOpen} />);
    fireEvent.doubleClick(container.querySelectorAll('.transfer-file-row')[0]);
    expect(onOpen.mock.calls[0][0].kind).toBe('folder');
  });

  it('重命名输入框回车提交、Esc 取消', () => {
    const onRenameCommit = vi.fn();
    const onRenameCancel = vi.fn();
    const onRenameChange = vi.fn();
    const { container } = render(
      <TransferFiles
        {...baseProps}
        entries={entries}
        renamingKey="a"
        renameValue="新名字.txt"
        onRenameChange={onRenameChange}
        onRenameCommit={onRenameCommit}
        onRenameCancel={onRenameCancel}
      />
    );
    const input = container.querySelector('.transfer-rename-input') as HTMLInputElement;
    expect(input.value).toBe('新名字.txt');
    fireEvent.change(input, { target: { value: '改过.txt' } });
    expect(onRenameChange).toHaveBeenCalledWith('改过.txt');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRenameCommit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onRenameCancel).toHaveBeenCalledTimes(1);
  });

  it('网格视图渲染卡片与更多按钮', () => {
    const onMenu = vi.fn();
    const { container } = render(
      <TransferFiles {...baseProps} layout="grid" entries={entries} onMenu={onMenu} />
    );
    expect(container.querySelectorAll('.transfer-file-card')).toHaveLength(3);
    fireEvent.click(container.querySelector('.transfer-file-more') as HTMLElement);
    expect(onMenu).toHaveBeenCalled();
    expect(onMenu.mock.calls[0][0].name).toBe('folder');
  });

  it('支持多选高亮与拖出回调', () => {
    const onSelect = vi.fn();
    const onDragStart = vi.fn();
    const { container } = render(
      <TransferFiles
        {...baseProps}
        entries={entries}
        selectedKeys={['a']}
        onSelect={onSelect}
        onDragStart={onDragStart}
      />
    );
    const rows = container.querySelectorAll('.transfer-file-row');
    expect(rows[1].className).toContain('is-selected');
    fireEvent.click(rows[2], { ctrlKey: true });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0].name).toBe('b.txt');
    fireEvent.dragStart(rows[2]);
    expect(onDragStart).toHaveBeenCalledTimes(1);
  });

  it('收藏条目显示星标', () => {
    const favoriteEntries = [
      { ...entries[0], item: { ...(entries[0].item || {}), favorite: true } as never }
    ];
    const { container } = render(<TransferFiles {...baseProps} entries={favoriteEntries} />);
    expect(container.querySelector('.transfer-favorite-mark')).toBeTruthy();
  });
});
