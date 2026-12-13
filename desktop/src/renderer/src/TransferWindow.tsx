import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileText,
  FolderOpen,
  Grid2X2,
  Home,
  Image as ImageIcon,
  LayoutList,
  Loader2,
  Minus,
  Search,
  RefreshCw,
  Share2,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { Result } from '../../shared/types';
import type {
  TransferApi,
  TransferBrowseEntry,
  TransferBrowseResult,
  TransferItem,
  TransferRoot,
  TransferShareState
} from '../../shared/transfer';
import { ConfirmDialog } from './components/ConfirmDialog';
import './transfer.css';

/**
 * 文件中转站独立窗口（?window=transfer）。
 *
 * 只通过 window.bsub 调主进程；bridge() 用 Partial 兜底，接线未完成时给出明确提示而不是白屏。
 */

interface Toast {
  kind: 'ok' | 'error';
  text: string;
}

function bridge(): Partial<TransferApi> {
  return (window as unknown as { bsub?: Partial<TransferApi> }).bsub || {};
}

async function invoke<T>(
  run: (() => Promise<Result<T>>) | undefined,
  missing: string
): Promise<Result<T>> {
  if (typeof run !== 'function') return { ok: false, error: missing };
  try {
    return await run();
  } catch (error) {
    return { ok: false, error: (error as Error)?.message || String(error) };
  }
}

function formatSize(bytes: number): string {
  const value = Math.max(0, Math.round(Number(bytes) || 0));
  if (value < 1024) return value + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return (size >= 10 ? Math.round(size) : size.toFixed(1)) + ' ' + units[unit];
}

function formatTime(ms: number): string {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 打包后 file:// 里可能拿不到 clipboard API，退回 execCommand
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    document.body.removeChild(area);
    return done;
  } catch {
    return false;
  }
}

export function TransferWindow({ embedded = false }: { embedded?: boolean }) {
  const [items, setItems] = useState<TransferItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [share, setShare] = useState<TransferShareState>({
    running: false,
    urls: [],
    port: 0,
    token: ''
  });
  const [shareBusy, setShareBusy] = useState(false);
  const [preview, setPreview] = useState<TransferItem | null>(null);
  const [removing, setRemoving] = useState<TransferItem | null>(null);
  const [clearing, setClearing] = useState(false);
  const [layout, setLayout] = useState<'grid' | 'list'>(() =>
    localStorage.getItem('transfer-layout') === 'list' ? 'list' : 'grid'
  );
  const [filter, setFilter] = useState<'all' | 'image' | 'file' | 'folder'>('all');
  const [query, setQuery] = useState('');
  const [qr, setQr] = useState('');
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browse, setBrowse] = useState<TransferBrowseResult | null>(null);
  const [roots, setRoots] = useState<TransferRoot[]>([]);
  const [browseBusy, setBrowseBusy] = useState(false);
  const [anyPreview, setAnyPreview] = useState<{ name: string; path: string; dataUrl: string } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((kind: Toast['kind'], text: string) => {
    setToast({ kind, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(
      () => setToast(null),
      kind === 'error' ? 5200 : 2600
    );
  }, []);

  useEffect(() => {
    document.documentElement.classList.add('is-transfer-window');
    return () => {
      document.documentElement.classList.remove('is-transfer-window');
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const reload = useCallback(
    async (silent = false) => {
      const api = bridge();
      if (!silent) setLoading(true);
      const res = await invoke(
        api.transferList ? () => api.transferList!() : undefined,
        '缺少 transferList：preload 还没接线'
      );
      setLoading(false);
      if (res.ok) setItems(res.data);
      else showToast('error', res.error);
    },
    [showToast]
  );

  const refreshShare = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferShareState ? () => api.transferShareState!() : undefined,
      '缺少 transferShareState'
    );
    if (res.ok) setShare(res.data);
  }, []);

  useEffect(() => {
    void reload();
    void refreshShare();
  }, [reload, refreshShare]);

  useEffect(() => {
    localStorage.setItem('transfer-layout', layout);
  }, [layout]);

  useEffect(() => {
    if (!share.running || !share.urls[0]) {
      setQr('');
      return;
    }
    let alive = true;
    const api = bridge();
    void invoke(
      api.transferShareQr ? () => api.transferShareQr!(share.urls[0]) : undefined,
      '缺少 transferShareQr'
    )
      .then((res) => {
        if (!alive) return;
        if (res.ok) setQr(res.data.dataUrl);
        else {
          console.warn('[transfer] 二维码生成失败：' + res.error);
          setQr('');
        }
      })
      .catch(() => {
        if (alive) setQr('');
      });
    return () => {
      alive = false;
    };
  }, [share.running, share.urls[0]]);

  useEffect(() => {
    const off = bridge().onTransferChanged?.(() => {
      void reload(true);
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, [reload]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPreview(null);
      setAnyPreview(null);
      setBrowserOpen(false);
      setRemoving(null);
      setClearing(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    // 拖到窗口外的文件不应该让窗口跳去打开这个文件。
    const prevent = (event: globalThis.DragEvent) => event.preventDefault();
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  const addPaths = useCallback(
    async (paths: string[]) => {
      const clean = paths.map((item) => String(item || '').trim()).filter(Boolean);
      if (!clean.length) {
        showToast('error', '没有识别到文件路径，试试用上面的按钮选择');
        return;
      }
      const api = bridge();
      setBusy('正在复制到中转站…');
      const res = await invoke(
        api.transferAdd ? () => api.transferAdd!(clean) : undefined,
        '缺少 transferAdd：preload 还没接线'
      );
      setBusy('');
      await reload(true);
      if (!res.ok) showToast('error', res.error);
      else if (res.data.length) showToast('ok', '已加入 ' + res.data.length + ' 项');
      else showToast('ok', '没有新增内容');
    },
    [reload, showToast]
  );

  const pick = useCallback(
    async (kind: 'files' | 'folder') => {
      const api = bridge();
      setBusy(kind === 'files' ? '正在复制文件…' : '正在复制文件夹…');
      const res =
        kind === 'files'
          ? await invoke(
              api.transferPickFiles ? () => api.transferPickFiles!() : undefined,
              '缺少 transferPickFiles：preload 还没接线'
            )
          : await invoke(
              api.transferPickFolder ? () => api.transferPickFolder!() : undefined,
              '缺少 transferPickFolder：preload 还没接线'
            );
      setBusy('');
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      await reload(true);
      if (res.data.length) showToast('ok', '已加入 ' + res.data.length + ' 项');
    },
    [reload, showToast]
  );

  const runItem = useCallback(
    async (mode: 'open' | 'reveal', item: TransferItem) => {
      const api = bridge();
      setBusy(mode === 'open' ? '正在打开…' : '正在定位…');
      const res =
        mode === 'open'
          ? await invoke(
              api.transferOpen ? () => api.transferOpen!(item.id) : undefined,
              '缺少 transferOpen'
            )
          : await invoke(
              api.transferReveal ? () => api.transferReveal!(item.id) : undefined,
              '缺少 transferReveal'
            );
      setBusy('');
      if (!res.ok) showToast('error', res.error);
    },
    [showToast]
  );

  const copyItemPath = useCallback(
    async (item: TransferItem, target: 'stored' | 'original') => {
      const api = bridge();
      const res = await invoke(
        api.transferCopyPath ? () => api.transferCopyPath!(item.id, target) : undefined,
        '缺少 transferCopyPath'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      if (!res.data) {
        showToast('error', target === 'original' ? '这条是局域网上传，没有原路径' : '没有可复制的路径');
        return;
      }
      showToast('ok', target === 'original' ? '已复制原路径' : '已复制暂存路径');
    },
    [showToast]
  );

  const confirmRemove = useCallback(async () => {
    const item = removing;
    setRemoving(null);
    if (!item) return;
    const api = bridge();
    setBusy('正在删除…');
    const res = await invoke(
      api.transferRemove ? () => api.transferRemove!(item.id) : undefined,
      '缺少 transferRemove'
    );
    setBusy('');
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    showToast('ok', '已删除');
    await reload(true);
  }, [reload, removing, showToast]);

  const confirmClear = useCallback(async () => {
    setClearing(false);
    const api = bridge();
    setBusy('正在清空…');
    const res = await invoke(
      api.transferClear ? () => api.transferClear!() : undefined,
      '缺少 transferClear'
    );
    setBusy('');
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    showToast('ok', '中转站已清空');
    await reload(true);
  }, [reload, showToast]);

  const toggleShare = useCallback(async () => {
    const api = bridge();
    setShareBusy(true);
    if (share.running) {
      const res = await invoke(
        api.transferStopShare ? () => api.transferStopShare!() : undefined,
        '缺少 transferStopShare'
      );
      setShareBusy(false);
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      setShare({ running: false, urls: [], port: 0, token: '' });
      showToast('ok', '已停止局域网上传');
      return;
    }
    const res = await invoke(
      api.transferStartShare ? () => api.transferStartShare!() : undefined,
      '缺少 transferStartShare'
    );
    setShareBusy(false);
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    setShare({
      running: true,
      urls: res.data.urls,
      port: res.data.port,
      token: res.data.token
    });
    showToast(
      res.data.urls.length ? 'ok' : 'error',
      res.data.urls.length
        ? '已开启：手机连同一个 WiFi 打开地址即可'
        : '服务已开启，但没找到局域网地址'
    );
  }, [share.running, showToast]);

  const copyShareUrl = useCallback(
    async (url: string) => {
      const copied = await copyText(url);
      showToast(copied ? 'ok' : 'error', copied ? '已复制地址' : '复制失败，请手动选中地址');
    },
    [showToast]
  );

  const loadBrowse = useCallback(
    async (target?: string) => {
      const api = bridge();
      setBrowseBusy(true);
      const res = await invoke(
        api.transferBrowse ? () => api.transferBrowse!(target) : undefined,
        '缺少 transferBrowse'
      );
      setBrowseBusy(false);
      if (res.ok) setBrowse(res.data);
      else showToast('error', res.error);
    },
    [showToast]
  );

  const openBrowser = useCallback(async () => {
    setBrowserOpen(true);
    const api = bridge();
    if (!roots.length) {
      const res = await invoke(
        api.transferRoots ? () => api.transferRoots!() : undefined,
        '缺少 transferRoots'
      );
      if (res.ok) setRoots(res.data);
    }
    if (!browse) await loadBrowse();
  }, [browse, loadBrowse, roots.length]);

  const openBrowserAt = useCallback(
    async (target: string) => {
      setBrowserOpen(true);
      const api = bridge();
      if (!roots.length) {
        const res = await invoke(
          api.transferRoots ? () => api.transferRoots!() : undefined,
          '缺少 transferRoots'
        );
        if (res.ok) setRoots(res.data);
      }
      await loadBrowse(target);
    },
    [loadBrowse, roots.length]
  );

  const previewAny = useCallback(
    async (entry: TransferBrowseEntry) => {
      if (!entry.isImage) return;
      const api = bridge();
      const res = await invoke(
        api.transferPreviewPath ? () => api.transferPreviewPath!(entry.path) : undefined,
        '缺少 transferPreviewPath'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      if (!res.data) {
        showToast('error', '这张图暂时无法预览');
        return;
      }
      setAnyPreview({ name: entry.name, path: entry.path, dataUrl: res.data.dataUrl });
    },
    [showToast]
  );

  const runAnyPath = useCallback(
    async (mode: 'open' | 'reveal', target: string) => {
      const api = bridge();
      const res = await invoke(
        mode === 'open'
          ? api.transferOpenPath
            ? () => api.transferOpenPath!(target)
            : undefined
          : api.transferRevealPath
            ? () => api.transferRevealPath!(target)
            : undefined,
        mode === 'open' ? '缺少 transferOpenPath' : '缺少 transferRevealPath'
      );
      if (!res.ok) showToast('error', res.error);
    },
    [showToast]
  );

  const minimize = useCallback(() => {
    const api = bridge();
    void invoke(
      api.transferMinimize ? () => api.transferMinimize!() : undefined,
      '缺少 transferMinimize'
    );
  }, []);

  const closeWindow = useCallback(() => {
    const api = bridge();
    if (typeof api.transferClose === 'function') {
      void api.transferClose().catch(() => undefined);
      return;
    }
    window.close();
  }, []);

  const onDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  }, []);

  const onDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setDragging(false);
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      const api = bridge();
      const paths: string[] = [];
      for (const file of Array.from(event.dataTransfer.files || [])) {
        const path = api.filePath ? api.filePath(file) : '';
        if (path) paths.push(path);
      }
      void addPaths(paths);
    },
    [addPaths]
  );

  const totalSize = useMemo(
    () => items.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
    [items]
  );

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'image' && !item.isImage) return false;
      if (filter === 'file' && item.kind !== 'file') return false;
      if (filter === 'folder' && item.kind !== 'folder') return false;
      if (!needle) return true;
      return item.name.toLowerCase().includes(needle);
    });
  }, [items, filter, query]);

  return (
    <div
      className={'transfer' + (dragging ? ' is-dragging' : '') + (embedded ? ' is-embedded' : '')}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {!embedded ? (
      <header className="transfer-bar">
        <span className="transfer-brand">
          <Share2 size={14} />
          文件中转站
        </span>
        <span className="transfer-bar-count">
          {items.length ? items.length + ' 项 · ' + formatSize(totalSize) : '空'}
        </span>
        <span className="transfer-bar-spacer" />
        {busy ? (
          <span className="transfer-busy">
            <Loader2 size={13} className="transfer-spin" />
            {busy}
          </span>
        ) : null}
        <button className="transfer-win" type="button" title="最小化" onClick={minimize}>
          <Minus size={14} />
        </button>
        <button
          className="transfer-win is-close"
          type="button"
          title="关闭"
          onClick={closeWindow}
        >
          <X size={14} />
        </button>
      </header>
      ) : null}

      <div className="transfer-body">
        <section className={'transfer-drop' + (dragging ? ' is-active' : '')}>
          <div className="transfer-drop-text">
            <span className="transfer-drop-icon">
              <Upload size={18} />
            </span>
            <div>
              <strong>把图片、文件或文件夹拖到这里</strong>
              <p>会复制一份到本机中转目录，原文件不受影响</p>
            </div>
          </div>
          <div className="transfer-drop-actions">
            <button
              className="transfer-btn primary"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void pick('files')}
            >
              选择文件
            </button>
            <button
              className="transfer-btn"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void pick('folder')}
            >
              选择文件夹
            </button>
            <button className="transfer-btn" type="button" onClick={() => void openBrowser()}>
              <FolderOpen size={13} /> 本机文件
            </button>
          </div>
        </section>

        <section className={'transfer-share' + (share.running ? ' is-on' : '')}>
          <div className="transfer-share-head">
            <div className="transfer-share-title">
              <Share2 size={15} />
              <div>
                <strong>局域网上传 / 下载</strong>
                <p>同一个 WiFi / 局域网，不经过云端；手机或另一台电脑打开地址即可</p>
              </div>
            </div>
            <button
              className={'transfer-btn' + (share.running ? '' : ' primary')}
              type="button"
              disabled={shareBusy}
              onClick={() => void toggleShare()}
            >
              {shareBusy ? '处理中…' : share.running ? '停止' : '开启'}
            </button>
          </div>
          {share.running ? (
            <div className="transfer-share-body">
              {qr ? (
                <div className="transfer-qr">
                  <img src={qr} alt="局域网上传地址二维码" />
                  <span>手机扫码直接打开</span>
                </div>
              ) : null}
              {share.urls.length ? (
                share.urls.map((url) => (
                  <div className="transfer-url" key={url}>
                    <code>{url}</code>
                    <button
                      className="transfer-icon"
                      type="button"
                      title="复制地址"
                      onClick={() => void copyShareUrl(url)}
                    >
                      <Copy size={13} />
                    </button>
                  </div>
                ))
              ) : (
                <p className="transfer-warn">
                  <AlertCircle size={13} />
                  没有检测到局域网地址，请确认这台电脑已连上 WiFi 或网线。
                </p>
              )}
              <p className="transfer-hint">
                地址里的 <code>t=</code> 是本次访问令牌，只发给信任的人；关闭窗口会自动停止服务。
              </p>
            </div>
          ) : null}
        </section>

        <section className={'transfer-list layout-' + layout}>
          <div className="transfer-list-head">
            <span>中转站</span>
            <button
              className="transfer-link"
              type="button"
              disabled={loading}
              onClick={() => void reload()}
            >
              <RefreshCw size={12} /> 刷新
            </button>
            <button
              className="transfer-link danger"
              type="button"
              disabled={!items.length}
              onClick={() => setClearing(true)}
            >
              <Trash2 size={12} /> 清空
            </button>
          </div>

          <div className="transfer-tools">
            <div className="transfer-filters">
              {([
                ['all', '全部'],
                ['image', '图片'],
                ['file', '文件'],
                ['folder', '文件夹']
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={'transfer-chip' + (filter === id ? ' is-active' : '')}
                  onClick={() => setFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="transfer-search">
              <Search size={12} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索名称"
              />
            </label>
            <div className="transfer-view-toggle">
              <button
                type="button"
                className={layout === 'grid' ? 'is-active' : ''}
                title="网格"
                onClick={() => setLayout('grid')}
              >
                <Grid2X2 size={13} />
              </button>
              <button
                type="button"
                className={layout === 'list' ? 'is-active' : ''}
                title="列表"
                onClick={() => setLayout('list')}
              >
                <LayoutList size={13} />
              </button>
            </div>
          </div>

          {loading && !items.length ? <p className="transfer-placeholder">正在读取…</p> : null}

          {!loading && !items.length ? (
            <div className="transfer-empty">
              <span className="transfer-empty-icon">
                <Upload size={22} />
              </span>
              <strong>中转站还是空的</strong>
              <p>拖进图片、文件或文件夹，或者点上面的按钮选择。</p>
              <p>复制进来的内容可以随时预览、打开、定位和删除。</p>
            </div>
          ) : null}

          {!loading && items.length > 0 && visibleItems.length === 0 ? (
            <p className="transfer-placeholder">没有匹配的内容，换个关键词或清空筛选。</p>
          ) : null}

          <ul className="transfer-rows">
            {visibleItems.map((item) => (
              <li className="transfer-row" key={item.id}>
                <button
                  className="transfer-thumb"
                  type="button"
                  title={item.isImage ? '预览图片' : item.kind === 'folder' ? '浏览文件夹' : '打开'}
                  onClick={() =>
                    item.isImage
                      ? setPreview(item)
                      : item.kind === 'folder'
                        ? void openBrowserAt(item.originalPath || item.storedPath)
                        : void runItem('open', item)
                  }
                >
                  {item.thumb ? (
                    <img src={item.thumb} alt="" loading="lazy" draggable={false} />
                  ) : item.kind === 'folder' ? (
                    <FolderOpen size={20} />
                  ) : (
                    <FileIcon size={20} />
                  )}
                </button>
                <div className="transfer-info">
                  <div className="transfer-name" title={item.name}>
                    {item.name}
                  </div>
                  <div className="transfer-meta">
                    <span>{item.kind === 'folder' ? '文件夹' : item.isImage ? '图片' : '文件'}</span>
                    <span>{formatSize(item.size)}</span>
                    <span>{formatTime(item.createdAt)}</span>
                  </div>
                  <div className="transfer-paths">
                    <button
                      className="transfer-path"
                      type="button"
                      title="复制暂存路径"
                      onClick={() => void copyItemPath(item, 'stored')}
                    >
                      <Copy size={11} />
                      <span>{item.storedPath}</span>
                    </button>
                    <button
                      className="transfer-path"
                      type="button"
                      title={item.originalPath ? '复制原路径' : '这条来自局域网上传'}
                      disabled={!item.originalPath}
                      onClick={() => void copyItemPath(item, 'original')}
                    >
                      <Copy size={11} />
                      <span>{item.originalPath || '局域网上传'}</span>
                    </button>
                  </div>
                </div>
                <div className="transfer-actions">
                  {item.isImage ? (
                    <button
                      className="transfer-icon"
                      type="button"
                      title="预览"
                      onClick={() => setPreview(item)}
                    >
                      <Eye size={15} />
                    </button>
                  ) : null}
                  <button
                    className="transfer-icon"
                    type="button"
                    title="打开"
                    onClick={() => void runItem('open', item)}
                  >
                    <ExternalLink size={15} />
                  </button>
                  <button
                    className="transfer-icon"
                    type="button"
                    title="在资源管理器中定位"
                    onClick={() => void runItem('reveal', item)}
                  >
                    <FolderOpen size={15} />
                  </button>
                  <button
                    className="transfer-icon danger"
                    type="button"
                    title="删除"
                    onClick={() => setRemoving(item)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {toast ? (
        <div className={'transfer-toast ' + toast.kind}>
          {toast.kind === 'ok' ? <Check size={14} /> : <AlertCircle size={14} />}
          <span>{toast.text}</span>
        </div>
      ) : null}

      {preview ? (
        <div
          className="transfer-preview"
          role="dialog"
          aria-modal="true"
          aria-label={preview.name}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreview(null);
          }}
        >
          <div className="transfer-preview-card">
            <header className="transfer-preview-bar">
              <span title={preview.name}>{preview.name}</span>
              <span className="transfer-bar-spacer" />
              <button
                className="transfer-icon"
                type="button"
                title="打开"
                onClick={() => void runItem('open', preview)}
              >
                <ExternalLink size={15} />
              </button>
              <button
                className="transfer-icon"
                type="button"
                title="在资源管理器中定位"
                onClick={() => void runItem('reveal', preview)}
              >
                <FolderOpen size={15} />
              </button>
              <button
                className="transfer-icon"
                type="button"
                title="关闭预览"
                onClick={() => setPreview(null)}
              >
                <X size={15} />
              </button>
            </header>
            <div className="transfer-preview-body">
              {preview.preview || preview.thumb ? (
                <img
                  src={preview.preview || preview.thumb}
                  alt={preview.name}
                  draggable={false}
                />
              ) : (
                <p className="transfer-placeholder">
                  这张图暂时无法生成预览，可以点上面的「打开」用系统看图工具查看。
                </p>
              )}
            </div>
            <footer className="transfer-preview-foot">
              {formatSize(preview.size)} · {formatTime(preview.createdAt)}
            </footer>
          </div>
        </div>
      ) : null}

      {browserOpen ? (
        <div
          className="transfer-browser-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setBrowserOpen(false);
          }}
        >
          <div className="transfer-browser">
            <header className="transfer-browser-head">
              <FolderOpen size={15} />
              <strong>本机文件</strong>
              <span className="transfer-bar-spacer" />
              <button
                className="transfer-icon"
                type="button"
                title="关闭"
                onClick={() => setBrowserOpen(false)}
              >
                <X size={15} />
              </button>
            </header>
            <div className="transfer-browser-roots">
              {roots.map((root) => (
                <button
                  key={root.path}
                  type="button"
                  className="transfer-chip"
                  title={root.path}
                  onClick={() => void loadBrowse(root.path)}
                >
                  <Home size={11} /> {root.name}
                </button>
              ))}
            </div>
            <div className="transfer-browser-path">
              <button
                type="button"
                className="transfer-icon"
                title="上一级"
                disabled={!browse?.parent}
                onClick={() => browse?.parent && void loadBrowse(browse.parent)}
              >
                ↑
              </button>
              <code title={browse?.path || ''}>{browse?.path || '正在读取…'}</code>
              <button
                type="button"
                className="transfer-link"
                onClick={() => void loadBrowse(browse?.path)}
              >
                刷新
              </button>
            </div>
            <div className="transfer-browser-list">
              {browseBusy ? <p className="transfer-placeholder">正在读取…</p> : null}
              {!browseBusy && browse && browse.entries.length === 0 ? (
                <p className="transfer-placeholder">这个文件夹是空的。</p>
              ) : null}
              {!browseBusy
                ? browse?.entries.map((entry) => (
                    <div className="transfer-browser-row" key={entry.path}>
                      <button
                        type="button"
                        className="transfer-browser-main"
                        title={entry.path}
                        onClick={() => {
                          if (entry.kind === 'folder') void loadBrowse(entry.path);
                          else if (entry.isImage) void previewAny(entry);
                          else void runAnyPath('open', entry.path);
                        }}
                      >
                        <span className="transfer-browser-icon">
                          {entry.kind === 'folder' ? (
                            <FolderOpen size={16} />
                          ) : entry.isImage ? (
                            <ImageIcon size={16} />
                          ) : (
                            <FileText size={16} />
                          )}
                        </span>
                        <span className="transfer-browser-name">{entry.name}</span>
                        <span className="transfer-browser-meta">
                          {entry.kind === 'folder' ? '文件夹' : formatSize(entry.size)}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="transfer-icon"
                        title="加入中转站"
                        onClick={() => void addPaths([entry.path])}
                      >
                        <Upload size={14} />
                      </button>
                      <button
                        type="button"
                        className="transfer-icon"
                        title="在资源管理器中定位"
                        onClick={() => void runAnyPath('reveal', entry.path)}
                      >
                        <FolderOpen size={14} />
                      </button>
                    </div>
                  ))
                : null}
            </div>
          </div>
        </div>
      ) : null}

      {anyPreview ? (
        <div
          className="transfer-preview"
          role="dialog"
          aria-modal="true"
          aria-label={anyPreview.name}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setAnyPreview(null);
          }}
        >
          <div className="transfer-preview-card">
            <header className="transfer-preview-bar">
              <span title={anyPreview.path}>{anyPreview.name}</span>
              <span className="transfer-bar-spacer" />
              <button
                className="transfer-icon"
                type="button"
                title="加入中转站"
                onClick={() => void addPaths([anyPreview.path])}
              >
                <Upload size={15} />
              </button>
              <button
                className="transfer-icon"
                type="button"
                title="打开"
                onClick={() => void runAnyPath('open', anyPreview.path)}
              >
                <ExternalLink size={15} />
              </button>
              <button
                className="transfer-icon"
                type="button"
                title="关闭"
                onClick={() => setAnyPreview(null)}
              >
                <X size={15} />
              </button>
            </header>
            <div className="transfer-preview-body">
              <img src={anyPreview.dataUrl} alt={anyPreview.name} draggable={false} />
            </div>
            <footer className="transfer-preview-foot">{anyPreview.path}</footer>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(removing)}
        title="删除这一项？"
        description={removing ? '会删除中转站里的副本：' + removing.name + '（原文件不受影响）' : ''}
        confirmText="删除"
        onConfirm={() => void confirmRemove()}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={clearing}
        title="清空中转站？"
        description="会删除中转站里已复制的全部内容，原文件不受影响。"
        confirmText="清空"
        onConfirm={() => void confirmClear()}
        onCancel={() => setClearing(false)}
      />
    </div>
  );
}
