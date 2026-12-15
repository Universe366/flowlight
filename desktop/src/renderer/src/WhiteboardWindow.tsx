import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDown, ArrowUp, Camera, Check, ChevronsDown, ChevronsUp, Circle, Copy, Diamond, Download, Eraser, ExternalLink, Eye,
  GitBranch, Hand, House, ImagePlus, Lock, LockOpen, Map as MapIcon, Maximize, Minus, MousePointer2, MoveRight, Pencil, Plus, Redo2,
  RotateCw, Square, StickyNote, Trash2, Type, Undo2, Upload, X, ZoomIn, ZoomOut
} from 'lucide-react';
import type { WhiteboardMeta } from '../../shared/types';
import {
  PEN_COLORS, STICKY_COLORS, boardToSvg, boundsOf, clampView, elementCenter, elementRotation, hitTopElement,
  imageCorners, isBoxElement, isElementLocked, moveElement, normalizeAngle, normalizeRect, pointsToPath, rotatePoint, unionBounds, wbId, textLines
} from './lib/whiteboardModel';
import type { WbBoxElement, WbDiagram, WbElement, WbImage, WbLine, WbPoint, WbShape, WbSticky, WbStroke, WbText, WbView } from './lib/whiteboardModel';
import { diagramToSvg, svgToPngBase64 } from './lib/diagramExport';
import { CopyObjectLinkButton } from './components/CopyObjectLinkButton';
import { MemoDiagramStudio } from './components/MemoDiagramStudio';
import './memo.css';
import './whiteboard.css';

type Tool = 'select' | 'hand' | 'pen' | 'eraser' | 'rect' | 'ellipse' | 'diamond' | 'line' | 'arrow' | 'text' | 'sticky';

type Interaction =
  | { kind: 'pan'; startClient: WbPoint; startView: WbView }
  | { kind: 'move'; ids: string[]; startWorld: WbPoint; originals: WbElement[]; before: WbElement[] }
  | { kind: 'resize'; id: string; startWorld: WbPoint; original: WbElement; before: WbElement[] }
  | { kind: 'rotate'; id: string; center: WbPoint; startAngle: number; original: WbBoxElement; before: WbElement[] }
  | { kind: 'pen'; id: string; before: WbElement[]; changed: boolean }
  | { kind: 'erase'; before: WbElement[]; changed: boolean }
  | { kind: 'shape'; id: string; tool: 'rect' | 'ellipse' | 'diamond' | 'line' | 'arrow'; start: WbPoint; before: WbElement[] }
  | { kind: 'marquee'; start: WbPoint; current: WbPoint; additive: boolean; base: string[] };

const TOOL_ITEMS: Array<{ id: Tool; label: string; key: string; icon: typeof Pencil }> = [
  { id: 'select', label: '选择 / 移动', key: 'V', icon: MousePointer2 },
  { id: 'hand', label: '抓手 / 平移画布', key: 'H', icon: Hand },
  { id: 'pen', label: '画笔', key: 'P', icon: Pencil },
  { id: 'eraser', label: '橡皮（点击删除元素）', key: 'E', icon: Eraser },
  { id: 'rect', label: '矩形', key: 'R', icon: Square },
  { id: 'ellipse', label: '椭圆', key: 'O', icon: Circle },
  { id: 'diamond', label: '菱形', key: 'D', icon: Diamond },
  { id: 'line', label: '直线', key: 'L', icon: Minus },
  { id: 'arrow', label: '箭头', key: 'A', icon: MoveRight },
  { id: 'text', label: '文字', key: 'T', icon: Type },
  { id: 'sticky', label: '便签', key: 'N', icon: StickyNote }
];

const SHAPE_TOOLS: Tool[] = ['rect', 'ellipse', 'diamond', 'line', 'arrow'];

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true;
}

function cloneWithNewId(element: WbElement): WbElement {
  const copy = JSON.parse(JSON.stringify(element)) as WbElement;
  copy.id = wbId(copy.type);
  return copy;
}

function arrowPoints(line: WbLine): string {
  const angle = Math.atan2(line.y2 - line.y1, line.x2 - line.x1);
  const size = Math.max(10, line.strokeWidth * 3.4);
  const bx = line.x2 - Math.cos(angle) * size;
  const by = line.y2 - Math.sin(angle) * size;
  const p1x = bx + Math.cos(angle + Math.PI / 2) * size * 0.55;
  const p1y = by + Math.sin(angle + Math.PI / 2) * size * 0.55;
  const p2x = bx + Math.cos(angle - Math.PI / 2) * size * 0.55;
  const p2y = by + Math.sin(angle - Math.PI / 2) * size * 0.55;
  return `${line.x2},${line.y2} ${p1x},${p1y} ${p2x},${p2y}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(blob);
  });
}

/** 把截图 data URL 转成 File，避免 fetch(data:) 被 CSP 的 connect-src 拦截。 */
function dataUrlToFile(dataUrl: string, name = 'screenshot.png'): File {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('截图数据无效');
  const head = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/png';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}

/** 把白板内图片资源迁移到 memo-assets 文件：旧版 data URL 在下次打开该白板时自动转换。 */
async function migrateRecordImages(record: { id: string; name: string; data: string }): Promise<{ id: string; name: string; data: string }> {
  try {
    const parsed = JSON.parse(record.data || '{}') as { elements?: WbElement[]; view?: unknown };
    const list = Array.isArray(parsed.elements) ? parsed.elements : [];
    let changed = false;
    for (const item of list) {
      if (item.type !== 'image' || !/^data:image\//i.test(item.url)) continue;
      const saved = await window.bsub.memoAddImage?.(item.url);
      if (saved?.ok) {
        item.url = saved.data.url;
        changed = true;
      }
    }
    if (!changed) return record;
    const data = JSON.stringify({ elements: list, view: parsed.view || { x: 0, y: 0, zoom: 1 } });
    const saved = await window.bsub.whiteboardSave?.({ id: record.id, name: record.name, data });
    return saved?.ok ? { ...record, data } : { ...record, data };
  } catch {
    return record;
  }
}

/** 导出时把内部图片协议解析成 data URL，保证 SVG/PNG 脱离本程序也能显示图片。 */
async function resolveExportImages(elements: WbElement[]): Promise<WbElement[]> {
  return Promise.all(elements.map(async (item) => {
    if (item.type !== 'image' || !/^shizi-memo:\/\//i.test(item.url)) return item;
    try {
      const response = await fetch(item.url);
      if (!response.ok) return item;
      return { ...item, url: await blobToDataUrl(await response.blob()) };
    } catch {
      return item;
    }
  }));
}

async function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 400, height: img.naturalHeight || 300 });
    img.onerror = () => reject(new Error('图片解析失败'));
    img.src = url;
  });
}

/** 缩放大图，避免每张图片都把白板 JSON 撑得过大。 */
async function compressImageDataUrl(dataUrl: string, maxSide = 1800): Promise<string> {
  const size = await imageSize(dataUrl);
  if (Math.max(size.width, size.height) <= maxSide && dataUrl.length < 1_800_000) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      try {
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/** 白板里的原生图表元素：按元素宽高缩放 Mermaid 渲染结果。 */
function WhiteboardDiagram({ element }: { element: WbDiagram }) {
  const built = useMemo(() => diagramToSvg(element.source), [element.source]);
  if (!built) {
    return (
      <g>
        <rect x={element.x} y={element.y} width={element.width} height={element.height} rx={10} fill="#f8fafc" stroke="#cbd5e1" />
        <text x={element.x + 14} y={element.y + 26} fontSize={13} fill="#64748b">图表无法渲染，双击重新编辑</text>
      </g>
    );
  }
  const inner = built.svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const sx = element.width / Math.max(1, built.width);
  const sy = element.height / Math.max(1, built.height);
  return (
    <g
      transform={`translate(${element.x} ${element.y}) scale(${sx} ${sy})`}
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}

export function WhiteboardWindow({ embedded = false, request }: { embedded?: boolean; request?: { at: number; boardId?: string } }) {
  const [boards, setBoards] = useState<WhiteboardMeta[]>([]);
  const [boardId, setBoardId] = useState('');
  const [boardName, setBoardName] = useState('未命名白板');
  const [elements, setElements] = useState<WbElement[]>([]);
  const [view, setView] = useState<WbView>({ x: 0, y: 0, zoom: 1 });
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(PEN_COLORS[0]);
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [stickyColor, setStickyColor] = useState(STICKY_COLORS[0]);
  const [dashed, setDashed] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const dirtyRef = useRef(false);
  const [status, setStatus] = useState('正在读取白板…');
  const [spaceDown, setSpaceDown] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [panning, setPanning] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [canvasSize, setCanvasSize] = useState({ width: 0, height: 0 });
  const [shotBusy, setShotBusy] = useState(false);
  const [diagramDraft, setDiagramDraft] = useState<{ id?: string; source?: string } | null>(null);
  const [marquee, setMarquee] = useState<{ start: WbPoint; current: WbPoint } | null>(null);

  const elementsRef = useRef<WbElement[]>([]);
  const viewRef = useRef<WbView>({ x: 0, y: 0, zoom: 1 });
  const boardIdRef = useRef('');
  const boardNameRef = useRef('未命名白板');
  const selectedIdRef = useRef<string | null>(null);
  const selectedIdsRef = useRef<string[]>([]);
  const editingIdRef = useRef<string | null>(null);
  const draftTextRef = useRef('');
  const editBeforeRef = useRef<WbElement[] | null>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const pastRef = useRef<WbElement[][]>([]);
  const futureRef = useRef<WbElement[][]>([]);
  const saveTimerRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const statusTimerRef = useRef<number | null>(null);
  const handledWhiteboardRequestRef = useRef(0);
  const clipboardRef = useRef<WbElement[]>([]);

  elementsRef.current = elements;
  viewRef.current = view;
  readyRef.current = ready;
  boardIdRef.current = boardId;
  boardNameRef.current = boardName;
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const setSelectedId = useCallback((id: string | null) => setSelectedIds(id ? [id] : []), []);
  selectedIdRef.current = selectedId;
  selectedIdsRef.current = selectedIds;
  editingIdRef.current = editingId;
  draftTextRef.current = draftText;

  const flash = useCallback((message: string) => {
    setStatus(message);
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatus(''), 2200);
  }, []);

  const persist = useCallback(async (targetId = boardIdRef.current, name = boardNameRef.current) => {
    if (!targetId) return;
    const data = JSON.stringify({ elements: elementsRef.current, view: viewRef.current });
    const res = await window.bsub.whiteboardSave?.({ id: targetId, name, data });
    if (res?.ok) {
      setBoards((list) => list.map((item) => (item.id === res.data.id ? res.data : item)));
    } else if (res && !res.ok) {
      flash('保存失败：' + res.error);
    }
  }, [flash]);

  const recordHistory = useCallback((snapshot: WbElement[]) => {
    pastRef.current.push(snapshot);
    if (pastRef.current.length > 80) pastRef.current.shift();
    futureRef.current = [];
  }, []);

  const commitElements = useCallback((next: WbElement[], record = true, before?: WbElement[]) => {
    if (record) recordHistory(before || elementsRef.current);
    elementsRef.current = next;
    setElements(next);
  }, [recordHistory]);

  const applyRecord = useCallback((record: { id: string; name: string; data: string }) => {
    let parsed: { elements?: WbElement[]; view?: WbView } = {};
    try {
      parsed = JSON.parse(record.data || '{}');
    } catch {
      parsed = {};
    }
    const list = Array.isArray(parsed.elements) ? parsed.elements.filter((item) => item && typeof item.id === 'string') : [];
    const nextView = clampView(parsed.view || { x: 0, y: 0, zoom: 1 });
    elementsRef.current = list;
    viewRef.current = nextView;
    boardIdRef.current = record.id;
    boardNameRef.current = record.name || '未命名白板';
    setElements(list);
    setView(nextView);
    setBoardId(record.id);
    setBoardName(record.name || '未命名白板');
    setSelectedId(null);
    setEditingId(null);
    editingIdRef.current = null;
    pastRef.current = [];
    futureRef.current = [];
  }, []);

  useEffect(() => {
    let alive = true;
    const init = async () => {
      const listed = await window.bsub.whiteboardList?.();
      let list = listed?.ok ? listed.data : [];
      if (!list.length) {
        const id = 'wb-' + Date.now().toString(36);
        const saved = await window.bsub.whiteboardSave?.({
          id,
          name: '我的白板',
          data: JSON.stringify({ elements: [], view: { x: 0, y: 0, zoom: 1 } })
        });
        if (saved?.ok) list = [saved.data];
      }
      if (!alive) return;
      setBoards(list);
      const first = list[0];
      if (first) {
        const loaded = await window.bsub.whiteboardLoad?.(first.id);
        if (!alive) return;
        if (loaded?.ok && loaded.data) applyRecord(await migrateRecordImages(loaded.data));
      }
      setReady(true);
      setStatus('');
    };
    void init();
    return () => {
      alive = false;
    };
  }, [applyRecord]);

  // 自动保存：元素、视图、名称变化后 550ms 落盘。
  useEffect(() => {
    if (!ready || !boardId) return;
    dirtyRef.current = true;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      dirtyRef.current = false;
      void persist();
    }, 550);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [elements, view, boardName, boardId, ready, persist]);

  useEffect(() => () => {
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    // 切换到其他随身视图（组件卸载）时，把尚未落盘的最后一次修改写入。
    if (dirtyRef.current && readyRef.current) {
      dirtyRef.current = false;
      void persist();
    }
  }, [persist]);

  useEffect(() => (embedded ? undefined : window.bsub.onWhiteboardMaximized?.((value) => setMaximized(value))), [embedded]);

  const screenToWorld = useCallback((clientX: number, clientY: number): WbPoint => {
    const rect = svgRef.current?.getBoundingClientRect();
    const sx = clientX - (rect?.left || 0);
    const sy = clientY - (rect?.top || 0);
    const v = viewRef.current;
    return { x: (sx - v.x) / v.zoom, y: (sy - v.y) / v.zoom };
  }, []);

  const setViewBoth = useCallback((next: WbView) => {
    const clamped = clampView(next);
    viewRef.current = clamped;
    setView(clamped);
  }, []);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(elementsRef.current);
    elementsRef.current = previous;
    setElements(previous);
    setSelectedId(null);
    setEditingId(null);
    editingIdRef.current = null;
  }, []);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(elementsRef.current);
    elementsRef.current = next;
    setElements(next);
    setSelectedId(null);
  }, []);

  const finishEditing = useCallback(() => {
    const id = editingIdRef.current;
    if (!id) return;
    const text = draftTextRef.current;
    const target = elementsRef.current.find((item) => item.id === id);
    let next = elementsRef.current;
    if (target && target.type === 'text' && !text.trim()) {
      next = elementsRef.current.filter((item) => item.id !== id);
    } else if (target && (target.type === 'text' || target.type === 'sticky')) {
      next = elementsRef.current.map((item) => (item.id === id ? ({ ...item, text } as WbElement) : item));
    }
    elementsRef.current = next;
    setElements(next);
    const before = editBeforeRef.current;
    if (before && JSON.stringify(before) !== JSON.stringify(next)) recordHistory(before);
    editBeforeRef.current = null;
    editingIdRef.current = null;
    setEditingId(null);
    setDraftText('');
  }, [recordHistory]);

  const deleteSelected = useCallback(() => {
    const ids = new Set(selectedIdsRef.current);
    if (!ids.size) return;
    const locked = elementsRef.current.filter((item) => ids.has(item.id) && isElementLocked(item));
    const removable = new Set(
      elementsRef.current.filter((item) => ids.has(item.id) && !isElementLocked(item)).map((item) => item.id)
    );
    if (!removable.size) {
      if (locked.length) flash('已锁定，先解锁再删除');
      return;
    }
    if (locked.length) flash('已删除未锁定对象，锁定的对象保持不变');
    const next = elementsRef.current.filter((item) => !removable.has(item.id));
    commitElements(next, true);
    setSelectedIds((current) => current.filter((id) => !removable.has(id)));
  }, [commitElements, flash]);

  const toggleLockSelected = useCallback(() => {
    const ids = new Set(selectedIdsRef.current);
    if (!ids.size) return;
    const targets = elementsRef.current.filter((item) => ids.has(item.id));
    if (!targets.length) return;
    const lock = !targets.every((item) => isElementLocked(item));
    const next = elementsRef.current.map((item) =>
      ids.has(item.id) ? ({ ...item, locked: lock } as WbElement) : item
    );
    commitElements(next, true);
    flash(lock ? '已锁定' : '已解锁');
  }, [commitElements, flash]);

  const rotateSelectedBy = useCallback((delta: number) => {
    const id = selectedIdRef.current;
    if (!id) return;
    const target = elementsRef.current.find((item) => item.id === id);
    if (!target || !isBoxElement(target)) return;
    if (isElementLocked(target)) {
      flash('已锁定，先解锁再旋转');
      return;
    }
    const next = elementsRef.current.map((item) =>
      item.id === id && isBoxElement(item)
        ? ({ ...item, rotation: normalizeAngle((item.rotation || 0) + delta) } as WbElement)
        : item
    );
    commitElements(next, true);
  }, [commitElements, flash]);

  const duplicateSelected = useCallback(() => {
    const ids = new Set(selectedIdsRef.current);
    const originals = elementsRef.current.filter((item) => ids.has(item.id));
    if (!originals.length) return;
    const copies = originals.map((original) => {
      const copy = moveElement(cloneWithNewId(original), 26, 26);
      (copy as { locked?: boolean }).locked = false;
      return copy;
    });
    commitElements([...elementsRef.current, ...copies], true);
    setSelectedIds(copies.map((copy) => copy.id));
  }, [commitElements]);

  const copySelected = useCallback(() => {
    const ids = new Set(selectedIdsRef.current);
    const items = elementsRef.current
      .filter((item) => ids.has(item.id))
      .map((item) => JSON.parse(JSON.stringify(item)) as WbElement);
    if (!items.length) return;
    clipboardRef.current = items;
    flash('已复制 ' + items.length + ' 个对象');
  }, [flash]);

  const pasteClipboard = useCallback(() => {
    const items = clipboardRef.current;
    if (!items.length) return;
    const copies = items.map((item) => {
      const copy = moveElement(cloneWithNewId(item), 26, 26);
      (copy as { locked?: boolean }).locked = false;
      return copy;
    });
    commitElements([...elementsRef.current, ...copies], true);
    setSelectedIds(copies.map((copy) => copy.id));
    clipboardRef.current = copies.map((item) => JSON.parse(JSON.stringify(item)) as WbElement);
    flash('已粘贴 ' + copies.length + ' 个对象');
  }, [commitElements, flash]);

  const selectAllElements = useCallback(() => {
    if (!elementsRef.current.length) return;
    setSelectedIds(elementsRef.current.map((item) => item.id));
  }, []);

  const clearBoard = useCallback(() => {
    if (!elementsRef.current.length) return;
    if (!window.confirm('确定清空当前白板的全部元素吗？清空后仍可用 Ctrl+Z 撤销。')) return;
    commitElements([], true);
    setSelectedIds([]);
    editBeforeRef.current = null;
    editingIdRef.current = null;
    setEditingId(null);
    flash('已清空白板，可 Ctrl+Z 撤销');
  }, [commitElements, flash]);

  const moveSelectedLayer = useCallback((mode: 'front' | 'back' | 'up' | 'down') => {
    const ids = new Set(selectedIdsRef.current);
    if (!ids.size) return;
    const list = elementsRef.current;
    let next = list.slice();
    if (ids.size > 1 && (mode === 'front' || mode === 'back')) {
      const selected = list.filter((item) => ids.has(item.id));
      const rest = list.filter((item) => !ids.has(item.id));
      next = mode === 'front' ? [...rest, ...selected] : [...selected, ...rest];
    } else {
      const id = selectedIdRef.current || selectedIdsRef.current[0];
      const index = list.findIndex((item) => item.id === id);
      if (index < 0) return;
      const [item] = next.splice(index, 1);
      if (mode === 'front') next.push(item);
      else if (mode === 'back') next.unshift(item);
      else if (mode === 'up') next.splice(Math.min(next.length, index + 1), 0, item);
      else next.splice(Math.max(0, index - 1), 0, item);
    }
    if (next.every((element, i) => element === list[i])) return;
    commitElements(next, true);
  }, [commitElements]);

  const toggleDashed = useCallback(() => {
    const value = !dashed;
    setDashed(value);
    const ids = new Set(selectedIdsRef.current);
    if (!ids.size) return;
    let changed = false;
    const next = elementsRef.current.map((item) => {
      if (!ids.has(item.id) || isElementLocked(item)) return item;
      if (!['rect', 'ellipse', 'diamond', 'line', 'arrow'].includes(item.type)) return item;
      changed = true;
      return { ...item, dashed: value } as WbElement;
    });
    if (changed) commitElements(next, true);
  }, [commitElements, dashed]);

  const zoomBy = useCallback((factor: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const cx = (rect?.width || 800) / 2;
    const cy = (rect?.height || 600) / 2;
    const v = viewRef.current;
    const zoom = Math.min(4, Math.max(0.2, v.zoom * factor));
    const wx = (cx - v.x) / v.zoom;
    const wy = (cy - v.y) / v.zoom;
    setViewBoth({ zoom, x: cx - wx * zoom, y: cy - wy * zoom });
  }, [setViewBoth]);

  const fitView = useCallback(() => {
    const bounds = unionBounds(elementsRef.current);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!bounds || !rect) {
      setViewBoth({ x: 0, y: 0, zoom: 1 });
      return;
    }
    const pad = 70;
    const zoom = Math.min(2, Math.max(0.2, Math.min((rect.width - pad * 2) / bounds.width, (rect.height - pad * 2) / bounds.height)));
    setViewBoth({
      zoom,
      x: (rect.width - bounds.width * zoom) / 2 - bounds.x * zoom,
      y: (rect.height - bounds.height * zoom) / 2 - bounds.y * zoom
    });
  }, [setViewBoth]);

  const addImageFile = useCallback(async (file: File, point?: WbPoint) => {
    if (!file.type.startsWith('image/')) return;
    try {
      let saved: Awaited<ReturnType<NonNullable<typeof window.bsub.memoAddImage>>> | undefined;
      if (window.bsub.memoAddImageFile) {
        saved = await window.bsub.memoAddImageFile(file);
      }
      if (!saved?.ok) {
        // 内存里的 File（截图/粘贴）没有本地路径，退回 base64 保存；CSP 下也不能 fetch(data:)。
        const raw = await readFileAsDataUrl(file);
        const compressed = await compressImageDataUrl(raw);
        saved = await window.bsub.memoAddImage?.(compressed);
      }
      if (!saved?.ok) throw new Error(saved && !saved.ok ? saved.error : '图片保存失败');
      const url = saved.data.url;
      const size = await imageSize(url);
      const rect = containerRef.current?.getBoundingClientRect();
      const center = point || screenToWorld(
        (rect?.left || 0) + (rect?.width || 800) / 2,
        (rect?.top || 0) + (rect?.height || 600) / 2
      );
      const maxWidth = 360;
      const scale = Math.min(1, maxWidth / size.width);
      const width = Math.max(40, size.width * scale);
      const height = Math.max(30, size.height * scale);
      const image: WbImage = {
        id: wbId('img'), type: 'image',
        x: center.x - width / 2, y: center.y - height / 2,
        width, height, url
      };
      commitElements([...elementsRef.current, image], true);
      setSelectedId(image.id);
      flash('已添加图片：可拖动、右下角缩放、上方圆点旋转');
    } catch (error) {
      flash('图片添加失败：' + ((error as Error)?.message || '未知错误'));
    }
  }, [commitElements, flash, screenToWorld]);

  const captureScreenshot = useCallback(async () => {
    if (shotBusy) return;
    setShotBusy(true);
    try {
      const result = await window.bsub.captureRegion?.('whiteboard');
      if (!result) {
        flash('已取消截图');
        return;
      }
      if (result.action !== 'whiteboard' || !result.dataUrl) return;
      await addImageFile(dataUrlToFile(result.dataUrl));
    } catch (error) {
      flash('截图导入失败：' + ((error as Error)?.message || '未知错误'));
    } finally {
      setShotBusy(false);
    }
  }, [addImageFile, flash, shotBusy]);

  const saveDiagram = useCallback((source: string) => {
    const draft = diagramDraft;
    setDiagramDraft(null);
    if (!draft) return;
    if (draft.id) {
      const existing = elementsRef.current.find((item) => item.id === draft.id);
      if (!existing || existing.type !== 'diagram') return;
      const next = elementsRef.current.map((item) =>
        item.id === draft.id ? ({ ...existing, source } as WbElement) : item
      );
      commitElements(next, true);
      setSelectedId(draft.id);
      flash('图表已更新');
      return;
    }
    const built = diagramToSvg(source);
    if (!built) {
      flash('图表解析失败，请检查内容');
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    const center = screenToWorld(
      (rect?.left || 0) + (rect?.width || 800) / 2,
      (rect?.top || 0) + (rect?.height || 600) / 2
    );
    const maxWidth = Math.min(520, Math.max(240, (rect?.width || 800) - 80));
    const scale = Math.min(1, maxWidth / Math.max(1, built.width));
    const width = Math.max(160, built.width * scale);
    const height = Math.max(80, built.height * scale);
    const diagram: WbDiagram = {
      id: wbId('diagram'),
      type: 'diagram',
      x: center.x - width / 2,
      y: center.y - height / 2,
      width,
      height,
      source
    };
    commitElements([...elementsRef.current, diagram], true);
    setSelectedId(diagram.id);
    flash('已添加图表：可移动、缩放、锁定，双击可再次编辑');
  }, [commitElements, diagramDraft, flash, screenToWorld]);

  // 记录画布尺寸，供缩略导航（小地图）换算视口位置。
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setCanvasSize({ width: Math.round(rect.width), height: Math.round(rect.height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []).filter((file) => file.type.startsWith('image/'));
    event.target.value = '';
    for (const file of files) void addImageFile(file);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const files = Array.from(event.dataTransfer?.files || []).filter((file) => file.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    const point = screenToWorld(event.clientX, event.clientY);
    for (const file of files) void addImageFile(file, point);
  };

  const onPaste = async (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (isTypingTarget(event.target)) return;
    const files = Array.from(event.clipboardData?.items || [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    if (files.length) {
      event.preventDefault();
      for (const file of files) await addImageFile(file);
      return;
    }
    const text = event.clipboardData?.getData('text/plain') || '';
    if (text.trim()) {
      event.preventDefault();
      const rect = containerRef.current?.getBoundingClientRect();
      const center = screenToWorld((rect?.left || 0) + (rect?.width || 800) / 2, (rect?.top || 0) + (rect?.height || 600) / 2);
      const element: WbText = {
        id: wbId('text'), type: 'text',
        x: center.x - 80, y: center.y - 20,
        text: text.slice(0, 4000), color: '#1e293b', fontSize: 22
      };
      commitElements([...elementsRef.current, element], true);
      setSelectedId(element.id);
      flash('已粘贴文字');
    }
  };

  const beginEdit = useCallback((element: WbElement, before: WbElement[], initialText?: string) => {
    const text = initialText ?? (element.type === 'text' || element.type === 'sticky' ? element.text : '');
    editBeforeRef.current = before;
    draftTextRef.current = text;
    editingIdRef.current = element.id;
    setDraftText(text);
    setEditingId(element.id);
    setSelectedId(element.id);
  }, []);

  const onCanvasPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    event.preventDefault();
    if (editingIdRef.current) {
      finishEditing();
      return;
    }
    const svg = svgRef.current;
    if (!svg) return;
    svg.setPointerCapture?.(event.pointerId);
    const world = screenToWorld(event.clientX, event.clientY);
    const wantPan = event.button === 1 || tool === 'hand' || spaceDown;
    if (wantPan) {
      interactionRef.current = { kind: 'pan', startClient: { x: event.clientX, y: event.clientY }, startView: viewRef.current };
      setPanning(true);
      return;
    }
    const before = elementsRef.current;
    if (tool === 'select') {
      const selected = selectedIdRef.current ? before.find((item) => item.id === selectedIdRef.current) : null;
      if (selected && isBoxElement(selected)) {
        const locked = isElementLocked(selected);
        if (!locked) {
          const handle = imageCorners(selected)[2];
          const hitTolerance = 13 / viewRef.current.zoom;
          // 旋转手柄优先判断，避免与缩放/移动冲突。
          const center = elementCenter(selected);
          const rotation = elementRotation(selected);
          const rotateHandle = rotatePoint(
            { x: center.x, y: selected.y - 30 / viewRef.current.zoom },
            center,
            rotation
          );
          if (Math.hypot(world.x - rotateHandle.x, world.y - rotateHandle.y) <= 15 / viewRef.current.zoom) {
            interactionRef.current = {
              kind: 'rotate',
              id: selected.id,
              center,
              startAngle: (Math.atan2(world.y - center.y, world.x - center.x) * 180) / Math.PI,
              original: selected,
              before
            };
            return;
          }
          if (Math.hypot(world.x - handle.x, world.y - handle.y) <= hitTolerance) {
            interactionRef.current = { kind: 'resize', id: selected.id, startWorld: world, original: selected, before };
            return;
          }
        }
      }
      const hit = hitTopElement(before, world, 8 / viewRef.current.zoom);
      if (hit) {
        if (event.shiftKey) {
          setSelectedIds((current) =>
            current.includes(hit.id) ? current.filter((id) => id !== hit.id) : [...current, hit.id]
          );
          return;
        }
        const currentIds = selectedIdsRef.current;
        const ids = currentIds.includes(hit.id) ? currentIds : [hit.id];
        if (!currentIds.includes(hit.id)) setSelectedIds(ids);
        if (isElementLocked(hit)) return;
        const originals = before.filter((item) => ids.includes(item.id));
        interactionRef.current = { kind: 'move', ids, startWorld: world, originals, before };
        return;
      }
      // 选择工具在空白处拖动 = 框选；平移由空格 / 抓手 / 中键负责。
      interactionRef.current = {
        kind: 'marquee',
        start: world,
        current: world,
        additive: event.shiftKey,
        base: event.shiftKey ? selectedIdsRef.current : []
      };
      if (!event.shiftKey) setSelectedIds([]);
      setMarquee({ start: world, current: world });
      return;
    }
    if (tool === 'eraser') {
      const hit = hitTopElement(before, world, 6 / viewRef.current.zoom);
      interactionRef.current = { kind: 'erase', before, changed: false };
      if (hit && !isElementLocked(hit)) {
        commitElements(before.filter((item) => item.id !== hit.id), false);
        (interactionRef.current as { changed: boolean }).changed = true;
        setSelectedIds((current) => current.filter((id) => id !== hit.id));
      }
      return;
    }
    if (tool === 'pen') {
      const stroke: WbStroke = {
        id: wbId('stroke'), type: 'stroke', color, width: strokeWidth, points: [world]
      };
      commitElements([...before, stroke], false);
      interactionRef.current = { kind: 'pen', id: stroke.id, before, changed: true };
      return;
    }
    if (SHAPE_TOOLS.includes(tool)) {
      const id = wbId('shape');
      let element: WbElement;
      if (tool === 'rect' || tool === 'ellipse' || tool === 'diamond') {
        element = { id, type: tool, x: world.x, y: world.y, width: 0, height: 0, color, fill: color + '1f', strokeWidth, dashed };
      } else {
        element = { id, type: tool === 'line' ? 'line' : 'arrow', x1: world.x, y1: world.y, x2: world.x, y2: world.y, color, strokeWidth, dashed };
      }
      commitElements([...before, element], false);
      interactionRef.current = { kind: 'shape', id, tool: tool as 'rect' | 'ellipse' | 'diamond' | 'line' | 'arrow', start: world, before };
      return;
    }
    if (tool === 'text') {
      const element: WbText = { id: wbId('text'), type: 'text', x: world.x, y: world.y, text: '', color: '#1e293b', fontSize: Math.max(16, 22) };
      const next = [...before, element];
      elementsRef.current = next;
      setElements(next);
      beginEdit(element, before, '');
      setTool('select');
      return;
    }
    if (tool === 'sticky') {
      const element: WbSticky = {
        id: wbId('sticky'), type: 'sticky', x: world.x, y: world.y, width: 220, height: 140, text: '', color: stickyColor
      };
      const next = [...before, element];
      elementsRef.current = next;
      setElements(next);
      beginEdit(element, before, '');
      setTool('select');
    }
  };

  const onCanvasPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const interaction = interactionRef.current;
    if (!interaction) return;
    if (interaction.kind === 'marquee') {
      interaction.current = screenToWorld(event.clientX, event.clientY);
      setMarquee({ start: interaction.start, current: interaction.current });
      return;
    }
    if (interaction.kind === 'pan') {
      setViewBoth({
        ...interaction.startView,
        x: interaction.startView.x + (event.clientX - interaction.startClient.x),
        y: interaction.startView.y + (event.clientY - interaction.startClient.y)
      });
      return;
    }
    const world = screenToWorld(event.clientX, event.clientY);
    if (interaction.kind === 'move') {
      const dx = world.x - interaction.startWorld.x;
      const dy = world.y - interaction.startWorld.y;
      const originals = new Map(interaction.originals.map((item) => [item.id, item]));
      const next = elementsRef.current.map((item) => {
        const original = originals.get(item.id);
        return original ? moveElement(original, dx, dy) : item;
      });
      elementsRef.current = next;
      setElements(next);
      return;
    }
    if (interaction.kind === 'resize') {
      const original = interaction.original;
      if (!('x' in original) || !('width' in original) || !('height' in original)) return;
      if (isBoxElement(original) && (original.type === 'image' || elementRotation(original))) {
        // 旋转后的盒元素按中心缩放：把指针换算到局部坐标；图片保持等比，其他元素可自由缩放。
        const center = elementCenter(original);
        const local = rotatePoint(world, center, -elementRotation(original));
        const dx = Math.abs(local.x - center.x) * 2;
        const dy = Math.abs(local.y - center.y) * 2;
        let width: number;
        let height: number;
        if (original.type === 'image') {
          const scale = Math.max(dx / Math.max(1, original.width), dy / Math.max(1, original.height));
          const ratio = original.width / Math.max(1, original.height);
          width = Math.max(16, original.width * scale);
          height = Math.max(16, width / ratio);
        } else {
          width = Math.max(16, dx);
          height = Math.max(16, dy);
        }
        const next = elementsRef.current.map((item) =>
          item.id === interaction.id
            ? ({ ...original, width, height, x: center.x - width / 2, y: center.y - height / 2 } as WbElement)
            : item
        );
        elementsRef.current = next;
        setElements(next);
        return;
      }
      const width = Math.max(16, world.x - original.x);
      const height = Math.max(16, world.y - original.y);
      const next = elementsRef.current.map((item) => (item.id === interaction.id ? ({ ...original, width, height } as WbElement) : item));
      elementsRef.current = next;
      setElements(next);
      return;
    }
    if (interaction.kind === 'rotate') {
      const currentAngle = (Math.atan2(world.y - interaction.center.y, world.x - interaction.center.x) * 180) / Math.PI;
      let rotation = normalizeAngle((interaction.original.rotation || 0) + (currentAngle - interaction.startAngle));
      if (event.shiftKey) rotation = normalizeAngle(Math.round(rotation / 15) * 15);
      const next = elementsRef.current.map((item) =>
        item.id === interaction.id ? ({ ...interaction.original, rotation } as WbElement) : item
      );
      elementsRef.current = next;
      setElements(next);
      return;
    }
    if (interaction.kind === 'pen') {
      const target = elementsRef.current.find((item) => item.id === interaction.id);
      if (!target || target.type !== 'stroke') return;
      const last = target.points[target.points.length - 1];
      if (last && Math.hypot(world.x - last.x, world.y - last.y) < 0.7 / viewRef.current.zoom) return;
      const next = elementsRef.current.map((item) =>
        item.id === interaction.id ? ({ ...target, points: [...target.points, world] } as WbStroke) : item
      );
      elementsRef.current = next;
      setElements(next);
      interaction.changed = true;
      return;
    }
    if (interaction.kind === 'erase') {
      const target = hitTopElement(elementsRef.current, world, 6 / viewRef.current.zoom);
      if (target && !isElementLocked(target)) {
        const next = elementsRef.current.filter((item) => item.id !== target.id);
        elementsRef.current = next;
        setElements(next);
        interaction.changed = true;
        setSelectedIds((current) => current.filter((id) => id !== target.id));
      }
      return;
    }
    if (interaction.kind === 'shape') {
      const next = elementsRef.current.map((item) => {
        if (item.id !== interaction.id) return item;
        if (item.type === 'rect' || item.type === 'ellipse' || item.type === 'diamond') {
          const rect = normalizeRect(interaction.start.x, interaction.start.y, world.x - interaction.start.x, world.y - interaction.start.y);
          return { ...item, ...rect } as WbShape;
        }
        if (item.type === 'line' || item.type === 'arrow') {
          return { ...item, x2: world.x, y2: world.y } as WbLine;
        }
        return item;
      });
      elementsRef.current = next;
      setElements(next);
    }
  };

  const onCanvasPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    const interaction = interactionRef.current;
    interactionRef.current = null;
    setPanning(false);
    try {
      svgRef.current?.releasePointerCapture?.(event.pointerId);
    } catch {
      // 指针已释放
    }
    if (!interaction) return;
    if (interaction.kind === 'marquee') {
      setMarquee(null);
      const rect = normalizeRect(
        interaction.start.x,
        interaction.start.y,
        interaction.current.x - interaction.start.x,
        interaction.current.y - interaction.start.y
      );
      if (rect.width < 3 && rect.height < 3) {
        if (!interaction.additive) setSelectedIds([]);
        return;
      }
      const hits = elementsRef.current
        .filter((item) => {
          const box = boundsOf(item);
          return !(
            box.x > rect.x + rect.width ||
            box.x + box.width < rect.x ||
            box.y > rect.y + rect.height ||
            box.y + box.height < rect.y
          );
        })
        .map((item) => item.id);
      setSelectedIds(Array.from(new Set([...interaction.base, ...hits])));
      return;
    }
    if (interaction.kind === 'pen' || interaction.kind === 'erase') {
      if (interaction.changed && JSON.stringify(interaction.before) !== JSON.stringify(elementsRef.current)) {
        recordHistory(interaction.before);
      }
      return;
    }
    if (interaction.kind === 'shape') {
      const created = elementsRef.current.find((item) => item.id === interaction.id);
      let keep = true;
      if (created && (created.type === 'rect' || created.type === 'ellipse' || created.type === 'diamond')) {
        keep = created.width >= 4 && created.height >= 4;
      } else if (created && (created.type === 'line' || created.type === 'arrow')) {
        keep = Math.hypot(created.x2 - created.x1, created.y2 - created.y1) >= 6;
      }
      if (!keep) {
        const next = elementsRef.current.filter((item) => item.id !== interaction.id);
        elementsRef.current = next;
        setElements(next);
      } else {
        if (created) setSelectedId(created.id);
        recordHistory(interaction.before);
      }
      return;
    }
    if (interaction.kind === 'move' || interaction.kind === 'resize' || interaction.kind === 'rotate') {
      if (JSON.stringify(interaction.before) !== JSON.stringify(elementsRef.current)) {
        recordHistory(interaction.before);
      }
    }
  };

  // 滚轮缩放（以鼠标位置为中心）。
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const v = viewRef.current;
      const factor = Math.exp(-event.deltaY * 0.0015);
      const zoom = Math.min(4, Math.max(0.2, v.zoom * factor));
      const wx = (sx - v.x) / v.zoom;
      const wy = (sy - v.y) / v.zoom;
      const next = { zoom, x: sx - wx * zoom, y: sy - wy * zoom };
      viewRef.current = next;
      setView(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        if (event.key === 'Escape') {
          event.preventDefault();
          (event.target as HTMLElement).blur();
        }
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        setSpaceDown(true);
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && (event.key === '0' || event.code === 'Digit0' || event.code === 'Numpad0')) {
        event.preventDefault();
        fitView();
        return;
      }
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
        return;
      }
      if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        redo();
        return;
      }
      if (mod && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        duplicateSelected();
        return;
      }
      if (mod && event.key.toLowerCase() === 'c') {
        if (selectedIdsRef.current.length) {
          event.preventDefault();
          copySelected();
        }
        return;
      }
      if (mod && event.key.toLowerCase() === 'x') {
        if (selectedIdsRef.current.length) {
          event.preventDefault();
          copySelected();
          deleteSelected();
        }
        return;
      }
      if (mod && event.key.toLowerCase() === 'v') {
        if (clipboardRef.current.length) {
          event.preventDefault();
          pasteClipboard();
        }
        return;
      }
      if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        selectAllElements();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        deleteSelected();
        return;
      }
      if (event.key === 'Escape') {
        setPreviewOpen(false);
        setMarquee(null);
        setSelectedId(null);
        setExportOpen(false);
        return;
      }
      if (mod || event.altKey) return;
      const map: Record<string, Tool> = {
        v: 'select', h: 'hand', p: 'pen', e: 'eraser', r: 'rect', o: 'ellipse', d: 'diamond',
        l: 'line', a: 'arrow', t: 'text', n: 'sticky'
      };
      const nextTool = map[event.key.toLowerCase()];
      if (nextTool) setTool(nextTool);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [copySelected, deleteSelected, duplicateSelected, fitView, pasteClipboard, redo, selectAllElements, undo]);

  const createBoard = useCallback(async () => {
    setReady(false);
    await persist();
    const id = 'wb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const emptyData = JSON.stringify({ elements: [], view: { x: 0, y: 0, zoom: 1 } });
    const res = await window.bsub.whiteboardSave?.({ id, name: '未命名白板', data: emptyData });
    if (res?.ok) {
      setBoards((list) => [res.data, ...list]);
      applyRecord({ id: res.data.id, name: res.data.name, data: emptyData });
      flash('已新建白板');
    }
    setReady(true);
  }, [applyRecord, flash, persist]);

  const duplicateBoard = useCallback(async () => {
    setReady(false);
    await persist();
    const id = 'wb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const data = JSON.stringify({ elements: elementsRef.current, view: viewRef.current });
    const res = await window.bsub.whiteboardSave?.({
      id,
      name: (boardNameRef.current.trim() || '白板') + ' 副本',
      data
    });
    if (res?.ok) {
      setBoards((list) => [res.data, ...list]);
      applyRecord({ id: res.data.id, name: res.data.name, data });
      flash('已复制白板');
    }
    setReady(true);
  }, [applyRecord, flash, persist]);

  const importBoardJson = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { elements?: unknown; view?: unknown; name?: unknown };
      if (!parsed || !Array.isArray(parsed.elements)) throw new Error('文件里没有白板 elements 数据');
      const elements = parsed.elements.filter((item): item is WbElement => Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'));
      const nextView = clampView((parsed.view && typeof parsed.view === 'object' ? parsed.view : { x: 0, y: 0, zoom: 1 }) as WbView);
      const data = JSON.stringify({ elements, view: nextView });
      const baseName = (file.name || '导入的白板').replace(/\.[^.]+$/, '').trim() || '导入的白板';
      const id = 'wb-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
      setReady(false);
      await persist();
      const res = await window.bsub.whiteboardSave?.({
        id,
        name: (typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : baseName) + '（导入）',
        data
      });
      if (res?.ok) {
        setBoards((list) => [res.data, ...list]);
        applyRecord({ id: res.data.id, name: res.data.name, data });
        flash(`已导入 ${elements.length} 个元素`);
      } else if (res && !res.ok) {
        flash('导入失败：' + res.error);
      }
      setReady(true);
    } catch (error) {
      flash('导入失败：' + ((error as Error)?.message || '不是有效的白板 JSON'));
    }
  }, [applyRecord, flash, persist]);

  const switchBoard = useCallback(async (id: string) => {
    if (!id || id === boardIdRef.current) return;
    setReady(false);
    await persist();
    const res = await window.bsub.whiteboardLoad?.(id);
    if (res?.ok && res.data) applyRecord(await migrateRecordImages(res.data));
    setReady(true);
  }, [applyRecord, persist]);

  // 来自快捷命令面板的白板打开请求。
  useEffect(() => {
    if (!request?.boardId || !ready || handledWhiteboardRequestRef.current === request.at) return;
    if (!boards.some((item) => item.id === request.boardId)) return;
    handledWhiteboardRequestRef.current = request.at;
    if (request.boardId !== boardIdRef.current) void switchBoard(request.boardId);
  }, [boards, ready, request, switchBoard]);

  const removeBoard = useCallback(async () => {
    const id = boardIdRef.current;
    if (!id) return;
    if (boards.length <= 1) {
      flash('至少保留一块白板');
      return;
    }
    setReady(false);
    const res = await window.bsub.whiteboardDelete?.(id);
    if (res?.ok && res.data) {
      const rest = boards.filter((item) => item.id !== id);
      setBoards(rest);
      const next = rest[0];
      if (next) {
        const loaded = await window.bsub.whiteboardLoad?.(next.id);
        if (loaded?.ok && loaded.data) applyRecord(await migrateRecordImages(loaded.data));
      }
      flash('已删除白板');
    } else if (res && !res.ok) {
      flash('删除失败：' + res.error);
    }
    setReady(true);
  }, [applyRecord, boards, flash]);

  const exportBoard = async (format: 'png' | 'svg' | 'json') => {
    setExportOpen(false);
    try {
      const name = (boardNameRef.current.trim() || '白板').replace(/[\\/:*?"<>|]/g, '_');
      if (format === 'json') {
        const exportElements = await resolveExportImages(elementsRef.current);
        const content = JSON.stringify({ version: 1, name: boardNameRef.current, elements: exportElements, view: viewRef.current }, null, 2);
        const res = await window.bsub.saveTextFile?.({ content, filename: name + '.json', filters: [{ name: '白板 JSON', extensions: ['json'] }] });
        if (res?.ok && !('canceled' in res.data)) flash('已导出 JSON');
        return;
      }
      const built = boardToSvg(await resolveExportImages(elementsRef.current));
      if (format === 'svg') {
        const res = await window.bsub.saveTextFile?.({ content: built.svg, filename: name + '.svg', filters: [{ name: 'SVG 图像', extensions: ['svg'] }] });
        if (res?.ok && !('canceled' in res.data)) flash('已导出 SVG');
        return;
      }
      const base64 = await svgToPngBase64(built.svg, 2);
      const res = await window.bsub.saveTextFile?.({
        content: base64, filename: name + '.png', encoding: 'base64',
        filters: [{ name: 'PNG 图片', extensions: ['png'] }]
      });
      if (res?.ok && !('canceled' in res.data)) flash('已导出 PNG');
    } catch (error) {
      flash('导出失败：' + ((error as Error)?.message || '未知错误'));
    }
  };

  const selected = useMemo(() => elements.find((item) => item.id === selectedId) || null, [elements, selectedId]);
  const selectedElements = useMemo(() => {
    const ids = new Set(selectedIds);
    return elements.filter((item) => ids.has(item.id));
  }, [elements, selectedIds]);
  const hasSelection = selectedElements.length > 0;
  const selectionSummary = selectedElements.length > 1 ? unionBounds(selectedElements) : null;
  const editing = useMemo(() => elements.find((item) => item.id === editingId) || null, [elements, editingId]);
  const selectedBounds = selected ? boundsOf(selected) : null;
  const canResize = Boolean(selected && selected.type !== 'stroke' && selected.type !== 'line' && selected.type !== 'arrow' && selected.type !== 'text');
  const selectedBox = selected && isBoxElement(selected) ? selected : null;
  const selectedLocked = Boolean(selected && isElementLocked(selected));
  const selectedImageCorners = selectedBox ? imageCorners(selectedBox) : null;
  const rotateHandle = selectedBox && !selectedBox.locked
    ? (() => {
        const center = elementCenter(selectedBox);
        return rotatePoint(
          { x: center.x, y: selectedBox.y - 30 / view.zoom },
          center,
          elementRotation(selectedBox)
        );
      })()
    : null;
  const resizeHandle = selectedBox
    ? selectedImageCorners?.[2] || null
    : selectedBounds
      ? { x: selectedBounds.x + selectedBounds.width, y: selectedBounds.y + selectedBounds.height }
      : null;

  const minimap = useMemo(() => {
    const content = unionBounds(elements);
    const viewWorld =
      canvasSize.width > 0 && canvasSize.height > 0
        ? {
            x: -view.x / view.zoom,
            y: -view.y / view.zoom,
            width: canvasSize.width / view.zoom,
            height: canvasSize.height / view.zoom
          }
        : null;
    if (!content && !viewWorld) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const rect of [content, viewWorld]) {
      if (!rect) continue;
      minX = Math.min(minX, rect.x);
      minY = Math.min(minY, rect.y);
      maxX = Math.max(maxX, rect.x + rect.width);
      maxY = Math.max(maxY, rect.y + rect.height);
    }
    const padWorld = 60;
    minX -= padWorld;
    minY -= padWorld;
    const width = Math.max(1, maxX - minX + padWorld);
    const height = Math.max(1, maxY - minY + padWorld);
    const mapWidth = 176;
    const mapHeight = 116;
    const pad = 8;
    const scale = Math.min((mapWidth - pad * 2) / width, (mapHeight - pad * 2) / height);
    const offsetX = (mapWidth - width * scale) / 2 - minX * scale;
    const offsetY = (mapHeight - height * scale) / 2 - minY * scale;
    return {
      mapWidth,
      mapHeight,
      scale,
      offsetX,
      offsetY,
      viewport: viewWorld
        ? {
            x: viewWorld.x * scale + offsetX,
            y: viewWorld.y * scale + offsetY,
            width: viewWorld.width * scale,
            height: viewWorld.height * scale
          }
        : null
    };
  }, [elements, view, canvasSize]);

  const jumpToMinimap = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!minimap || canvasSize.width <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const worldX = (x - minimap.offsetX) / minimap.scale;
    const worldY = (y - minimap.offsetY) / minimap.scale;
    const zoom = viewRef.current.zoom;
    setViewBoth({
      ...viewRef.current,
      x: canvasSize.width / 2 - worldX * zoom,
      y: canvasSize.height / 2 - worldY * zoom
    });
  };

  const rotationTransform = (element: WbElement) => {
    const rotation = elementRotation(element);
    if (!rotation) return undefined;
    const center = elementCenter(element);
    return `rotate(${rotation} ${center.x} ${center.y})`;
  };

  const renderElement = (element: WbElement) => {
    switch (element.type) {
      case 'stroke':
        return (
          <path
            key={element.id}
            d={pointsToPath(element.points)}
            fill="none"
            stroke={element.color}
            strokeWidth={element.width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      case 'rect':
        return (
          <g key={element.id} transform={rotationTransform(element)}>
            <rect x={element.x} y={element.y} width={element.width} height={element.height} rx={8}
              fill={element.fill} stroke={element.color} strokeWidth={element.strokeWidth}
              strokeDasharray={element.dashed ? '8 6' : undefined} />
          </g>
        );
      case 'ellipse':
        return (
          <g key={element.id} transform={rotationTransform(element)}>
            <ellipse cx={element.x + element.width / 2} cy={element.y + element.height / 2}
              rx={element.width / 2} ry={element.height / 2} fill={element.fill} stroke={element.color} strokeWidth={element.strokeWidth}
              strokeDasharray={element.dashed ? '8 6' : undefined} />
          </g>
        );
      case 'diamond': {
        const cx = element.x + element.width / 2;
        const cy = element.y + element.height / 2;
        return (
          <g key={element.id} transform={rotationTransform(element)}>
            <polygon
              points={`${cx},${element.y} ${element.x + element.width},${cy} ${cx},${element.y + element.height} ${element.x},${cy}`}
              fill={element.fill} stroke={element.color} strokeWidth={element.strokeWidth}
              strokeDasharray={element.dashed ? '8 6' : undefined} strokeLinejoin="round" />
          </g>
        );
      }
      case 'line':
      case 'arrow':
        return (
          <g key={element.id}>
            <line x1={element.x1} y1={element.y1} x2={element.x2} y2={element.y2} stroke={element.color} strokeWidth={element.strokeWidth} strokeLinecap="round" strokeDasharray={element.dashed ? '8 6' : undefined} />
            {element.type === 'arrow' ? <polygon points={arrowPoints(element)} fill={element.color} /> : null}
          </g>
        );
      case 'text': {
        if (editingId === element.id) return null;
        const font = element.fontSize || 22;
        const lines = textLines(element.text || '文字');
        return (
          <text key={element.id} fontSize={font} fill={element.color} style={{ userSelect: 'none' }}>
            {lines.map((line, index) => (
              <tspan key={index} x={element.x} y={element.y + font * 0.85 + index * font * 1.4}>{line}</tspan>
            ))}
          </text>
        );
      }
      case 'sticky':
        return (
          <g key={element.id} transform={rotationTransform(element)}>
            <rect x={element.x} y={element.y} width={element.width} height={element.height} rx={6}
              fill={element.color} stroke="rgba(15,23,42,0.12)" strokeWidth={1} />
            {editingId !== element.id ? (
              <text fontSize={18} fill="#1f2937" style={{ userSelect: 'none' }}>
                {textLines(element.text || '').map((line, index) => (
                  <tspan key={index} x={element.x + 14} y={element.y + 16 + 18 * 0.85 + index * 18 * 1.45}>{line}</tspan>
                ))}
              </text>
            ) : null}
          </g>
        );
      case 'image':
        return (
          <g
            key={element.id}
            transform={elementRotation(element) ? `rotate(${elementRotation(element)} ${element.x + element.width / 2} ${element.y + element.height / 2})` : undefined}
            opacity={element.locked ? 0.82 : 1}
          >
            <image x={element.x} y={element.y} width={element.width} height={element.height}
              href={element.url} preserveAspectRatio="xMidYMid meet" style={{ userSelect: 'none' }} />
          </g>
        );
      case 'diagram':
        return (
          <g key={element.id} transform={rotationTransform(element)}>
            <WhiteboardDiagram element={element} />
          </g>
        );
    }
  };

  const cursor = panning ? 'grabbing' : spaceDown || tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : tool === 'text' ? 'text' : 'crosshair';
  const editingBounds = editing ? boundsOf(editing) : null;
  const editorStyle: CSSProperties | null = editing && editingBounds ? {
    left: editingBounds.x * view.zoom + view.x,
    top: editingBounds.y * view.zoom + view.y,
    width: Math.max(140, editingBounds.width * view.zoom + (editing.type === 'sticky' ? 0 : 24)),
    height: Math.max(48, editingBounds.height * view.zoom + (editing.type === 'sticky' ? 0 : 12)),
    fontSize: (editing.type === 'text' ? (editing.fontSize || 22) : 18) * view.zoom,
    color: editing.type === 'sticky' ? '#1f2937' : editing.type === 'text' ? editing.color : '#1e293b',
    background: editing.type === 'sticky' ? editing.color : 'rgba(255,255,255,0.72)',
    padding: editing.type === 'sticky' ? `${Math.max(8, 14 * view.zoom)}px` : '2px 4px'
  } : null;

  return (
    <div className={'wb' + (embedded ? ' is-embedded' : '')}>
      <header className="wb-titlebar">
        <div className="wb-brand"><Pencil size={15} /><span>白板</span></div>
        <select className="wb-board-select" value={boardId} aria-label="切换白板" onChange={(event) => void switchBoard(event.target.value)}>
          {boards.map((item) => <option key={item.id} value={item.id}>{item.name || '未命名白板'}</option>)}
        </select>
        <input
          className="wb-board-name"
          value={boardName}
          aria-label="白板名称"
          maxLength={80}
          onChange={(event) => setBoardName(event.target.value)}
        />
        <button type="button" className="wb-title-btn" title="新建白板" aria-label="新建白板" onClick={() => void createBoard()}><Plus size={14} /></button>
        <button type="button" className="wb-title-btn" title="复制当前白板" aria-label="复制当前白板" onClick={() => void duplicateBoard()}><Copy size={13} /></button>
        <CopyObjectLinkButton kind="whiteboard" id={boardId} className="wb-title-btn" size={13} title="复制白板内部链接" />
        <button type="button" className="wb-title-btn" title="导入白板 JSON" aria-label="导入白板 JSON" onClick={() => importInputRef.current?.click()}><Upload size={13} /></button>
        <input ref={importInputRef} className="wb-file" type="file" accept=".json,application/json" onChange={(event) => void importBoardJson(event)} />
        <button type="button" className="wb-title-btn danger" title="删除当前白板" aria-label="删除当前白板" onClick={() => void removeBoard()}><Trash2 size={14} /></button>
        <div className="wb-spacer" />
        {status ? <span className="wb-status-inline">{status}</span> : null}
        {embedded ? (
          <button
            type="button"
            className="wb-title-btn"
            title="在新窗口打开白板"
            aria-label="在新窗口打开白板"
            onClick={() => void window.bsub.openWhiteboardWindow?.()}
          >
            <ExternalLink size={13} />
          </button>
        ) : (
          <>
            <button type="button" className="wb-win-btn" title="最小化" aria-label="最小化" onClick={() => void window.bsub.whiteboardMinimize?.()}><Minus size={14} /></button>
            <button type="button" className="wb-win-btn" title={maximized ? '还原' : '最大化'} aria-label="最大化" onClick={() => void window.bsub.whiteboardMaximizeToggle?.()}>{maximized ? <Square size={12} /> : <Maximize size={12} />}</button>
            <button type="button" className="wb-win-btn is-close" title="关闭" aria-label="关闭" onClick={() => void window.bsub.whiteboardClose?.()}><X size={14} /></button>
          </>
        )}
      </header>

      <div className="wb-toolbar" role="toolbar" aria-label="白板工具">
        <div className="wb-tool-group">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={'wb-tool-btn' + (tool === item.id ? ' is-active' : '')}
                title={`${item.label}（${item.key}）`}
                aria-label={item.label}
                aria-pressed={tool === item.id}
                onClick={() => setTool(item.id)}
              >
                <Icon size={15} />
              </button>
            );
          })}
        </div>
        <div className="wb-tool-group">
          <button type="button" className="wb-tool-btn" title="插入图片（也可以直接拖入/粘贴）" aria-label="插入图片" onClick={() => fileInputRef.current?.click()}>
            <ImagePlus size={15} />
          </button>
          <button type="button" className="wb-tool-btn" title="截图导入：框选屏幕区域后作为图片放入白板" aria-label="截图导入" disabled={shotBusy} onClick={() => void captureScreenshot()}>
            <Camera size={15} />
          </button>
          <button type="button" className="wb-tool-btn" title="插入图表：流程图 / 思维导图（支持 AI 生成与修改）" aria-label="插入图表" onClick={() => setDiagramDraft({})}>
            <GitBranch size={15} />
          </button>
        </div>
        <div className="wb-tool-group wb-colors" aria-label="颜色">
          {(tool === 'sticky' ? STICKY_COLORS : PEN_COLORS).map((swatch) => {
            const active = tool === 'sticky' ? stickyColor === swatch : color === swatch;
            return (
              <button
                key={swatch}
                type="button"
                className={'wb-swatch' + (active ? ' is-active' : '')}
                style={{ background: swatch }}
                title={tool === 'sticky' ? '便签颜色' : '画笔/图形颜色'}
                aria-label={'颜色 ' + swatch}
                onClick={() => {
                  if (tool === 'sticky') setStickyColor(swatch);
                  else setColor(swatch);
                }}
              />
            );
          })}
        </div>
        <label className="wb-width">
          <span>线条</span>
          <input type="range" min={1} max={16} value={strokeWidth} onChange={(event) => setStrokeWidth(Number(event.target.value))} />
          <span>{strokeWidth}px</span>
        </label>
        <button
          type="button"
          className={'wb-tool-btn' + (dashed ? ' is-active' : '')}
          title={dashed ? '虚线（点击切回实线）' : '实线（点击切换为虚线）'}
          aria-label="切换线条虚实"
          aria-pressed={dashed}
          onClick={toggleDashed}
        >
          <Minus size={15} strokeDasharray={dashed ? '3 3' : undefined} />
        </button>
        <div className="wb-tool-group">
          <button type="button" className="wb-tool-btn" title="撤销（Ctrl+Z）" aria-label="撤销" onClick={undo}><Undo2 size={15} /></button>
          <button type="button" className="wb-tool-btn" title="重做（Ctrl+Shift+Z）" aria-label="重做" onClick={redo}><Redo2 size={15} /></button>
          <button type="button" className="wb-tool-btn" title="复制选中（Ctrl+D）" aria-label="复制选中" disabled={!hasSelection} onClick={duplicateSelected}><Check size={14} /></button>
          <button type="button" className="wb-tool-btn danger" title="删除选中（Delete）" aria-label="删除选中" disabled={!hasSelection} onClick={deleteSelected}><Trash2 size={15} /></button>
          <button type="button" className="wb-tool-btn danger" title="清空白板所有元素（可 Ctrl+Z 撤销）" aria-label="清空白板" disabled={!elements.length} onClick={clearBoard}><Eraser size={15} /></button>
        </div>
        {hasSelection ? (
          <div className="wb-tool-group" aria-label="选中对象操作">
            <button
              type="button"
              className={'wb-tool-btn' + (selectedLocked ? ' is-active' : '')}
              title={selectedLocked ? '解锁对象' : '锁定对象（锁定后不可移动/缩放/旋转/编辑/删除）'}
              aria-label={selectedLocked ? '解锁对象' : '锁定对象'}
              aria-pressed={selectedLocked}
              onClick={toggleLockSelected}
            >
              {selectedLocked ? <Lock size={15} /> : <LockOpen size={15} />}
            </button>
            {selectedBox ? (
              <>
                <button type="button" className="wb-tool-btn" title="逆时针旋转 90°" aria-label="逆时针旋转 90°" disabled={selectedLocked} onClick={() => rotateSelectedBy(-90)}>
                  <RotateCw size={15} style={{ transform: 'scaleX(-1)' }} />
                </button>
                <button type="button" className="wb-tool-btn" title="顺时针旋转 90°" aria-label="顺时针旋转 90°" disabled={selectedLocked} onClick={() => rotateSelectedBy(90)}>
                  <RotateCw size={15} />
                </button>
              </>
            ) : null}
          </div>
        ) : null}
        {hasSelection ? (
          <div className="wb-tool-group" aria-label="层级">
            <button type="button" className="wb-tool-btn" title="置于底层" aria-label="置于底层" onClick={() => moveSelectedLayer('back')}><ChevronsDown size={15} /></button>
            <button type="button" className="wb-tool-btn" title="下移一层" aria-label="下移一层" onClick={() => moveSelectedLayer('down')}><ArrowDown size={15} /></button>
            <button type="button" className="wb-tool-btn" title="上移一层" aria-label="上移一层" onClick={() => moveSelectedLayer('up')}><ArrowUp size={15} /></button>
            <button type="button" className="wb-tool-btn" title="置于顶层" aria-label="置于顶层" onClick={() => moveSelectedLayer('front')}><ChevronsUp size={15} /></button>
          </div>
        ) : null}
        <div className="wb-tool-group">
          <button type="button" className="wb-tool-btn" title="缩小" aria-label="缩小" onClick={() => zoomBy(0.85)}><ZoomOut size={15} /></button>
          <button type="button" className="wb-zoom-label" title="点击恢复 100%" onClick={() => setViewBoth({ ...view, zoom: 1 })}>{Math.round(view.zoom * 100)}%</button>
          <button type="button" className="wb-tool-btn" title="放大" aria-label="放大" onClick={() => zoomBy(1.18)}><ZoomIn size={15} /></button>
          <button type="button" className="wb-tool-btn" title="归位：适应全部内容并回到内容所在位置（Ctrl+0）" aria-label="归位" onClick={fitView}><House size={15} /></button>
          <button type="button" className="wb-tool-btn" title="全屏预览白板内容" aria-label="全屏预览白板内容" onClick={() => setPreviewOpen(true)}><Eye size={15} /></button>
          <button type="button" className={'wb-tool-btn' + (showMinimap ? ' is-active' : '')} title={showMinimap ? '隐藏缩略导航' : '显示缩略导航'} aria-label="切换缩略导航" aria-pressed={showMinimap} onClick={() => setShowMinimap((value) => !value)}><MapIcon size={15} /></button>
        </div>
        <div className="wb-export-wrap">
          <button type="button" className="wb-export-btn" aria-expanded={exportOpen} onClick={() => setExportOpen((value) => !value)}><Download size={14} /> 导出</button>
          {exportOpen ? (
            <div className="wb-export-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => void exportBoard('png')}>导出 PNG 图片</button>
              <button type="button" role="menuitem" onClick={() => void exportBoard('svg')}>导出 SVG 矢量图</button>
              <button type="button" role="menuitem" onClick={() => void exportBoard('json')}>导出白板 JSON</button>
            </div>
          ) : null}
        </div>
      </div>

      <div
        className={'wb-canvas-wrap' + (spaceDown || tool === 'hand' ? ' is-pan-ready' : '')}
        ref={containerRef}
        tabIndex={0}
        style={{
          backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
          backgroundPosition: `${view.x}px ${view.y}px`
        }}
        onDragOver={(event) => {
          if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
        }}
        onDrop={onDrop}
        onPaste={(event) => void onPaste(event)}
      >
        <svg
          ref={svgRef}
          className="wb-canvas"
          style={{ cursor }}
          onPointerDown={onCanvasPointerDown}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerUp}
          onPointerCancel={onCanvasPointerUp}
          onDoubleClick={(event) => {
            const hit = hitTopElement(elementsRef.current, screenToWorld(event.clientX, event.clientY), 8 / viewRef.current.zoom);
            if (hit?.type === 'diagram') {
              setSelectedId(hit.id);
              setDiagramDraft({ id: hit.id, source: hit.source });
            }
          }}
        >
          <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
            {elements.map((element) => renderElement(element))}
            {selectedBounds && !editingId ? (
              <g pointerEvents="none">
                {selectedBox && selectedImageCorners ? (
                  <>
                    <polygon
                      points={selectedImageCorners.map((point) => `${point.x},${point.y}`).join(' ')}
                      fill="none"
                      stroke={selectedLocked ? '#d97706' : '#2563eb'}
                      strokeWidth={1.5 / view.zoom}
                      strokeDasharray={`${6 / view.zoom} ${4 / view.zoom}`}
                      strokeLinejoin="round"
                    />
                    {!selectedLocked && resizeHandle ? (
                      <circle cx={resizeHandle.x} cy={resizeHandle.y} r={6 / view.zoom} fill="#ffffff" stroke="#2563eb" strokeWidth={2 / view.zoom} />
                    ) : null}
                    {!selectedLocked && rotateHandle ? (
                      <>
                        <line
                          x1={elementCenter(selectedBox).x}
                          y1={selectedBox.y}
                          x2={rotateHandle.x}
                          y2={rotateHandle.y}
                          stroke="#2563eb"
                          strokeWidth={1.2 / view.zoom}
                        />
                        <circle cx={rotateHandle.x} cy={rotateHandle.y} r={6 / view.zoom} fill="#2563eb" stroke="#ffffff" strokeWidth={2 / view.zoom} />
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <rect
                      x={selectedBounds.x - 4 / view.zoom}
                      y={selectedBounds.y - 4 / view.zoom}
                      width={selectedBounds.width + 8 / view.zoom}
                      height={selectedBounds.height + 8 / view.zoom}
                      fill="none"
                      stroke={selectedLocked ? '#d97706' : '#2563eb'}
                      strokeWidth={1.5 / view.zoom}
                      strokeDasharray={`${6 / view.zoom} ${4 / view.zoom}`}
                      rx={4 / view.zoom}
                    />
                    {!selectedLocked && canResize && resizeHandle ? (
                      <circle
                        cx={resizeHandle.x}
                        cy={resizeHandle.y}
                        r={6 / view.zoom}
                        fill="#ffffff"
                        stroke="#2563eb"
                        strokeWidth={2 / view.zoom}
                      />
                    ) : null}
                  </>
                )}
              </g>
            ) : null}
            {selectedElements.length > 1 ? (
              <g pointerEvents="none">
                {selectedElements.map((item) => {
                  if (item.type === 'image') {
                    return (
                      <polygon
                        key={item.id}
                        points={imageCorners(item).map((point) => `${point.x},${point.y}`).join(' ')}
                        fill="none"
                        stroke={isElementLocked(item) ? '#d97706' : '#2563eb'}
                        strokeWidth={1.4 / view.zoom}
                        strokeDasharray={`${5 / view.zoom} ${4 / view.zoom}`}
                      />
                    );
                  }
                  const box = boundsOf(item);
                  return (
                    <rect
                      key={item.id}
                      x={box.x - 3 / view.zoom}
                      y={box.y - 3 / view.zoom}
                      width={box.width + 6 / view.zoom}
                      height={box.height + 6 / view.zoom}
                      fill="none"
                      stroke={isElementLocked(item) ? '#d97706' : '#2563eb'}
                      strokeWidth={1.4 / view.zoom}
                      strokeDasharray={`${5 / view.zoom} ${4 / view.zoom}`}
                      rx={4 / view.zoom}
                    />
                  );
                })}
                {selectionSummary ? (
                  <rect
                    x={selectionSummary.x - 9 / view.zoom}
                    y={selectionSummary.y - 9 / view.zoom}
                    width={selectionSummary.width + 18 / view.zoom}
                    height={selectionSummary.height + 18 / view.zoom}
                    fill="none"
                    stroke="#2563eb"
                    strokeWidth={1 / view.zoom}
                    strokeDasharray={`${2 / view.zoom} ${4 / view.zoom}`}
                    rx={4 / view.zoom}
                  />
                ) : null}
              </g>
            ) : null}
            {marquee ? (
              <rect
                pointerEvents="none"
                x={Math.min(marquee.start.x, marquee.current.x)}
                y={Math.min(marquee.start.y, marquee.current.y)}
                width={Math.abs(marquee.current.x - marquee.start.x)}
                height={Math.abs(marquee.current.y - marquee.start.y)}
                fill="rgba(37, 99, 235, 0.08)"
                stroke="#2563eb"
                strokeWidth={1 / view.zoom}
                strokeDasharray={`${5 / view.zoom} ${3 / view.zoom}`}
                rx={2 / view.zoom}
              />
            ) : null}
          </g>
        </svg>

        {showMinimap && minimap ? (
          <svg
            className="wb-minimap"
            width={minimap.mapWidth}
            height={minimap.mapHeight}
            aria-label="白板缩略导航：点击或拖动定位视口，双击归位"
            onPointerDown={jumpToMinimap}
            onPointerMove={(event) => {
              if (event.buttons === 1) jumpToMinimap(event);
            }}
            onWheel={(event) => event.stopPropagation()}
            onDoubleClick={(event) => { event.stopPropagation(); fitView(); }}
          >
            <rect className="wb-minimap-bg" width={minimap.mapWidth} height={minimap.mapHeight} rx={10} />
            <g transform={`translate(${minimap.offsetX} ${minimap.offsetY}) scale(${minimap.scale})`}>
              {elements.map((element) => {
                if (element.type === 'stroke') {
                  return <path key={element.id} d={pointsToPath(element.points)} fill="none" stroke={element.color} strokeWidth={element.width} strokeLinecap="round" />;
                }
                if (element.type === 'line' || element.type === 'arrow') {
                  return <line key={element.id} x1={element.x1} y1={element.y1} x2={element.x2} y2={element.y2} stroke={element.color} strokeWidth={element.strokeWidth} strokeLinecap="round" />;
                }
                const box = boundsOf(element);
                const fill = element.type === 'sticky' ? element.color : element.type === 'image' ? '#64748b' : element.type === 'text' ? '#94a3b8' : (element.type === 'rect' || element.type === 'ellipse' || element.type === 'diamond' ? element.fill || '#e2e8f0' : '#cbd5e1');
                return <rect key={element.id} x={box.x} y={box.y} width={box.width} height={box.height} fill={fill} opacity={element.type === 'text' ? 0.5 : 0.85} />;
              })}
            </g>
            {minimap.viewport ? (
              <rect
                className="wb-minimap-view"
                x={Math.max(0, Math.min(minimap.mapWidth, minimap.viewport.x))}
                y={Math.max(0, Math.min(minimap.mapHeight, minimap.viewport.y))}
                width={Math.max(8, Math.min(minimap.mapWidth, minimap.viewport.width))}
                height={Math.max(8, Math.min(minimap.mapHeight, minimap.viewport.height))}
                rx={4}
              />
            ) : null}
          </svg>
        ) : null}

        {editing && editorStyle ? (
          <textarea
            className="wb-text-editor"
            style={editorStyle}
            autoFocus
            value={draftText}
            placeholder={editing.type === 'sticky' ? '写点什么…' : '输入文字…'}
            onChange={(event) => {
              const value = event.target.value;
              draftTextRef.current = value;
              setDraftText(value);
              if (editing.type === 'text' || editing.type === 'sticky') {
                const next = elementsRef.current.map((item) => (item.id === editing.id ? ({ ...item, text: value } as WbElement) : item));
                elementsRef.current = next;
                setElements(next);
              }
            }}
            onBlur={finishEditing}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                (event.target as HTMLTextAreaElement).blur();
              }
            }}
          />
        ) : null}

        <input ref={fileInputRef} className="wb-file" type="file" accept="image/*" multiple onChange={onFileChange} />

        <div className="wb-hud">
          <span>滚轮缩放 · 空格/抓手拖动画布 · V 选择 · P 画笔 · T 文字 · N 便签 · 截图/拖入图片可移动缩放旋转</span>
          <span className="wb-hud-spacer" />
          <span>{elements.length} 个元素</span>
        </div>
      </div>

      {diagramDraft ? (
        <MemoDiagramStudio
          source={diagramDraft.source}
          isNew={!diagramDraft.id}
          onSave={saveDiagram}
          saveLabel={diagramDraft.id ? '保存图表' : '插入白板'}
          onClose={() => setDiagramDraft(null)}
        />
      ) : null}

      {previewOpen ? (
        <div className="wb-preview-overlay" role="dialog" aria-modal="true" aria-label="白板预览" onPointerDown={() => setPreviewOpen(false)}>
          <header className="wb-preview-bar" onPointerDown={(event) => event.stopPropagation()}>
            <strong>{boardName || '白板'} · 预览</strong>
            <span className="wb-preview-meta">{elements.length} 个元素</span>
            <button type="button" className="wb-export-btn" onClick={() => setPreviewOpen(false)}>
              <X size={14} /> 关闭预览
            </button>
          </header>
          <div className="wb-preview-stage">
            {elements.length ? (() => {
              const bounds = unionBounds(elements) || { x: 0, y: 0, width: 800, height: 500 };
              const pad = 48;
              const viewBox = `${bounds.x - pad} ${bounds.y - pad} ${bounds.width + pad * 2} ${bounds.height + pad * 2}`;
              return (
                <svg className="wb-preview-svg" viewBox={viewBox} preserveAspectRatio="xMidYMid meet" onPointerDown={(event) => event.stopPropagation()}>
                  {elements.map((element) => renderElement(element))}
                </svg>
              );
            })() : <p className="wb-preview-empty">白板还是空的，先添加一些内容吧。</p>}
          </div>
        </div>
      ) : null}
    </div>
  );
}
