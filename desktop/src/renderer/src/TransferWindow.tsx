import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderPlus,
  Grid2X2,
  HardDrive,
  LayoutList,
  Loader2,
  Minus,
  RotateCcw,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Pencil,
  Star,
  StickyNote,
  Tag,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { Result } from '../../shared/types';
import type {
  TransferAddResult,
  TransferApi,
  TransferBrowseResult,
  TransferConfig,
  TransferItem,
  TransferProgress,
  TransferRoot,
  TransferShareState,
  TransferUsage
} from '../../shared/transfer';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  TransferFiles,
  sortTransferEntries,
  type TransferEntryView,
  type TransferLayout,
  type TransferSortDir,
  type TransferSortKey
} from './components/TransferFiles';
import { formatSize, formatTime } from './lib/transferFormat';
import { CopyObjectLinkButton } from './components/CopyObjectLinkButton';
import { buildObjectLink } from '../../shared/objectLinks';
import './transfer.css';

/**
 * 文件中转站（独立窗口 `?window=transfer`，也可嵌进随身窗口）。
 *
 * 只通过 window.bsub 调主进程；bridge() 用 Partial 兜底，接线未完成时给出明确提示而不是白屏。
 * 浏览文件夹在同一个视图里原地展开，不再弹二级小窗口。
 */

interface Toast {
  kind: 'ok' | 'error';
  text: string;
}

interface RenameState {
  key: string;
  value: string;
  source: 'station' | 'browse';
}

interface MenuState {
  x: number;
  y: number;
  entry: TransferEntryView | null;
  source: 'station' | 'browse' | 'trash';
}

type BrowserOrigin = { kind: 'local' } | { kind: 'station'; item: TransferItem };
type TimeFilter = 'all' | 'today' | 'week' | 'month';
type SizeFilter = 'all' | 'small' | 'medium' | 'large';
type SourceFilter = 'all' | 'local' | 'lan' | 'created';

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

/** 把绝对路径拆成可点击的面包屑。 */
function crumbsOf(full: string): Array<{ name: string; path: string }> {
  const trimmed = String(full || '').replace(/[\\/]+$/, '');
  if (!trimmed) return [];
  const sep = trimmed.includes('\\') ? '\\' : '/';
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  const unc = trimmed.startsWith('\\\\');
  const absolute = !unc && /^[\\/]/.test(trimmed);
  let built = unc ? '\\\\' : absolute ? sep : '';
  return parts.map((part, index) => {
    built = built && built !== sep ? built + (built.endsWith(sep) ? '' : sep) + part : built + part;
    if (index === 0 && /^[a-zA-Z]:$/.test(part)) built = part;
    return { name: part, path: built };
  });
}

function relativeParts(root: string, full: string): string[] {
  const base = String(root || '').replace(/[\\/]+$/, '');
  if (!base || !full.startsWith(base)) return [];
  return full
    .slice(base.length)
    .split(/[\\/]+/)
    .filter(Boolean);
}

export function TransferWindow({ embedded = false, request }: { embedded?: boolean; request?: { at: number; itemId?: string } }) {
  const [items, setItems] = useState<TransferItem[]>([]);
  const [trash, setTrash] = useState<TransferItem[]>([]);
  const [usage, setUsage] = useState<TransferUsage | null>(null);
  const [config, setConfig] = useState<TransferConfig>({ autoCleanDays: 30, storageDir: '' });
  const [tab, setTab] = useState<'station' | 'trash'>('station');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState<TransferProgress | null>(null);
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [share, setShare] = useState<TransferShareState>({
    running: false,
    urls: [],
    port: 0,
    token: '',
    expiresAt: 0
  });
  const [shareBusy, setShareBusy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [preview, setPreview] = useState<TransferItem | null>(null);
  const [removing, setRemoving] = useState<TransferItem[] | null>(null);
  const [removingPaths, setRemovingPaths] = useState<TransferEntryView[] | null>(null);
  const [purging, setPurging] = useState<TransferItem[] | null>(null);
  const [clearing, setClearing] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [layout, setLayout] = useState<TransferLayout>(() =>
    localStorage.getItem('transfer-layout') === 'grid' ? 'grid' : 'list'
  );
  const [sortKey, setSortKey] = useState<TransferSortKey>(() => {
    const saved = localStorage.getItem('transfer-sort-key');
    return saved === 'size' || saved === 'modifiedAt' ? saved : 'name';
  });
  const [sortDir, setSortDir] = useState<TransferSortDir>(() =>
    localStorage.getItem('transfer-sort-dir') === 'desc' ? 'desc' : 'asc'
  );
  const [filter, setFilter] = useState<'all' | 'image' | 'file' | 'folder'>('all');
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [sizeFilter, setSizeFilter] = useState<'all' | 'small' | 'medium' | 'large'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'local' | 'lan' | 'created'>('all');
  const [qr, setQr] = useState('');
  const [mode, setMode] = useState<'station' | 'browse'>('station');
  const [browse, setBrowse] = useState<TransferBrowseResult | null>(null);
  const [browseFrom, setBrowseFrom] = useState<BrowserOrigin>({ kind: 'local' });
  const [roots, setRoots] = useState<TransferRoot[]>([]);
  const [browseBusy, setBrowseBusy] = useState(false);
  const [browseAppending, setBrowseAppending] = useState(false);
  const [browseQuery, setBrowseQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<RenameState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [anyPreview, setAnyPreview] = useState<{ name: string; path: string; dataUrl: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cleanBusy, setCleanBusy] = useState(false);
  const [reorderKey, setReorderKey] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageConfirm, setStorageConfirm] = useState<string | null | undefined>(undefined);
  const [pathDialog, setPathDialog] = useState<string | null>(null);
  const [tagDialog, setTagDialog] = useState<{ id: string; value: string } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const progressTimer = useRef<number | null>(null);
  const batchRef = useRef<string | null>(null);
  const lastLocalPath = useRef<string>('');
  const committingRename = useRef(false);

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

  const refreshUsage = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferUsage ? () => api.transferUsage!() : undefined,
      '缺少 transferUsage'
    );
    if (res.ok) setUsage(res.data);
  }, []);

  const refreshConfig = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferConfig ? () => api.transferConfig!() : undefined,
      '缺少 transferConfig'
    );
    if (res.ok) setConfig(res.data);
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    void refreshUsage();
    void refreshConfig();
  }, [settingsOpen, refreshConfig, refreshUsage]);

  const reload = useCallback(
    async (silent = false) => {
      const api = bridge();
      if (!silent) setLoading(true);
      const res = await invoke(
        api.transferList ? () => api.transferList!() : undefined,
        '缺少 transferList：preload 还没接线'
      );
      setLoading(false);
      if (res.ok) {
        setItems(res.data);
        if (mode === 'station' && tab === 'station') {
          setSelectedKeys((keys) => keys.filter((key) => res.data.some((item) => item.id === key)));
        }
      } else {
        showToast('error', res.error);
      }
      void refreshUsage();
    },
    [mode, refreshUsage, showToast, tab]
  );

  const loadTrash = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferTrashList ? () => api.transferTrashList!() : undefined,
      '缺少 transferTrashList'
    );
    if (res.ok) setTrash(res.data);
    else showToast('error', res.error);
    void refreshUsage();
  }, [refreshUsage, showToast]);

  const refreshShare = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferShareState ? () => api.transferShareState!() : undefined,
      '缺少 transferShareState'
    );
    if (res.ok) {
      setShare(res.data);
      if (res.data.running) setShareOpen(true);
    }
  }, []);

  useEffect(() => {
    void reload();
    void refreshConfig();
    void refreshShare();
  }, [reload, refreshConfig, refreshShare]);

  useEffect(() => {
    if (tab === 'trash') void loadTrash();
  }, [tab, loadTrash]);

  useEffect(() => {
    setSelectedKeys([]);
    setAnchorKey(null);
  }, [tab, mode]);

  useEffect(() => {
    const offProgress = bridge().onTransferProgress?.((event) => {
      setProgress(event);
      if (progressTimer.current) window.clearTimeout(progressTimer.current);
      if (event.phase !== 'copying') {
        progressTimer.current = window.setTimeout(() => setProgress(null), 1800);
        void reload(true);
      }
    });
    return () => {
      if (typeof offProgress === 'function') offProgress();
    };
  }, [reload]);

  useEffect(() => {
    localStorage.setItem('transfer-layout', layout);
  }, [layout]);

  useEffect(() => {
    localStorage.setItem('transfer-sort-key', sortKey);
    localStorage.setItem('transfer-sort-dir', sortDir);
  }, [sortKey, sortDir]);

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
      if (tab === 'trash') void loadTrash();
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, [loadTrash, reload, tab]);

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

  const addImages = useCallback(
    async (dataUrls: string[]) => {
      const api = bridge();
      for (const dataUrl of dataUrls) {
        const res = await invoke(
          api.transferAddImage ? () => api.transferAddImage!(dataUrl) : undefined,
          '缺少 transferAddImage'
        );
        if (res.ok) showToast('ok', '截图已加入中转站');
        else showToast('error', res.error);
      }
      await reload(true);
    },
    [reload, showToast]
  );

  const addPaths = useCallback(
    async (paths: string[], options: { allowDuplicate?: boolean } = {}) => {
      const clean = paths.map((item) => String(item || '').trim()).filter(Boolean);
      if (!clean.length) {
        showToast('error', '没有识别到文件路径，试试用上面的按钮选择');
        return;
      }
      const api = bridge();
      const batchId = 'batch-' + Date.now() + '-' + Math.random().toString(16).slice(2, 8);
      batchRef.current = batchId;
      setBusy('正在复制 ' + clean.length + ' 项…');
      const res = await invoke(
        api.transferAdd
          ? () => api.transferAdd!(clean, { batchId, allowDuplicate: options.allowDuplicate })
          : undefined,
        '缺少 transferAdd：preload 还没接线'
      );
      batchRef.current = null;
      setBusy('');
      await reload(true);
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      const data: TransferAddResult = res.data;
      const parts: string[] = [];
      if (data.added.length) parts.push('已加入 ' + data.added.length + ' 项');
      if (data.skipped.length) parts.push('跳过 ' + data.skipped.length + ' 项（已在站内）');
      if (data.failed.length) parts.push(data.failed.length + ' 项失败');
      if (data.cancelled) parts.push('已取消');
      showToast(data.failed.length ? 'error' : 'ok', parts.join('，') || '没有新增内容');
      if (data.failed.length) {
        showToast('error', data.failed.map((item) => item.name + '：' + item.reason).join('；'));
      }
    },
    [reload, showToast]
  );

  const pick = useCallback(
    async (kind: 'files' | 'folder') => {
      const api = bridge();
      const res = await invoke(
        api.transferPickPaths ? () => api.transferPickPaths!(kind) : undefined,
        '缺少 transferPickPaths'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      if (res.data.length) await addPaths(res.data);
    },
    [addPaths, showToast]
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
    const targets = removing;
    setRemoving(null);
    if (!targets?.length) return;
    const api = bridge();
    setBusy('正在移到回收站…');
    let failed = 0;
    for (const item of targets) {
      const res = await invoke(
        api.transferRemove ? () => api.transferRemove!(item.id) : undefined,
        '缺少 transferRemove'
      );
      if (!res.ok) failed += 1;
    }
    setBusy('');
    setSelectedKeys([]);
    await reload(true);
    showToast(failed ? 'error' : 'ok', failed ? failed + ' 项删除失败' : '已移到回收站（' + targets.length + ' 项）');
  }, [reload, removing, showToast]);


  const confirmClear = useCallback(async () => {
    setClearing(false);
    const api = bridge();
    setBusy('正在移到回收站…');
    const res = await invoke(
      api.transferClear ? () => api.transferClear!() : undefined,
      '缺少 transferClear'
    );
    setBusy('');
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    setSelectedKeys([]);
    await reload(true);
    showToast('ok', '已全部移到回收站，可在回收站恢复');
  }, [reload, showToast]);

  const restoreSelected = useCallback(async () => {
    const targets = selectedKeys
      .map((key) => trash.find((item) => item.id === key))
      .filter((item): item is TransferItem => Boolean(item));
    if (!targets.length) return;
    const api = bridge();
    setBusy('正在恢复…');
    for (const item of targets) {
      await invoke(
        api.transferRestore ? () => api.transferRestore!(item.id) : undefined,
        '缺少 transferRestore'
      );
    }
    setBusy('');
    setSelectedKeys([]);
    await loadTrash();
    await reload(true);
    showToast('ok', '已恢复 ' + targets.length + ' 项');
  }, [loadTrash, reload, selectedKeys, showToast, trash]);

  const confirmPurge = useCallback(async () => {
    const targets = purging;
    setPurging(null);
    if (!targets?.length) return;
    const api = bridge();
    setBusy('正在彻底删除…');
    let failed = 0;
    for (const item of targets) {
      const res = await invoke(
        api.transferPurge ? () => api.transferPurge!(item.id) : undefined,
        '缺少 transferPurge'
      );
      if (!res.ok) failed += 1;
    }
    setBusy('');
    setSelectedKeys((keys) => keys.filter((key) => !targets.some((item) => item.id === key)));
    await loadTrash();
    showToast(failed ? 'error' : 'ok', failed ? failed + ' 项删除失败' : '已彻底删除（' + targets.length + ' 项）');
  }, [loadTrash, purging, showToast]);

  const confirmEmptyTrash = useCallback(async () => {
    setEmptyingTrash(false);
    const api = bridge();
    setBusy('正在清空回收站…');
    const res = await invoke(
      api.transferTrashClear ? () => api.transferTrashClear!() : undefined,
      '缺少 transferTrashClear'
    );
    setBusy('');
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    setSelectedKeys([]);
    await loadTrash();
    showToast('ok', '回收站已清空');
  }, [loadTrash, showToast]);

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
      setShare({ running: false, urls: [], port: 0, token: '', expiresAt: 0 });
      setShareOpen(false);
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
      token: res.data.token,
      expiresAt: res.data.expiresAt
    });
    setShareOpen(true);
    showToast(
      res.data.urls.length ? 'ok' : 'error',
      res.data.urls.length
        ? '已开启：手机连同一个 WiFi 打开地址即可'
        : '服务已开启，但没找到局域网地址'
    );
  }, [share.running, showToast]);

  const rotateShare = useCallback(async () => {
    const api = bridge();
    setShareBusy(true);
    const res = await invoke(
      api.transferRotateShare ? () => api.transferRotateShare!() : undefined,
      '缺少 transferRotateShare'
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
      token: res.data.token,
      expiresAt: res.data.expiresAt
    });
    showToast('ok', '已更换令牌，旧地址立即失效');
  }, [showToast]);

  const copyShareUrl = useCallback(
    async (url: string) => {
      const copied = await copyText(url);
      showToast(copied ? 'ok' : 'error', copied ? '已复制地址' : '复制失败，请手动选中地址');
    },
    [showToast]
  );

  const loadBrowse = useCallback(
    async (target?: string, append = false) => {
      const api = bridge();
      if (append) setBrowseAppending(true);
      else setBrowseBusy(true);
      const offset = append ? (browse?.offset || 0) + 500 : 0;
      const res = await invoke(
        api.transferBrowse ? () => api.transferBrowse!(target, offset, 500) : undefined,
        '缺少 transferBrowse'
      );
      setBrowseBusy(false);
      setBrowseAppending(false);
      if (!res.ok) {
        showToast('error', res.error);
        return res;
      }
      if (append) {
        setBrowse((current) =>
          current ? { ...res.data, entries: [...current.entries, ...res.data.entries] } : res.data
        );
      } else {
        setBrowse(res.data);
      }
      return res;
    },
    [browse?.entries.length, showToast]
  );

  const confirmRemovePaths = useCallback(async () => {
    const targets = removingPaths;
    setRemovingPaths(null);
    if (!targets?.length) return;
    const api = bridge();
    setBusy('正在删除…');
    let failed = 0;
    for (const entry of targets) {
      if (!entry.path) continue;
      const res = await invoke(
        api.transferRemovePath ? () => api.transferRemovePath!(entry.path!) : undefined,
        '缺少 transferRemovePath'
      );
      if (!res.ok) {
        failed += 1;
        showToast('error', res.error);
      }
    }
    setBusy('');
    setSelectedKeys([]);
    await loadBrowse(browse?.path);
    await reload(true);
    if (!failed) showToast('ok', '已删除（' + targets.length + ' 项）');
  }, [browse?.path, loadBrowse, reload, removingPaths, showToast]);

  const ensureRoots = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferRoots ? () => api.transferRoots!() : undefined,
      '缺少 transferRoots'
    );
    if (res.ok) setRoots(res.data);
  }, []);

  const enterStationFolder = useCallback(
    async (item: TransferItem) => {
      setBrowseFrom({ kind: 'station', item });
      setMode('browse');
      setBrowseQuery('');
      setSelectedKeys([]);
      setMenu(null);
      await loadBrowse(item.storedPath);
    },
    [loadBrowse]
  );

  const openLocalBrowser = useCallback(async () => {
    await ensureRoots();
    setBrowseFrom({ kind: 'local' });
    setMode('browse');
    setBrowseQuery('');
    setSelectedKeys([]);
    setMenu(null);
    const target = lastLocalPath.current || undefined;
    await loadBrowse(target);
  }, [ensureRoots, loadBrowse]);

  const backToStation = useCallback(() => {
    setMode('station');
    setSelectedKeys([]);
    setRenaming(null);
    setMenu(null);
    setBrowseQuery('');
    void reload(true);
  }, [reload]);

  const goUp = useCallback(async () => {
    if (!browse?.parent) return;
    if (browseFrom.kind === 'station' && browse.path === browseFrom.item.storedPath) return;
    setSelectedKeys([]);
    setMenu(null);
    await loadBrowse(browse.parent);
  }, [browse?.parent, browse?.path, browseFrom, loadBrowse]);

  // 记住上次浏览的本机目录，下次「本机文件」直接回到这里。
  useEffect(() => {
    if (mode === 'browse' && browseFrom.kind === 'local' && browse?.path) {
      lastLocalPath.current = browse.path;
    }
  }, [mode, browseFrom, browse?.path]);

  const previewAny = useCallback(
    async (entry: { name: string; path: string; isImage: boolean }) => {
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

  const createStationFolder = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferCreateFolder ? () => api.transferCreateFolder!() : undefined,
      '缺少 transferCreateFolder'
    );
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    await reload(true);
    setSelectedKeys([res.data.id]);
    setRenaming({ key: res.data.id, value: res.data.name, source: 'station' });
  }, [reload, showToast]);

  const createBrowseFolder = useCallback(async () => {
    if (!browse?.path) return;
    const api = bridge();
    const res = await invoke(
      api.transferMkdir ? () => api.transferMkdir!(browse.path) : undefined,
      '缺少 transferMkdir'
    );
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    await loadBrowse(browse.path);
    setSelectedKeys([res.data]);
    const name = res.data.split(/[\\/]/).filter(Boolean).pop() || '新建文件夹';
    setRenaming({ key: res.data, value: name, source: 'browse' });
    showToast('ok', '已新建文件夹');
  }, [browse?.path, loadBrowse, showToast]);

  const startRename = useCallback((entry: TransferEntryView) => {
    setSelectedKeys([entry.key]);
    setRenaming({
      key: entry.key,
      value: entry.name,
      source: entry.item ? 'station' : 'browse'
    });
  }, []);

  const cancelRename = useCallback(() => setRenaming(null), []);

  const commitRename = useCallback(async () => {
    if (committingRename.current) return;
    const pending = renaming;
    if (!pending) return;
    const value = pending.value.trim();
    if (!value) {
      setRenaming(null);
      showToast('error', '名称不能为空');
      return;
    }
    committingRename.current = true;
    setRenaming(null);
    try {
      const api = bridge();
      if (pending.source === 'station') {
        const res = await invoke(
          api.transferRename ? () => api.transferRename!(pending.key, value) : undefined,
          '缺少 transferRename'
        );
        if (!res.ok) {
          showToast('error', res.error);
          return;
        }
        await reload(true);
        setSelectedKeys([res.data.id]);
      } else {
        const res = await invoke(
          api.transferRenamePath ? () => api.transferRenamePath!(pending.key, value) : undefined,
          '缺少 transferRenamePath'
        );
        if (!res.ok) {
          showToast('error', res.error);
          return;
        }
        const parent = browse?.path;
        setSelectedKeys([res.data]);
        if (parent) await loadBrowse(parent);
        await reload(true);
      }
      showToast('ok', '已重命名');
    } finally {
      committingRename.current = false;
    }
  }, [browse?.path, loadBrowse, reload, renaming, showToast]);

  const toggleFavorite = useCallback(
    async (item: TransferItem) => {
      const api = bridge();
      const res = await invoke(
        api.transferToggleFavorite ? () => api.transferToggleFavorite!(item.id) : undefined,
        '缺少 transferToggleFavorite'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      await reload(true);
      showToast('ok', res.data ? '已收藏' : '已取消收藏');
    },
    [reload, showToast]
  );

  const favoriteSelected = useCallback(async () => {
    const targets = items.filter((item) => selectedKeys.includes(item.id));
    if (!targets.length) return;
    const api = bridge();
    for (const item of targets) {
      await invoke(
        api.transferToggleFavorite ? () => api.transferToggleFavorite!(item.id) : undefined,
        '缺少 transferToggleFavorite'
      );
    }
    await reload(true);
    showToast('ok', targets.length > 1 ? '已更新 ' + targets.length + ' 项的收藏' : '已更新收藏');
  }, [items, reload, selectedKeys, showToast]);

  const saveTags = useCallback(async () => {
    const dialog = tagDialog;
    if (!dialog) return;
    setTagDialog(null);
    const tags = dialog.value
      .split(/[,，\s]+/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const api = bridge();
    const res = await invoke(
      api.transferSetTags ? () => api.transferSetTags!(dialog.id, tags) : undefined,
      '缺少 transferSetTags'
    );
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    await reload(true);
    showToast('ok', res.data.length ? '标签已保存' : '已清除标签');
  }, [reload, showToast, tagDialog]);

  const duplicateItem = useCallback(
    async (item: TransferItem) => {
      const api = bridge();
      const res = await invoke(
        api.transferDuplicate ? () => api.transferDuplicate!(item.id) : undefined,
        '缺少 transferDuplicate'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      await reload(true);
      setSelectedKeys([res.data.id]);
      showToast('ok', '已复制一份副本');
    },
    [reload, showToast]
  );

  const startDrag = useCallback(async (entry: TransferEntryView, event: DragEvent) => {
    if (!entry.item && !entry.path) return;
    event.preventDefault();
    const api = bridge();
    if (entry.item) {
      await invoke(
        api.transferStartDrag ? () => api.transferStartDrag!(entry.item!.id) : undefined,
        '缺少 transferStartDrag'
      );
    } else if (entry.path) {
      await invoke(
        api.transferStartDragPath ? () => api.transferStartDragPath!(entry.path!) : undefined,
        '缺少 transferStartDragPath'
      );
    }
  }, []);

  const setAutoClean = useCallback(
    async (days: number) => {
      const api = bridge();
      setCleanBusy(true);
      const res = await invoke(
        api.transferSetConfig ? () => api.transferSetConfig!(days) : undefined,
        '缺少 transferSetConfig'
      );
      setCleanBusy(false);
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      setConfig(res.data);
      await refreshUsage();
      await loadTrash();
      showToast('ok', days ? '回收站将在 ' + days + ' 天后自动清理' : '已关闭自动清理');
    },
    [loadTrash, refreshUsage, showToast]
  );

  const chooseStorageDir = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferPickStorageDir ? () => api.transferPickStorageDir!() : undefined,
      '缺少 transferPickStorageDir'
    );
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    if (res.data.canceled || !res.data.dir) return;
    setStorageConfirm(res.data.dir);
  }, [showToast]);

  const applyStorageDir = useCallback(
    async (dir: string | null) => {
      setStorageConfirm(undefined);
      const api = bridge();
      setStorageBusy(true);
      const res = await invoke(
        api.transferSetStorageDir ? () => api.transferSetStorageDir!(dir) : undefined,
        '缺少 transferSetStorageDir'
      );
      setStorageBusy(false);
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      setConfig(res.data);
      await reload(true);
      await refreshUsage();
      showToast('ok', dir ? '中转站文件已迁移到新目录' : '已恢复到默认目录');
    },
    [refreshUsage, reload, showToast]
  );

  const cleanNow = useCallback(async () => {
    const api = bridge();
    setCleanBusy(true);
    const res = await invoke(
      api.transferTrashClear ? () => api.transferTrashClear!() : undefined,
      '缺少 transferTrashClear'
    );
    setCleanBusy(false);
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    await loadTrash();
    await refreshUsage();
    showToast('ok', '回收站已清空');
  }, [loadTrash, refreshUsage, showToast]);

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
    if (Array.from(event.dataTransfer.types).includes('application/x-shizi-transfer-reorder')) {
      return;
    }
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
        if (Array.from(event.dataTransfer.types).includes('application/x-shizi-transfer-reorder')) {
          return;
        }
        event.preventDefault();
      setDragging(false);
      const api = bridge();
      const paths: string[] = [];
      for (const file of Array.from(event.dataTransfer.files || [])) {
        const path = api.filePath ? api.filePath(file) : '';
        if (path) paths.push(path);
        else if (file.type.startsWith('image/')) {
          const reader = new FileReader();
          reader.onload = () => {
            const src = String(reader.result || '');
            if (src) void addImages([src]);
          };
          reader.readAsDataURL(file);
        }
      }
      if (paths.length) void addPaths(paths);
    },
    [addImages, addPaths]
  );

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const files = Array.from(event.clipboardData?.files || []);
      if (!files.length) return;
      event.preventDefault();
      const api = bridge();
      const paths: string[] = [];
      for (const file of files) {
        const path = api.filePath ? api.filePath(file) : '';
        if (path) paths.push(path);
        else if (file.type.startsWith('image/')) {
          const reader = new FileReader();
          reader.onload = () => {
            const src = String(reader.result || '');
            if (src) void addImages([src]);
          };
          reader.readAsDataURL(file);
        }
      }
      if (paths.length) void addPaths(paths);
      else if (!files.some((file) => file.type.startsWith('image/'))) {
        // Explorer 复制文件时 Chromium 的 File 可能没有真实路径，退回主进程读剪贴板文件列表。
        void invoke(
          api.transferPasteClipboard ? () => api.transferPasteClipboard!() : undefined,
          '缺少 transferPasteClipboard'
        ).then((res) => {
          if (res.ok && res.data.added.length) {
            void reload(true);
            showToast('ok', '已加入 ' + res.data.added.length + ' 项');
          }
        });
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImages, addPaths, reload, showToast]);

  const pasteClipboard = useCallback(async () => {
    const api = bridge();
    const res = await invoke(
      api.transferPasteClipboard ? () => api.transferPasteClipboard!() : undefined,
      '缺少 transferPasteClipboard'
    );
    if (!res.ok) {
      showToast('error', res.error);
      return;
    }
    await reload(true);
    if (res.data.added.length) showToast('ok', '已加入 ' + res.data.added.length + ' 项');
    else if (res.data.skipped.length) showToast('ok', '剪贴板里的内容已经在中转站里');
    else showToast('error', '剪贴板里没有文件或图片');
  }, [reload, showToast]);

  const captureTransferScreenshot = useCallback(async () => {
    const capture = window.bsub.captureRegion;
    if (typeof capture !== 'function') {
      showToast('error', '当前版本不支持截图');
      return;
    }
    const shot = await capture('transfer');
    if (!shot) return;
    if (shot.action === 'transfer' && shot.dataUrl) await addImages([shot.dataUrl]);
  }, [addImages, showToast]);

  const totalSize = useMemo(
    () => items.reduce((sum, item) => sum + (Number(item.size) || 0), 0),
    [items]
  );

  const stationEntries = useMemo<TransferEntryView[]>(() => {
    const needle = query.trim().toLowerCase();
    const now = Date.now();
    return items
      .filter((item) => {
        if (filter === 'image' && !item.isImage) return false;
        if (filter === 'file' && item.kind !== 'file') return false;
        if (filter === 'folder' && item.kind !== 'folder') return false;
        if (favoritesOnly && !item.favorite) return false;
        if (timeFilter !== 'all') {
          const span = timeFilter === 'today' ? 1 : timeFilter === 'week' ? 7 : 30;
          if (now - item.createdAt > span * 24 * 60 * 60 * 1000) return false;
        }
        if (sizeFilter === 'small' && item.size < 1024 * 1024) return false;
        if (sizeFilter === 'medium' && item.size < 10 * 1024 * 1024) return false;
        if (sizeFilter === 'large' && item.size < 100 * 1024 * 1024) return false;
        if (sourceFilter === 'lan' && item.originalPath) return false;
        if (sourceFilter === 'local' && !item.originalPath) return false;
        if (sourceFilter === 'created' && (item.kind !== 'folder' || item.originalPath)) return false;
        if (!needle) return true;
        const haystack = [item.name, ...(item.tags || []), item.originalPath].join(' ').toLowerCase();
        return haystack.includes(needle);
      })
      .map((item) => ({
        key: item.id,
        name: item.name,
        kind: item.kind,
        size: item.size,
        modifiedAt: item.lastOpenedAt || item.createdAt,
        isImage: item.isImage,
        thumb: item.thumb,
        item
      }));
  }, [favoritesOnly, filter, items, query, sizeFilter, sourceFilter, timeFilter]);

  const trashEntries = useMemo<TransferEntryView[]>(() => {
    const needle = query.trim().toLowerCase();
    return trash
      .filter((item) => {
        if (filter === 'image' && !item.isImage) return false;
        if (filter === 'file' && item.kind !== 'file') return false;
        if (filter === 'folder' && item.kind !== 'folder') return false;
        if (!needle) return true;
        return [item.name, ...(item.tags || [])].join(' ').toLowerCase().includes(needle);
      })
      .map((item) => ({
        key: item.id,
        name: item.name,
        kind: item.kind,
        size: item.size,
        modifiedAt: item.deletedAt || item.createdAt,
        isImage: item.isImage,
        thumb: item.thumb,
        item
      }));
  }, [filter, query, trash]);

  const browseEntries = useMemo<TransferEntryView[]>(() => {
    const needle = browseQuery.trim().toLowerCase();
    return (browse?.entries || [])
      .filter((entry) => {
        if (filter === 'image' && !entry.isImage) return false;
        if (filter === 'file' && entry.kind !== 'file') return false;
        if (filter === 'folder' && entry.kind !== 'folder') return false;
        if (!needle) return true;
        return entry.name.toLowerCase().includes(needle);
      })
      .map((entry) => ({
        key: entry.path,
        name: entry.name,
        kind: entry.kind,
        size: entry.size,
        modifiedAt: entry.modifiedAt,
        isImage: entry.isImage,
        thumb: entry.thumb,
        path: entry.path
      }));
  }, [browse?.entries, browseQuery, filter]);

  const currentEntries = tab === 'trash' ? trashEntries : mode === 'station' ? stationEntries : browseEntries;
  const sortedEntries = useMemo(
    () => sortTransferEntries(currentEntries, sortKey, sortDir),
    [currentEntries, sortDir, sortKey]
  );
  const selectedEntries = useMemo(
    () => sortedEntries.filter((entry) => selectedKeys.includes(entry.key)),
    [selectedKeys, sortedEntries]
  );

  const sendSelectedTo = async (kind: 'memo' | 'whiteboard') => {
    const item = selectedEntries[0]?.item;
    if (!item) return;
    try {
      if (kind === 'memo') {
        const response = await window.bsub.transferToMemo(item.id);
        if (!response.ok) throw new Error(response.error);
        showToast('ok', `已发送到笔记：${response.data.memo.title}`);
        void window.bsub.companionOpenObjectLink?.(buildObjectLink('memo', response.data.memo.id));
      } else {
        const response = await window.bsub.transferToWhiteboard(item.id);
        if (!response.ok) throw new Error(response.error);
        showToast('ok', `已发送到白板：${response.data.whiteboard.name}`);
        void window.bsub.companionOpenObjectLink?.(buildObjectLink('whiteboard', response.data.whiteboard.id));
      }
    } catch (error) {
      showToast('error', `发送失败：${(error as Error)?.message || String(error)}`);
    }
  };
  const handledTransferRequestRef = useRef(0);
  useEffect(() => {
    if (!request?.itemId || handledTransferRequestRef.current === request.at) return;
    const entry = stationEntries.find((item) => item.key === request.itemId);
    if (!entry) return;
    handledTransferRequestRef.current = request.at;
    setTab('station');
    setMode('station');
    setSelectedKeys([entry.key]);
    setQuery('');
    setFilter('all');
    setFavoritesOnly(false);
    setTimeFilter('all');
    setSizeFilter('all');
    setSourceFilter('all');
  }, [request, stationEntries]);

  const selectEntry = useCallback(
    (entry: TransferEntryView, event: React.MouseEvent) => {
      const index = sortedEntries.findIndex((item) => item.key === entry.key);
      const anchorIndex = anchorKey ? sortedEntries.findIndex((item) => item.key === anchorKey) : -1;
      if (event.shiftKey && anchorIndex >= 0 && index >= 0) {
        const start = Math.min(anchorIndex, index);
        const end = Math.max(anchorIndex, index);
        setSelectedKeys(sortedEntries.slice(start, end + 1).map((item) => item.key));
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        setSelectedKeys((keys) =>
          keys.includes(entry.key) ? keys.filter((key) => key !== entry.key) : [...keys, entry.key]
        );
        setAnchorKey(entry.key);
        return;
      }
      setSelectedKeys([entry.key]);
      setAnchorKey(entry.key);
    },
    [anchorKey, sortedEntries]
  );

  const openEntry = useCallback(
    (entry: TransferEntryView) => {
      if (tab === 'trash') {
        if (entry.item?.isImage) setPreview(entry.item);
        return;
      }
      if (entry.item) {
        if (entry.item.kind === 'folder') {
          void enterStationFolder(entry.item);
        } else if (entry.item.isImage) {
          setPreview(entry.item);
          const api = bridge();
          void invoke(
            api.transferTouch ? () => api.transferTouch!(entry.item!.id) : undefined,
            '缺少 transferTouch'
          );
        } else {
          void runItem('open', entry.item);
        }
        return;
      }
      if (!entry.path) return;
      if (entry.kind === 'folder') {
        setSelectedKeys([]);
        void loadBrowse(entry.path);
      } else if (entry.isImage) {
        void previewAny({ name: entry.name, path: entry.path, isImage: true });
      } else {
        void runAnyPath('open', entry.path);
      }
    },
    [enterStationFolder, loadBrowse, previewAny, runAnyPath, runItem, tab]
  );

  const openMenu = useCallback(
    (entry: TransferEntryView | null, x: number, y: number) => {
      setMenu({
        x,
        y,
        entry,
        source: tab === 'trash' ? 'trash' : mode === 'browse' ? 'browse' : 'station'
      });
    },
    [mode, tab]
  );

  const sortBy = useCallback(
    (key: TransferSortKey) => {
      if (key === sortKey) setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'));
      else {
        setSortKey(key);
        setSortDir(key === 'name' ? 'asc' : 'desc');
      }
    },
    [sortKey]
  );

  const reorderStation = useCallback(
    async (draggedKey: string, targetKey: string, after: boolean) => {
      setReorderKey(null);
      const order = sortedEntries.map((entry) => entry.key).filter((key) => key !== draggedKey);
      const targetIndex = order.indexOf(targetKey);
      if (targetIndex < 0) return;
      order.splice(targetIndex + (after ? 1 : 0), 0, draggedKey);
      const api = bridge();
      const res = await invoke(
        api.transferReorder ? () => api.transferReorder!(order) : undefined,
        '缺少 transferReorder'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      setSortKey('manual');
      await reload(true);
      showToast('ok', '顺序已保存');
    },
    [reload, showToast, sortedEntries]
  );

  const moveEntryInto = useCallback(
    async (draggedKey: string, targetKey: string) => {
      setReorderKey(null);
      const dragged = sortedEntries.find((entry) => entry.key === draggedKey);
      const target = sortedEntries.find((entry) => entry.key === targetKey);
      if (!dragged || !target || target.kind !== 'folder' || target.key === draggedKey) return;
      const sourcePath = dragged.item?.storedPath || dragged.path || '';
      const targetPath = target.item?.storedPath || target.path || '';
      if (!sourcePath || !targetPath) return;
      const api = bridge();
      const res = await invoke(
        api.transferMovePath ? () => api.transferMovePath!(sourcePath, targetPath) : undefined,
        '缺少 transferMovePath'
      );
      if (!res.ok) {
        showToast('error', res.error);
        return;
      }
      await reload(true);
      if (mode === 'browse' && browse?.path) await loadBrowse(browse.path);
      showToast('ok', '已移动到「' + target.name + '」');
    },
    [browse?.path, loadBrowse, mode, reload, showToast, sortedEntries]
  );

  const copyPathOfEntry = useCallback(
    async (entry: TransferEntryView) => {
      if (entry.item) {
        await copyItemPath(entry.item, 'stored');
        return;
      }
      if (!entry.path) return;
      const copied = await copyText(entry.path);
      showToast(copied ? 'ok' : 'error', copied ? '已复制路径' : '复制失败');
    },
    [copyItemPath, showToast]
  );

  const copySelectedPaths = useCallback(async () => {
    const paths = selectedEntries
      .map((entry) => entry.path || entry.item?.storedPath || '')
      .filter(Boolean);
    if (!paths.length) {
      showToast('error', '选中的条目没有可复制的路径');
      return;
    }
    const copied = await copyText(paths.join('\n'));
    showToast(copied ? 'ok' : 'error', copied ? `已复制 ${paths.length} 条路径` : '复制失败');
  }, [selectedEntries, showToast]);

  // 键盘操作对齐资源管理器：F2 重命名、Delete 删除、Enter 打开、Backspace 上一级、Ctrl+A 全选。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (event.key === 'Escape') {
        if (menu) {
          setMenu(null);
          return;
        }
        setPreview(null);
        setAnyPreview(null);
        setRemoving(null);
        setRemovingPaths(null);
        setPurging(null);
        setClearing(false);
        setEmptyingTrash(false);
        setSettingsOpen(false);
        setPathDialog(null);
        setTagDialog(null);
        return;
      }
      if (preview || anyPreview || removing || removingPaths || purging || clearing || emptyingTrash) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        setSelectedKeys(sortedEntries.map((entry) => entry.key));
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        if (mode === 'station' && tab === 'station') void createStationFolder();
        else if (mode === 'browse' && browseFrom.kind === 'station') void createBrowseFolder();
        return;
      }
      if (event.key === 'F2' && selectedEntries.length === 1) {
        const entry = selectedEntries[0];
        if (tab === 'trash') return;
        if (entry.item || (mode === 'browse' && browseFrom.kind === 'station')) {
          event.preventDefault();
          startRename(entry);
        }
        return;
      }
      if (event.key === 'Delete' && selectedEntries.length) {
        event.preventDefault();
        if (tab === 'trash') {
          setPurging(
            selectedEntries
              .map((entry) => entry.item)
              .filter((item): item is TransferItem => Boolean(item))
          );
        } else if (mode === 'browse') {
          if (browseFrom.kind === 'station') setRemovingPaths(selectedEntries);
        } else {
          const targets = selectedEntries
            .map((entry) => entry.item)
            .filter((item): item is TransferItem => Boolean(item));
          if (targets.length) setRemoving(targets);
        }
        return;
      }
      if (event.key === 'Enter' && selectedEntries.length === 1) {
        event.preventDefault();
        openEntry(selectedEntries[0]);
        return;
      }
      if (event.key === 'Backspace' && mode === 'browse') {
        event.preventDefault();
        void goUp();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    anyPreview,
    browseFrom,
    clearing,
    createBrowseFolder,
    createStationFolder,
    emptyingTrash,
    goUp,
    menu,
    mode,
    openEntry,
    preview,
    purging,
    removing,
    removingPaths,
    selectedEntries,
    sortedEntries,
    startRename,
    tab
  ]);

  const stationCrumbs = useMemo(() => {
    if (browseFrom.kind !== 'station' || !browse?.path) return [];
    const item = browseFrom.item;
    const parts = relativeParts(item.storedPath, browse.path);
    let built = item.storedPath;
    return parts.map((part) => {
      built = built + (built.endsWith('\\') ? '' : '\\') + part;
      return { name: part, path: built };
    });
  }, [browse?.path, browseFrom]);

  const localCrumbs = useMemo(
    () => (mode === 'browse' && browseFrom.kind === 'local' ? crumbsOf(browse?.path || '') : []),
    [browse?.path, browseFrom.kind, mode]
  );

  const filtersRow = (
    <div className="transfer-filters-row">
      <div className="transfer-filters">
        {(
          [
            ['all', '全部'],
            ['image', '图片'],
            ['file', '文件'],
            ['folder', '文件夹']
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={'transfer-chip' + (filter === id ? ' is-active' : '')}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
        {mode === 'station' && tab === 'station' ? (
          <button
            type="button"
            className={'transfer-chip' + (favoritesOnly ? ' is-active' : '')}
            title="只看收藏"
            onClick={() => setFavoritesOnly((value) => !value)}
          >
            <Star size={10} fill={favoritesOnly ? 'currentColor' : 'none'} /> 收藏
          </button>
        ) : null}
      </div>
      <label className="transfer-search">
        <Search size={12} />
        <input
          value={mode === 'browse' ? browseQuery : query}
          onChange={(event) =>
            mode === 'browse' ? setBrowseQuery(event.target.value) : setQuery(event.target.value)
          }
          placeholder={mode === 'browse' ? '在当前文件夹搜索' : '搜索名称、标签或来源'}
        />
      </label>
      {mode === 'station' && tab === 'station' ? (
        <>
          <select
            className="transfer-select"
            value={timeFilter}
            onChange={(event) => setTimeFilter(event.target.value as TimeFilter)}
            title="按加入时间筛选"
          >
            <option value="all">时间</option>
            <option value="today">今天</option>
            <option value="week">7 天</option>
            <option value="month">30 天</option>
          </select>
          <select
            className="transfer-select"
            value={sizeFilter}
            onChange={(event) => setSizeFilter(event.target.value as SizeFilter)}
            title="按大小筛选"
          >
            <option value="all">大小</option>
            <option value="small">≥ 1 MB</option>
            <option value="medium">≥ 10 MB</option>
            <option value="large">≥ 100 MB</option>
          </select>
          <select
            className="transfer-select"
            value={sourceFilter}
            onChange={(event) => setSourceFilter(event.target.value as SourceFilter)}
            title="按来源筛选"
          >
            <option value="all">来源</option>
            <option value="local">本机</option>
            <option value="lan">局域网</option>
            <option value="created">站内新建</option>
          </select>
        </>
      ) : null}
      <div className="transfer-view-toggle">
        <button
          type="button"
          className={layout === 'list' ? 'is-active' : ''}
          title="列表"
          onClick={() => setLayout('list')}
        >
          <LayoutList size={13} />
        </button>
        <button
          type="button"
          className={layout === 'grid' ? 'is-active' : ''}
          title="网格"
          onClick={() => setLayout('grid')}
        >
          <Grid2X2 size={13} />
        </button>
      </div>
    </div>
  );

  const sharePanel = shareOpen || share.running ? (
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
        {share.running ? (
          <button
            className="transfer-btn"
            type="button"
            disabled={shareBusy}
            title="更换令牌，旧地址立即失效"
            onClick={() => void rotateShare()}
          >
            更换令牌
          </button>
        ) : (
          <button className="transfer-icon" type="button" title="收起" onClick={() => setShareOpen(false)}>
            <X size={14} />
          </button>
        )}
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
            令牌 24 小时有效，{share.expiresAt ? new Date(share.expiresAt).toLocaleString('zh-CN') : ''} 到期；
            关闭窗口会自动停止服务。文件夹可在手机端直接「打包下载」。
          </p>
        </div>
      ) : null}
    </section>
  ) : null;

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
            {usage
              ? usage.activeCount + ' 项 · ' + formatSize(usage.activeSize)
              : items.length
                ? items.length + ' 项 · ' + formatSize(totalSize)
                : '空'}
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
          <button className="transfer-win is-close" type="button" title="关闭" onClick={closeWindow}>
            <X size={14} />
          </button>
        </header>
      ) : null}

      <div className="transfer-body">
        <div className="transfer-topbar">
          {mode === 'browse' ? (
            <>
              <button type="button" className="transfer-back" title="返回中转站" onClick={backToStation}>
                <ArrowLeft size={13} /> 中转站
              </button>
              <div className="transfer-crumbs" aria-label="当前位置">
                {browseFrom.kind === 'local' ? (
                  localCrumbs.map((crumb, index) => (
                    <span className="transfer-crumb" key={crumb.path}>
                      {index > 0 ? <ChevronRight size={10} /> : null}
                      <button type="button" title={crumb.path} onClick={() => void loadBrowse(crumb.path)}>
                        {crumb.name || crumb.path}
                      </button>
                    </span>
                  ))
                ) : (
                  <>
                    <span className="transfer-crumb">
                      <button
                        type="button"
                        title={browseFrom.item.storedPath}
                        onClick={() => void loadBrowse(browseFrom.item.storedPath)}
                      >
                        {browseFrom.item.name}
                      </button>
                    </span>
                    {stationCrumbs.map((crumb) => (
                      <span className="transfer-crumb" key={crumb.path}>
                        <ChevronRight size={10} />
                        <button type="button" title={crumb.path} onClick={() => void loadBrowse(crumb.path)}>
                          {crumb.name}
                        </button>
                      </span>
                    ))}
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="transfer-viewswitch" role="tablist" aria-label="中转站视图">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'station'}
                className={tab === 'station' ? 'is-active' : ''}
                onClick={() => setTab('station')}
              >
                <FolderOpen size={13} /> 中转站
                <span className="transfer-badge">{items.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'trash'}
                className={tab === 'trash' ? 'is-active' : ''}
                onClick={() => setTab('trash')}
              >
                <Trash2 size={13} /> 回收站
                <span className="transfer-badge">{usage?.trashCount || 0}</span>
              </button>
            </div>
          )}
          <span className="transfer-bar-spacer" />
          {busy ? (
            <span className="transfer-busy">
              <Loader2 size={13} className="transfer-spin" />
              {busy}
            </span>
          ) : null}
          {mode === 'browse' ? (
            <>
              <button
                type="button"
                className="transfer-actionbtn"
                title="上一级（Backspace）"
                disabled={
                  !browse?.parent ||
                  (browseFrom.kind === 'station' && browse.path === browseFrom.item.storedPath)
                }
                onClick={() => void goUp()}
              >
                <ArrowLeft size={14} />
              </button>
              <button
                type="button"
                className="transfer-actionbtn"
                title={
                  browseFrom.kind === 'local' && !browse?.parent
                    ? '不能把磁盘根目录整个加入中转站'
                    : '把当前文件夹加入中转站'
                }
                disabled={!browse?.path || (browseFrom.kind === 'local' && !browse?.parent)}
                onClick={() => browse?.path && void addPaths([browse.path])}
              >
                <Upload size={14} />
                <span className="transfer-actionlabel">加入</span>
              </button>
              {browseFrom.kind === 'station' ? (
                <button
                  type="button"
                  className="transfer-actionbtn"
                  title="新建文件夹（Ctrl+N）"
                  onClick={() => void createBrowseFolder()}
                >
                  <FolderPlus size={14} />
                  <span className="transfer-actionlabel">新建</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="transfer-actionbtn"
                  title="输入文件夹路径"
                  onClick={() => setPathDialog(browse?.path || '')}
                >
                  <HardDrive size={14} />
                  <span className="transfer-actionlabel">路径</span>
                </button>
              )}
              <button
                type="button"
                className="transfer-actionbtn"
                title="刷新"
                onClick={() => void loadBrowse(browse?.path)}
              >
                <RefreshCw size={14} />
              </button>
            </>
          ) : tab === 'station' ? (
            <>
              <button
                type="button"
                className="transfer-actionbtn primary"
                title="添加文件"
                onClick={() => void pick('files')}
              >
                <Upload size={14} />
                <span className="transfer-actionlabel">添加文件</span>
              </button>
              <button
                type="button"
                className="transfer-actionbtn"
                title="添加文件夹"
                onClick={() => void pick('folder')}
              >
                <FolderOpen size={14} />
                <span className="transfer-actionlabel">添加文件夹</span>
              </button>
                <button
                  type="button"
                  className="transfer-actionbtn"
                  title="新建文件夹（Ctrl+N）"
                  onClick={() => void createStationFolder()}
                >
                  <FolderPlus size={14} />
                  <span className="transfer-actionlabel">新建文件夹</span>
                </button>
                <button
                  type="button"
                  className="transfer-actionbtn"
                  title="截图并保存到中转站"
                  onClick={() => void captureTransferScreenshot()}
                >
                  <Camera size={14} />
                </button>
              <button
                type="button"
                className="transfer-actionbtn"
                title="粘贴剪贴板里的文件或图片"
                onClick={() => void pasteClipboard()}
              >
                <ClipboardPaste size={14} />
              </button>
              <button
                type="button"
                className={'transfer-actionbtn' + (share.running || shareOpen ? ' is-active' : '')}
                title="局域网上传 / 下载"
                onClick={() => setShareOpen((value) => !value)}
              >
                <Share2 size={14} />
                <span className="transfer-actionlabel">局域网</span>
              </button>
              <button
                type="button"
                className={'transfer-actionbtn' + (settingsOpen ? ' is-active' : '')}
                title="容量与清理设置"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings2 size={14} />
              </button>
              <button
                type="button"
                className="transfer-actionbtn"
                title="刷新"
                onClick={() => void reload()}
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className="transfer-actionbtn danger"
                title="全部移到回收站"
                disabled={!items.length}
                onClick={() => setClearing(true)}
              >
                <Trash2 size={14} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="transfer-actionbtn"
                title="恢复选中项"
                disabled={!selectedKeys.length}
                onClick={() => void restoreSelected()}
              >
                <RotateCcw size={14} />
                <span className="transfer-actionlabel">恢复</span>
              </button>
              <button
                type="button"
                className="transfer-actionbtn danger"
                title="清空回收站"
                disabled={!trash.length}
                onClick={() => setEmptyingTrash(true)}
              >
                <Trash2 size={14} />
                <span className="transfer-actionlabel">清空</span>
              </button>
            </>
          )}
        </div>

        {mode === 'browse' && browseFrom.kind === 'local' ? (
          <>
            <div className="transfer-readonly">
              <AlertCircle size={12} /> 本机文件为只读浏览：改名、新建、删除请回资源管理器，这里不会修改原文件。
            </div>
            <div className="transfer-roots">
              {roots.map((root) => (
                <button
                  key={root.path}
                  type="button"
                  className="transfer-chip"
                  title={root.path}
                  onClick={() => void loadBrowse(root.path)}
                >
                  {root.name}
                </button>
              ))}
              <button
                type="button"
                className="transfer-chip"
                title="在资源管理器中打开"
                onClick={() => browse?.path && void runAnyPath('reveal', browse.path)}
              >
                在资源管理器打开
              </button>
            </div>
          </>
        ) : null}

        {mode === 'station' ? (
          <>
            {tab === 'station' ? (
              <>
                {items.length ? (
                  <div className="transfer-drop-hint">
                    <Upload size={12} />
                      拖动条目可排序；拖到文件夹上可移入；按住 Alt 拖动可拖出。拖入外部文件会复制一份，原文件不受影响
                  </div>
                ) : null}
                {sharePanel}
              </>
            ) : (
              <div className="transfer-trashhint">
                <Trash2 size={12} />
                删除的内容会先放在这里；恢复不丢东西，彻底删除才释放空间。
                {usage?.autoCleanDays ? '超过 ' + usage.autoCleanDays + ' 天会自动清理。' : ''}
              </div>
            )}
            {filtersRow}
            <section className={'transfer-list layout-' + layout}>
              {tab === 'station' && loading && !items.length ? (
                <p className="transfer-placeholder">正在读取…</p>
              ) : null}
              {tab === 'station' && !loading && !items.length ? (
                <div className="transfer-empty">
                  <span className="transfer-empty-icon">
                    <Upload size={22} />
                  </span>
                  <strong>中转站还是空的</strong>
                  <p>把图片、文件或文件夹拖进来，或者用上面的按钮添加。</p>
                  <div className="transfer-empty-actions">
                    <button className="transfer-btn primary" type="button" onClick={() => void pick('files')}>
                      选择文件
                    </button>
                    <button className="transfer-btn" type="button" onClick={() => void pick('folder')}>
                      选择文件夹
                    </button>
                    <button className="transfer-btn" type="button" onClick={() => void createStationFolder()}>
                      <FolderPlus size={13} /> 新建文件夹
                    </button>
                  </div>
                </div>
              ) : null}
              {tab === 'station' && !loading && items.length > 0 && stationEntries.length === 0 ? (
                <p className="transfer-placeholder">没有匹配的内容，换个关键词或清空筛选。</p>
              ) : null}
              {tab === 'trash' && !trash.length ? (
                <div className="transfer-empty">
                  <span className="transfer-empty-icon">
                    <Trash2 size={22} />
                  </span>
                  <strong>回收站是空的</strong>
                  <p>删除中转站条目后会先放在这里，可以随时恢复。</p>
                </div>
              ) : null}
              {tab === 'trash' && trash.length > 0 && trashEntries.length === 0 ? (
                <p className="transfer-placeholder">没有匹配的内容，换个关键词或清空筛选。</p>
              ) : null}
              {((tab === 'station' && stationEntries.length > 0) || (tab === 'trash' && trashEntries.length > 0)) ? (
                <TransferFiles
                  entries={tab === 'trash' ? trashEntries : stationEntries}
                  layout={layout}
                  sortKey={sortKey}
                  sortDir={sortDir}
                  onSort={sortBy}
                  selectedKeys={selectedKeys}
                  onSelect={selectEntry}
                  renamingKey={renaming?.source === 'station' ? renaming.key : null}
                  renameValue={renaming?.value || ''}
                  onRenameChange={(value) => setRenaming((current) => (current ? { ...current, value } : current))}
                  onRenameCommit={() => void commitRename()}
                  onRenameCancel={cancelRename}
                  onOpen={openEntry}
                    onMenu={openMenu}
                    onDragStart={(entry, event) => void startDrag(entry, event)}
                    reorderable={tab === 'station' && mode === 'station'}
                    reorderKey={reorderKey}
                    onReorderStart={(entry) => setReorderKey(entry.key)}
                    onReorderEnd={() => setReorderKey(null)}
                    onReorder={(draggedKey, targetKey, after) =>
                      void reorderStation(draggedKey, targetKey, after)
                    }
                    onMoveInto={(draggedKey, targetKey) =>
                      void moveEntryInto(draggedKey, targetKey)
                    }
                    empty={null}
                />
              ) : null}
            </section>
          </>
        ) : (
          <>
            {filtersRow}
            <section className={'transfer-list layout-' + layout}>
              {browseBusy ? <p className="transfer-placeholder">正在读取…</p> : null}
              {!browseBusy && browse && browseEntries.length === 0 ? (
                <div className="transfer-empty">
                  <span className="transfer-empty-icon">
                    <FolderOpen size={22} />
                  </span>
                  <strong>{browseQuery ? '没有匹配的文件' : '这个文件夹是空的'}</strong>
                  <p>{browseQuery ? '换个关键词试试。' : '可以回到中转站，或从本机把内容加入中转站。'}</p>
                  <div className="transfer-empty-actions">
                    <button className="transfer-btn" type="button" onClick={backToStation}>
                      返回中转站
                    </button>
                  </div>
                </div>
              ) : null}
              {!browseBusy && browseEntries.length > 0 ? (
                <TransferFiles
                  entries={browseEntries}
                  layout={layout}
                  sortKey={sortKey}
                  sortDir={sortDir}
                  onSort={sortBy}
                  selectedKeys={selectedKeys}
                  onSelect={selectEntry}
                  renamingKey={renaming?.source === 'browse' ? renaming.key : null}
                  renameValue={renaming?.value || ''}
                  onRenameChange={(value) => setRenaming((current) => (current ? { ...current, value } : current))}
                  onRenameCommit={() => void commitRename()}
                  onRenameCancel={cancelRename}
                  onOpen={openEntry}
                  onMenu={openMenu}
                  onDragStart={(entry, event) => void startDrag(entry, event)}
                  reorderable
                  reorderKey={reorderKey}
                  onReorderStart={(entry) => setReorderKey(entry.key)}
                  onReorderEnd={() => setReorderKey(null)}
                  onReorder={() => undefined}
                  onMoveInto={(draggedKey, targetKey) =>
                    void moveEntryInto(draggedKey, targetKey)
                  }
                  empty={null}
                />
              ) : null}
              {browse?.hasMore ? (
                <div className="transfer-more">
                  <button
                    className="transfer-btn"
                    type="button"
                    disabled={browseAppending}
                    onClick={() => void loadBrowse(browse.path, true)}
                  >
                    {browseAppending
                      ? '正在加载…'
                      : '加载更多（已显示 ' + browse.entries.length + ' / ' + browse.total + '）'}
                  </button>
                </div>
              ) : browse && browse.total > 0 && !browseQuery ? (
                <div className="transfer-more muted">共 {browse.total} 项</div>
              ) : null}
            </section>
          </>
        )}
      </div>

      {selectedKeys.length > 0 ? (
        <div className="transfer-actionbar">
          <span>
            已选 {selectedKeys.length} 项 · {formatSize(selectedEntries.reduce((sum, entry) => sum + entry.size, 0))}
          </span>
          <span className="transfer-bar-spacer" />
          {mode === 'station' && selectedEntries.length === 1 && selectedEntries[0].item ? (
            <>
              <CopyObjectLinkButton
                kind="transfer"
                id={selectedEntries[0].item.id}
                className="transfer-btn"
                size={13}
                title="复制中转站内部链接"
              />
              <button type="button" className="transfer-btn" onClick={() => void sendSelectedTo('memo')}>
                <StickyNote size={13} /> 发送到笔记
              </button>
              <button type="button" className="transfer-btn" onClick={() => void sendSelectedTo('whiteboard')}>
                <Pencil size={13} /> 发送到白板
              </button>
            </>
          ) : null}
          {tab === 'trash' ? (
            <>
              <button type="button" className="transfer-btn" onClick={() => void restoreSelected()}>
                <RotateCcw size={13} /> 恢复
              </button>
              <button
                type="button"
                className="transfer-btn danger"
                onClick={() =>
                  setPurging(
                    selectedEntries
                      .map((entry) => entry.item)
                      .filter((item): item is TransferItem => Boolean(item))
                  )
                }
              >
                <Trash2 size={13} /> 彻底删除
              </button>
            </>
          ) : mode === 'browse' ? (
            <>
              {browseFrom.kind === 'station' ? (
                <>
                  <button
                    type="button"
                    className="transfer-btn"
                    onClick={() => selectedEntries[0] && startRename(selectedEntries[0])}
                  >
                    重命名
                  </button>
                  <button
                    type="button"
                    className="transfer-btn"
                    title="复制选中条目的路径（每行一条）"
                    onClick={() => void copySelectedPaths()}
                  >
                    <Copy size={13} /> 复制路径
                  </button>
                  <button
                    type="button"
                    className="transfer-btn danger"
                    onClick={() => setRemovingPaths(selectedEntries)}
                  >
                    <Trash2 size={13} /> 删除
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="transfer-btn primary"
                  onClick={() =>
                    void addPaths(
                      selectedEntries.map((entry) => entry.path).filter((path): path is string => Boolean(path))
                    )
                  }
                >
                  <Upload size={13} /> 加入中转站
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="transfer-btn"
                onClick={() => selectedEntries[0] && startRename(selectedEntries[0])}
              >
                重命名
              </button>
              <button
                type="button"
                className="transfer-btn"
                title="复制选中条目的暂存路径（每行一条）"
                onClick={() => void copySelectedPaths()}
              >
                <Copy size={13} /> 复制路径
              </button>
              <button
                type="button"
                className="transfer-btn"
                onClick={() => selectedEntries[0]?.item && void duplicateItem(selectedEntries[0].item)}
              >
                <Copy size={13} /> 复制副本
              </button>
              <button
                type="button"
                className="transfer-btn"
                onClick={() => void favoriteSelected()}
              >
                <Star size={13} /> 收藏
              </button>
              <button
                type="button"
                className="transfer-btn"
                onClick={() =>
                  setTagDialog({
                    id: selectedEntries[0]?.item?.id || '',
                    value: (selectedEntries[0]?.item?.tags || []).join(', ')
                  })
                }
              >
                <Tag size={13} /> 标签
              </button>
              <button
                type="button"
                className="transfer-btn danger"
                onClick={() => {
                  const targets = selectedEntries
                    .map((entry) => entry.item)
                    .filter((item): item is TransferItem => Boolean(item));
                  if (targets.length) setRemoving(targets);
                }}
              >
                <Trash2 size={13} /> 删除
              </button>
            </>
          )}
          <button type="button" className="transfer-icon" title="取消选择" onClick={() => setSelectedKeys([])}>
            <X size={14} />
          </button>
        </div>
      ) : null}

      {progress ? (
        <div className={'transfer-progressbar phase-' + progress.phase}>
          <div className="transfer-progress-copy">
            <Loader2 size={13} className="transfer-spin" />
            <span>
              {progress.phase === 'copying'
                ? '正在复制 ' + progress.index + '/' + progress.total + '：' + progress.name
                : progress.phase === 'cancelled'
                  ? '已取消'
                  : progress.phase === 'error'
                    ? '复制失败'
                    : '已完成'}
            </span>
            {progress.totalBytes ? (
              <small>
                {formatSize(progress.bytes)} / {formatSize(progress.totalBytes)}
              </small>
            ) : null}
          </div>
          <div className="transfer-progress-track">
            <span
              style={{
                width:
                  progress.phase === 'done'
                    ? '100%'
                    : progress.totalBytes
                      ? Math.min(100, (progress.bytes / progress.totalBytes) * 100) + '%'
                      : '8%'
              }}
            />
          </div>
          {progress.phase === 'copying' ? (
            <button
              type="button"
              className="transfer-btn"
              onClick={() => {
                if (batchRef.current) void bridge().transferCancel?.(batchRef.current);
              }}
            >
              取消
            </button>
          ) : null}
        </div>
      ) : null}

      {toast ? (
        <div className={'transfer-toast ' + toast.kind}>
          {toast.kind === 'ok' ? <Check size={14} /> : <AlertCircle size={14} />}
          <span>{toast.text}</span>
        </div>
      ) : null}

      {menu ? (
        <>
          <div
            className="transfer-menu-backdrop"
            onMouseDown={() => setMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu(null);
            }}
          />
          <div
            className="transfer-menu"
            style={{
              left: Math.max(8, Math.min(menu.x, window.innerWidth - 220)),
              top: Math.max(8, Math.min(menu.y, window.innerHeight - 340))
            }}
          >
            {menu.entry ? (
              <>
                {menu.source !== 'trash' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(null);
                      openEntry(menu.entry!);
                    }}
                  >
                    {menu.entry.kind === 'folder' ? '打开文件夹' : '打开'}
                    <kbd>Enter</kbd>
                  </button>
                ) : null}
                {menu.source === 'station' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.item) void toggleFavorite(menu.entry.item);
                      }}
                    >
                      {menu.entry.item?.favorite ? '取消收藏' : '收藏'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.item) {
                          setTagDialog({
                            id: menu.entry.item.id,
                            value: (menu.entry.item.tags || []).join(', ')
                          });
                        }
                      }}
                    >
                      设置标签
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.item) void duplicateItem(menu.entry.item);
                      }}
                    >
                      复制副本
                    </button>
                  </>
                ) : null}
                {menu.source === 'station' || menu.source === 'browse' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(null);
                      if (menu.entry) startRename(menu.entry);
                    }}
                    disabled={menu.source === 'browse' && browseFrom.kind === 'local'}
                  >
                    重命名
                    <kbd>F2</kbd>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setMenu(null);
                    void copyPathOfEntry(menu.entry!);
                  }}
                >
                  复制路径
                </button>
                {menu.source === 'station' && menu.entry.item ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.item) void copyItemPath(menu.entry.item, 'original');
                      }}
                      disabled={!menu.entry.item.originalPath || menu.entry.item.sourceExists === false}
                    >
                      {menu.entry.item.sourceExists === false ? '原路径已失效' : '复制原路径'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.item) void runItem('reveal', menu.entry.item);
                      }}
                    >
                      在资源管理器中显示
                    </button>
                    <button
                      className="danger"
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        const targets = selectedKeys.length
                          ? selectedEntries
                              .map((entry) => entry.item)
                              .filter((item): item is TransferItem => Boolean(item))
                          : menu.entry?.item
                            ? [menu.entry.item]
                            : [];
                        if (targets.length) setRemoving(targets);
                      }}
                    >
                      删除
                      <kbd>Delete</kbd>
                    </button>
                  </>
                ) : menu.source === 'browse' && menu.entry.path ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.path) void addPaths([menu.entry.path]);
                      }}
                    >
                      加入中转站
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (menu.entry?.path) void runAnyPath('reveal', menu.entry.path);
                      }}
                    >
                      在资源管理器中显示
                    </button>
                    {browseFrom.kind === 'station' ? (
                      <button
                        className="danger"
                        type="button"
                        onClick={() => {
                          setMenu(null);
                          if (menu.entry) setRemovingPaths(selectedKeys.length ? selectedEntries : [menu.entry]);
                        }}
                      >
                        删除
                      </button>
                    ) : null}
                  </>
                ) : null}
                {menu.source === 'trash' && menu.entry.item ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        const target = menu.entry?.item;
                        if (target) {
                          const api = bridge();
                          void invoke(
                            api.transferRestore ? () => api.transferRestore!(target.id) : undefined,
                            '缺少 transferRestore'
                          ).then(() => {
                            void loadTrash();
                            void reload(true);
                          });
                        }
                      }}
                    >
                      恢复
                    </button>
                    <button
                      className="danger"
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        const targets = selectedKeys.length
                          ? selectedEntries
                              .map((entry) => entry.item)
                              .filter((item): item is TransferItem => Boolean(item))
                          : menu.entry?.item
                            ? [menu.entry.item]
                            : [];
                        if (targets.length) setPurging(targets);
                      }}
                    >
                      彻底删除
                    </button>
                  </>
                ) : null}
              </>
            ) : (
              <>
                {tab === 'station' && mode === 'station' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        void createStationFolder();
                      }}
                    >
                      新建文件夹
                      <kbd>Ctrl+N</kbd>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        void pick('files');
                      }}
                    >
                      添加文件
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        void pick('folder');
                      }}
                    >
                      添加文件夹
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        void openLocalBrowser();
                      }}
                    >
                      浏览本机文件
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        void reload();
                      }}
                    >
                      刷新
                    </button>
                  </>
                ) : tab === 'trash' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(null);
                      setEmptyingTrash(true);
                    }}
                  >
                    清空回收站
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        backToStation();
                      }}
                    >
                      返回中转站
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenu(null);
                        if (browse?.path) setPathDialog(browse.path);
                      }}
                    >
                      输入路径
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </>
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
              <button className="transfer-icon" type="button" title="打开" onClick={() => void runItem('open', preview)}>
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
              <button className="transfer-icon" type="button" title="关闭预览" onClick={() => setPreview(null)}>
                <X size={15} />
              </button>
            </header>
            <div className="transfer-preview-body">
              {preview.preview || preview.thumb ? (
                <img src={preview.preview || preview.thumb} alt={preview.name} draggable={false} />
              ) : (
                <p className="transfer-placeholder">这张图暂时无法生成预览，可以点上面的「打开」用系统看图工具查看。</p>
              )}
            </div>
            <footer className="transfer-preview-foot">
              {formatSize(preview.size)} · {formatTime(preview.createdAt)}
              {preview.tags?.length ? ' · ' + preview.tags.join(' / ') : ''}
            </footer>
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
              <button className="transfer-icon" type="button" title="打开" onClick={() => void runAnyPath('open', anyPreview.path)}>
                <ExternalLink size={15} />
              </button>
              <button className="transfer-icon" type="button" title="关闭" onClick={() => setAnyPreview(null)}>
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

      {settingsOpen ? (
        <>
          <div className="transfer-settings-backdrop" onMouseDown={() => setSettingsOpen(false)} />
          <div className="transfer-settings" role="dialog" aria-modal="true" aria-label="中转站设置">
            <header>
              <strong>中转站设置</strong>
              <button type="button" className="transfer-icon" title="关闭" onClick={() => setSettingsOpen(false)}>
                <X size={14} />
              </button>
            </header>
              <div className="transfer-settings-usage">
              <div>
                <span>中转站</span>
                <strong>{usage ? formatSize(usage.activeSize) : '—'}</strong>
                <small>{usage?.activeCount || 0} 项</small>
              </div>
              <div>
                <span>回收站</span>
                <strong>{usage ? formatSize(usage.trashSize) : '—'}</strong>
                <small>{usage?.trashCount || 0} 项</small>
                </div>
              </div>
              <div className="transfer-settings-path">
                <span>文件保存位置</span>
                <code title={config.storageDir || '随应用数据目录'}>
                  {config.storageDir || '随应用数据目录（userData/transfer/files）'}
                </code>
                <div className="transfer-settings-actions">
                  <button
                    type="button"
                    className="transfer-btn"
                    disabled={storageBusy}
                    onClick={() => void chooseStorageDir()}
                  >
                    <FolderOpen size={13} /> {storageBusy ? '迁移中…' : '更改位置'}
                  </button>
                  {config.storageDir ? (
                    <button
                      type="button"
                      className="transfer-btn"
                      disabled={storageBusy}
                      onClick={() => setStorageConfirm(null)}
                    >
                      恢复默认
                    </button>
                  ) : null}
                </div>
              </div>
              <label className="transfer-settings-row">
              <span>回收站自动清理</span>
              <select
                value={config.autoCleanDays}
                disabled={cleanBusy}
                onChange={(event) => void setAutoClean(Number(event.target.value))}
              >
                <option value={0}>不自动清理</option>
                <option value={7}>7 天</option>
                <option value={30}>30 天</option>
                <option value={90}>90 天</option>
              </select>
            </label>
            <div className="transfer-settings-actions">
              <button type="button" className="transfer-btn" onClick={() => void cleanNow()} disabled={cleanBusy || !usage?.trashCount}>
                <Trash2 size={13} /> 立即清空回收站
              </button>
              <button
                type="button"
                className="transfer-btn"
                onClick={() => {
                  const api = bridge();
                  void invoke(
                    api.transferOpenRoot ? () => api.transferOpenRoot!() : undefined,
                    '缺少 transferOpenRoot'
                  );
                }}
              >
                <FolderOpen size={13} /> 打开中转目录
              </button>
            </div>
              <p className="transfer-settings-hint">
                中转站里的内容是副本，删除不影响原文件；原始文件被移动后，来源会标记为失效。
                更改保存位置时会把现有副本一起复制过去，成功后才删除旧副本。
              </p>
          </div>
        </>
      ) : null}

      {pathDialog !== null ? (
        <div className="transfer-dialog-backdrop" onMouseDown={() => setPathDialog(null)}>
          <form
            className="transfer-dialog"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              const target = pathDialog.trim();
              setPathDialog(null);
              if (target) void loadBrowse(target);
            }}
          >
            <strong>打开文件夹</strong>
            <input
              autoFocus
              value={pathDialog}
              spellCheck={false}
              placeholder="C:\Users\你的名字\Downloads"
              onChange={(event) => setPathDialog(event.target.value)}
            />
            <div className="transfer-dialog-actions">
              <button type="button" className="transfer-btn" onClick={() => setPathDialog(null)}>
                取消
              </button>
              <button type="submit" className="transfer-btn primary">
                打开
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {tagDialog ? (
        <div className="transfer-dialog-backdrop" onMouseDown={() => setTagDialog(null)}>
          <form
            className="transfer-dialog"
            onMouseDown={(event) => event.stopPropagation()}
            onSubmit={(event) => {
              event.preventDefault();
              void saveTags();
            }}
          >
            <strong>设置标签</strong>
            <input
              autoFocus
              value={tagDialog.value}
              placeholder="用逗号分隔，例如：工作, 待发送"
              onChange={(event) => setTagDialog({ ...tagDialog, value: event.target.value })}
            />
            <div className="transfer-dialog-actions">
              <button type="button" className="transfer-btn" onClick={() => setTagDialog(null)}>
                取消
              </button>
              <button type="submit" className="transfer-btn primary">
                保存
              </button>
            </div>
          </form>
        </div>
      ) : null}

        <ConfirmDialog
          open={storageConfirm !== undefined}
          title={storageConfirm === null ? '恢复到默认保存位置？' : '迁移中转站文件？'}
          description={
            storageConfirm === null
              ? '现有中转站副本会复制回应用数据目录，成功后才删除旧目录。'
              : '会把现有中转站副本复制到：' + (storageConfirm || '') + '，成功后才删除旧目录。'
          }
          confirmText={storageConfirm === null ? '恢复默认' : '迁移'}
          onConfirm={() => void applyStorageDir(storageConfirm === null ? null : storageConfirm || '')}
          onCancel={() => setStorageConfirm(undefined)}
        />
        <ConfirmDialog
          open={Boolean(removing)}
        title={removing && removing.length > 1 ? '删除这 ' + removing.length + ' 项？' : '删除这一项？'}
        description="会移到回收站，可在回收站恢复；原文件不受影响。"
        confirmText="移到回收站"
        onConfirm={() => void confirmRemove()}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={Boolean(removingPaths)}
        title={removingPaths && removingPaths.length > 1 ? '删除这 ' + removingPaths.length + ' 项？' : '删除这一项？'}
        description="会从中转站副本里彻底删除，无法恢复；原文件不受影响。"
        confirmText="删除"
        onConfirm={() => void confirmRemovePaths()}
        onCancel={() => setRemovingPaths(null)}
      />
      <ConfirmDialog
        open={Boolean(purging)}
        title="彻底删除？"
        description="彻底删除后无法恢复，空间会立即释放。"
        confirmText="彻底删除"
        onConfirm={() => void confirmPurge()}
        onCancel={() => setPurging(null)}
      />
      <ConfirmDialog
        open={clearing}
        title="全部移到回收站？"
        description="中转站的条目会全部移到回收站，可以恢复；原文件不受影响。"
        confirmText="全部移到回收站"
        onConfirm={() => void confirmClear()}
        onCancel={() => setClearing(false)}
      />
      <ConfirmDialog
        open={emptyingTrash}
        title="清空回收站？"
        description="回收站里的副本会被彻底删除，无法恢复；原文件不受影响。"
        confirmText="清空回收站"
        onConfirm={() => void confirmEmptyTrash()}
        onCancel={() => setEmptyingTrash(false)}
      />

      {dragging ? (
        <div className="transfer-drop-overlay" aria-hidden>
          <Upload size={22} />
          <strong>松开即可加入中转站</strong>
          <span>会复制一份，原文件不会移动</span>
        </div>
      ) : null}
    </div>
  );
}
