import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, DragEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  Check, Circle, Copy, Download, Eraser, ExternalLink, Hand, ImagePlus, Maximize, Minus, MousePointer2, MoveRight,
  Pencil, Plus, Redo2, Square, StickyNote, Trash2, Type, Undo2, Upload, X, ZoomIn, ZoomOut
} from 'lucide-react';
import type { WhiteboardMeta } from '../../shared/types';
import {
  PEN_COLORS, STICKY_COLORS, boardToSvg, boundsOf, clampView, hitTopElement, moveElement, normalizeRect,
  pointsToPath, unionBounds, wbId, textLines
} from './lib/whiteboardModel';
import type { WbElement, WbImage, WbLine, WbPoint, WbShape, WbSticky, WbStroke, WbText, WbView } from './lib/whiteboardModel';
import { svgToPngBase64 } from './lib/diagramExport';
import { CopyObjectLinkButton } from './components/CopyObjectLinkButton';
import './whiteboard.css';

type Tool = 'select' | 'hand' | 'pen' | 'eraser' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'sticky';

type Interaction =
  | { kind: 'pan'; startClient: WbPoint; startView: WbView }
  | { kind: 'move'; id: string; startWorld: WbPoint; original: WbElement; before: WbElement[] }
  | { kind: 'resize'; id: string; startWorld: WbPoint; original: WbElement; before: WbElement[] }
  | { kind: 'pen'; id: string; before: WbElement[]; changed: boolean }
  | { kind: 'erase'; before: WbElement[]; changed: boolean }
  | { kind: 'shape'; id: string; tool: 'rect' | 'ellipse' | 'line' | 'arrow'; start: WbPoint; before: WbElement[] };

const TOOL_ITEMS: Array<{ id: Tool; label: string; key: string; icon: typeof Pencil }> = [
  { id: 'select', label: '选择 / 移动', key: 'V', icon: MousePointer2 },
  { id: 'hand', label: '抓手 / 平移画布', key: 'H', icon: Hand },
  { id: 'pen', label: '画笔', key: 'P', icon: Pencil },
  { id: 'eraser', label: '橡皮（点击删除元素）', key: 'E', icon: Eraser },
  { id: 'rect', label: '矩形', key: 'R', icon: Square },
  { id: 'ellipse', label: '椭圆', key: 'O', icon: Circle },
  { id: 'line', label: '直线', key: 'L', icon: Minus },
  { id: 'arrow', label: '箭头', key: 'A', icon: MoveRight },
  { id: 'text', label: '文字', key: 'T', icon: Type },
  { id: 'sticky', label: '便签', key: 'N', icon: StickyNote }
];

const SHAPE_TOOLS: Tool[] = ['rect', 'ellipse', 'line', 'arrow'];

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
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  const elementsRef = useRef<WbElement[]>([]);
  const viewRef = useRef<WbView>({ x: 0, y: 0, zoom: 1 });
  const boardIdRef = useRef('');
  const boardNameRef = useRef('未命名白板');
  const selectedIdRef = useRef<string | null>(null);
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

  elementsRef.current = elements;
  viewRef.current = view;
  readyRef.current = ready;
  boardIdRef.current = boardId;
  boardNameRef.current = boardName;
  selectedIdRef.current = selectedId;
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
    const id = selectedIdRef.current;
    if (!id) return;
    const next = elementsRef.current.filter((item) => item.id !== id);
    if (next.length === elementsRef.current.length) return;
    commitElements(next, true);
    setSelectedId(null);
  }, [commitElements]);

  const duplicateSelected = useCallback(() => {
    const id = selectedIdRef.current;
    if (!id) return;
    const original = elementsRef.current.find((item) => item.id === id);
    if (!original) return;
    const copy = moveElement(cloneWithNewId(original), 26, 26);
    commitElements([...elementsRef.current, copy], true);
    setSelectedId(copy.id);
  }, [commitElements]);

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
      } else {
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
      flash('已添加图片，可拖动或拉伸右下角调整');
    } catch (error) {
      flash('图片添加失败：' + ((error as Error)?.message || '未知错误'));
    }
  }, [commitElements, flash, screenToWorld]);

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
      if (selected && selected.type !== 'stroke' && selected.type !== 'line' && selected.type !== 'arrow' && selected.type !== 'text') {
        const box = boundsOf(selected);
        const handle = { x: box.x + box.width, y: box.y + box.height };
        if (Math.hypot(world.x - handle.x, world.y - handle.y) <= 12 / viewRef.current.zoom) {
          interactionRef.current = { kind: 'resize', id: selected.id, startWorld: world, original: selected, before };
          return;
        }
      }
      const hit = hitTopElement(before, world, 8 / viewRef.current.zoom);
      if (hit) {
        setSelectedId(hit.id);
        interactionRef.current = { kind: 'move', id: hit.id, startWorld: world, original: hit, before };
        return;
      }
      setSelectedId(null);
      interactionRef.current = { kind: 'pan', startClient: { x: event.clientX, y: event.clientY }, startView: viewRef.current };
      setPanning(true);
      return;
    }
    if (tool === 'eraser') {
      const hit = hitTopElement(before, world, 6 / viewRef.current.zoom);
      interactionRef.current = { kind: 'erase', before, changed: false };
      if (hit) {
        commitElements(before.filter((item) => item.id !== hit.id), false);
        (interactionRef.current as { changed: boolean }).changed = true;
        if (selectedIdRef.current === hit.id) setSelectedId(null);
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
      if (tool === 'rect' || tool === 'ellipse') {
        element = { id, type: tool, x: world.x, y: world.y, width: 0, height: 0, color, fill: color + '1f', strokeWidth };
      } else {
        element = { id, type: tool === 'line' ? 'line' : 'arrow', x1: world.x, y1: world.y, x2: world.x, y2: world.y, color, strokeWidth };
      }
      commitElements([...before, element], false);
      interactionRef.current = { kind: 'shape', id, tool: tool as 'rect' | 'ellipse' | 'line' | 'arrow', start: world, before };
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
      const original = interaction.original;
      const next = elementsRef.current.map((item) => (item.id === interaction.id ? moveElement(original, dx, dy) : item));
      elementsRef.current = next;
      setElements(next);
      return;
    }
    if (interaction.kind === 'resize') {
      const original = interaction.original;
      if (!('x' in original) || !('width' in original) || !('height' in original)) return;
      let width = Math.max(16, world.x - original.x);
      let height = Math.max(16, world.y - original.y);
      if (original.type === 'image' && original.height > 0) {
        const ratio = original.width / original.height;
        if (width / height > ratio) height = width / ratio;
        else width = height * ratio;
      }
      const next = elementsRef.current.map((item) => (item.id === interaction.id ? ({ ...original, width, height } as WbElement) : item));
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
      if (target) {
        const next = elementsRef.current.filter((item) => item.id !== target.id);
        elementsRef.current = next;
        setElements(next);
        interaction.changed = true;
        if (selectedIdRef.current === target.id) setSelectedId(null);
      }
      return;
    }
    if (interaction.kind === 'shape') {
      const next = elementsRef.current.map((item) => {
        if (item.id !== interaction.id) return item;
        if (item.type === 'rect' || item.type === 'ellipse') {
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
    if (interaction.kind === 'pen' || interaction.kind === 'erase') {
      if (interaction.changed && JSON.stringify(interaction.before) !== JSON.stringify(elementsRef.current)) {
        recordHistory(interaction.before);
      }
      return;
    }
    if (interaction.kind === 'shape') {
      const created = elementsRef.current.find((item) => item.id === interaction.id);
      let keep = true;
      if (created && (created.type === 'rect' || created.type === 'ellipse')) {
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
    if (interaction.kind === 'move' || interaction.kind === 'resize') {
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
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        deleteSelected();
        return;
      }
      if (event.key === 'Escape') {
        setSelectedId(null);
        setExportOpen(false);
        return;
      }
      if (mod || event.altKey) return;
      const map: Record<string, Tool> = {
        v: 'select', h: 'hand', p: 'pen', e: 'eraser', r: 'rect', o: 'ellipse',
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
  }, [deleteSelected, duplicateSelected, redo, undo]);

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
  const editing = useMemo(() => elements.find((item) => item.id === editingId) || null, [elements, editingId]);
  const selectedBounds = selected ? boundsOf(selected) : null;
  const canResize = Boolean(selected && selected.type !== 'stroke' && selected.type !== 'line' && selected.type !== 'arrow' && selected.type !== 'text');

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
          <rect key={element.id} x={element.x} y={element.y} width={element.width} height={element.height} rx={8}
            fill={element.fill} stroke={element.color} strokeWidth={element.strokeWidth} />
        );
      case 'ellipse':
        return (
          <ellipse key={element.id} cx={element.x + element.width / 2} cy={element.y + element.height / 2}
            rx={element.width / 2} ry={element.height / 2} fill={element.fill} stroke={element.color} strokeWidth={element.strokeWidth} />
        );
      case 'line':
      case 'arrow':
        return (
          <g key={element.id}>
            <line x1={element.x1} y1={element.y1} x2={element.x2} y2={element.y2} stroke={element.color} strokeWidth={element.strokeWidth} strokeLinecap="round" />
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
          <g key={element.id}>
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
          <image key={element.id} x={element.x} y={element.y} width={element.width} height={element.height}
            href={element.url} preserveAspectRatio="xMidYMid meet" style={{ userSelect: 'none' }} />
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
        <div className="wb-tool-group">
          <button type="button" className="wb-tool-btn" title="撤销（Ctrl+Z）" aria-label="撤销" onClick={undo}><Undo2 size={15} /></button>
          <button type="button" className="wb-tool-btn" title="重做（Ctrl+Shift+Z）" aria-label="重做" onClick={redo}><Redo2 size={15} /></button>
          <button type="button" className="wb-tool-btn" title="复制选中（Ctrl+D）" aria-label="复制选中" disabled={!selected} onClick={duplicateSelected}><Check size={14} /></button>
          <button type="button" className="wb-tool-btn danger" title="删除选中（Delete）" aria-label="删除选中" disabled={!selected} onClick={deleteSelected}><Trash2 size={15} /></button>
        </div>
        <div className="wb-tool-group">
          <button type="button" className="wb-tool-btn" title="缩小" aria-label="缩小" onClick={() => zoomBy(0.85)}><ZoomOut size={15} /></button>
          <button type="button" className="wb-zoom-label" title="点击恢复 100%" onClick={() => setViewBoth({ ...view, zoom: 1 })}>{Math.round(view.zoom * 100)}%</button>
          <button type="button" className="wb-tool-btn" title="放大" aria-label="放大" onClick={() => zoomBy(1.18)}><ZoomIn size={15} /></button>
          <button type="button" className="wb-tool-btn" title="适应全部内容" aria-label="适应全部内容" onClick={fitView}><Maximize size={14} /></button>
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
        >
          <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom})`}>
            {elements.map((element) => renderElement(element))}
            {selectedBounds && !editingId ? (
              <g pointerEvents="none">
                <rect
                  x={selectedBounds.x - 4 / view.zoom}
                  y={selectedBounds.y - 4 / view.zoom}
                  width={selectedBounds.width + 8 / view.zoom}
                  height={selectedBounds.height + 8 / view.zoom}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth={1.5 / view.zoom}
                  strokeDasharray={`${6 / view.zoom} ${4 / view.zoom}`}
                  rx={4 / view.zoom}
                />
                {canResize ? (
                  <circle
                    cx={selectedBounds.x + selectedBounds.width}
                    cy={selectedBounds.y + selectedBounds.height}
                    r={6 / view.zoom}
                    fill="#ffffff"
                    stroke="#2563eb"
                    strokeWidth={2 / view.zoom}
                  />
                ) : null}
              </g>
            ) : null}
          </g>
        </svg>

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
          <span>滚轮缩放 · 空格/抓手拖动画布 · V 选择 · P 画笔 · T 文字 · N 便签 · 拖入图片可批注</span>
          <span className="wb-hud-spacer" />
          <span>{elements.length} 个元素</span>
        </div>
      </div>
    </div>
  );
}
