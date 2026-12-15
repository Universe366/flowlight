export interface WbPoint { x: number; y: number }
export interface WbView { x: number; y: number; zoom: number }

export interface WbStroke { id: string; type: 'stroke'; color: string; width: number; points: WbPoint[] }
export interface WbShape { id: string; type: 'rect' | 'ellipse'; x: number; y: number; width: number; height: number; color: string; fill: string; strokeWidth: number }
export interface WbLine { id: string; type: 'line' | 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string; strokeWidth: number }
export interface WbText { id: string; type: 'text'; x: number; y: number; text: string; color: string; fontSize: number }
export interface WbSticky { id: string; type: 'sticky'; x: number; y: number; width: number; height: number; text: string; color: string }
export interface WbImage { id: string; type: 'image'; x: number; y: number; width: number; height: number; url: string }

export type WbElement = WbStroke | WbShape | WbLine | WbText | WbSticky | WbImage;

export interface WbBoardData {
  elements: WbElement[];
  view: WbView;
}

export interface WbRect { x: number; y: number; width: number; height: number }

export const STICKY_COLORS = ['#fde68a', '#bfdbfe', '#bbf7d0', '#fecaca', '#e9d5ff', '#fed7aa'];
export const PEN_COLORS = ['#1e293b', '#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899'];

let wbSeq = 0;
export function wbId(prefix = 'el'): string {
  wbSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${wbSeq}`;
}

export function clampView(view: WbView): WbView {
  return {
    x: Number.isFinite(view.x) ? view.x : 0,
    y: Number.isFinite(view.y) ? view.y : 0,
    zoom: Math.min(4, Math.max(0.2, Number.isFinite(view.zoom) ? view.zoom : 1))
  };
}

export function boundsOf(element: WbElement): WbRect {
  switch (element.type) {
    case 'stroke': {
      if (!element.points.length) return { x: 0, y: 0, width: 0, height: 0 };
      let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
      for (const point of element.points) {
        minX = Math.min(minX, point.x); minY = Math.min(minY, point.y);
        maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y);
      }
      const pad = element.width / 2;
      return { x: minX - pad, y: minY - pad, width: maxX - minX + pad * 2, height: maxY - minY + pad * 2 };
    }
    case 'rect':
    case 'ellipse':
    case 'sticky':
    case 'image':
      return { x: element.x, y: element.y, width: element.width, height: element.height };
    case 'line':
    case 'arrow':
      return {
        x: Math.min(element.x1, element.x2),
        y: Math.min(element.y1, element.y2),
        width: Math.abs(element.x2 - element.x1),
        height: Math.abs(element.y2 - element.y1)
      };
    case 'text': {
      const lines = textLines(element.text || '文字');
      const font = element.fontSize || 22;
      const width = Math.max(40, ...lines.map((line) => textWidth(line, font)));
      return { x: element.x, y: element.y, width, height: Math.max(font * 1.4, lines.length * font * 1.4) };
    }
  }
}

export function textLines(text: string): string[] {
  const lines = String(text ?? '').split(/\r?\n/);
  return lines.length ? lines : [''];
}

export function textWidth(line: string, fontSize: number): number {
  let units = 0;
  for (const ch of line) units += /[\u2e80-\uffff]/.test(ch) ? 1 : 0.58;
  return units * fontSize;
}

export function unionBounds(elements: WbElement[]): WbRect | null {
  if (!elements.length) return null;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const element of elements) {
    const rect = boundsOf(element);
    minX = Math.min(minX, rect.x); minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width); maxY = Math.max(maxY, rect.y + rect.height);
  }
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

export function pointInRect(point: WbPoint, rect: WbRect, tolerance = 0): boolean {
  return (
    point.x >= rect.x - tolerance &&
    point.y >= rect.y - tolerance &&
    point.x <= rect.x + rect.width + tolerance &&
    point.y <= rect.y + rect.height + tolerance
  );
}

function distanceToSegment(point: WbPoint, a: WbPoint, b: WbPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (!dx && !dy) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

export function hitElement(element: WbElement, point: WbPoint, tolerance = 6): boolean {
  const bounds = boundsOf(element);
  if (!pointInRect(point, bounds, tolerance)) return false;
  switch (element.type) {
    case 'stroke': {
      const pad = Math.max(tolerance, element.width / 2 + 3);
      if (element.points.length === 1) return Math.hypot(point.x - element.points[0].x, point.y - element.points[0].y) <= pad;
      for (let i = 1; i < element.points.length; i += 1) {
        if (distanceToSegment(point, element.points[i - 1], element.points[i]) <= pad) return true;
      }
      return false;
    }
    case 'line':
    case 'arrow':
      return distanceToSegment(point, { x: element.x1, y: element.y1 }, { x: element.x2, y: element.y2 }) <= tolerance + element.strokeWidth / 2;
    default:
      return true;
  }
}

export function hitTopElement(elements: WbElement[], point: WbPoint, tolerance = 6): WbElement | null {
  for (let i = elements.length - 1; i >= 0; i -= 1) {
    if (hitElement(elements[i], point, tolerance)) return elements[i];
  }
  return null;
}

export function moveElement(element: WbElement, dx: number, dy: number): WbElement {
  if (element.type === 'stroke') {
    return { ...element, points: element.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
  }
  if (element.type === 'line' || element.type === 'arrow') {
    return { ...element, x1: element.x1 + dx, y1: element.y1 + dy, x2: element.x2 + dx, y2: element.y2 + dy };
  }
  const positioned = element as WbShape | WbText | WbSticky | WbImage;
  return { ...positioned, x: positioned.x + dx, y: positioned.y + dy };
}

export function normalizeRect(x: number, y: number, width: number, height: number): WbRect {
  return {
    x: width < 0 ? x + width : x,
    y: height < 0 ? y + height : y,
    width: Math.abs(width),
    height: Math.abs(height)
  };
}

/** 生成用于导出的独立 SVG（内联样式、白色背景、包含全部元素）。 */
export function boardToSvg(elements: WbElement[], padding = 36): { svg: string; width: number; height: number } {
  const bounds = unionBounds(elements) || { x: 0, y: 0, width: 800, height: 500 };
  const x = Math.floor(bounds.x - padding);
  const y = Math.floor(bounds.y - padding);
  const width = Math.ceil(bounds.width + padding * 2);
  const height = Math.ceil(bounds.height + padding * 2);
  const esc = (value: string) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}">`,
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text { font-family: 'Segoe UI', 'Microsoft YaHei', system-ui, sans-serif; }</style>`
  ];
  for (const element of elements) {
    switch (element.type) {
      case 'stroke':
        parts.push(`<path d="${pointsToPath(element.points)}" fill="none" stroke="${element.color}" stroke-width="${element.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
        break;
      case 'rect':
        parts.push(`<rect x="${element.x}" y="${element.y}" width="${element.width}" height="${element.height}" rx="8" fill="${element.fill}" stroke="${element.color}" stroke-width="${element.strokeWidth}"/>`);
        break;
      case 'ellipse':
        parts.push(`<ellipse cx="${element.x + element.width / 2}" cy="${element.y + element.height / 2}" rx="${element.width / 2}" ry="${element.height / 2}" fill="${element.fill}" stroke="${element.color}" stroke-width="${element.strokeWidth}"/>`);
        break;
      case 'line':
      case 'arrow': {
        parts.push(`<line x1="${element.x1}" y1="${element.y1}" x2="${element.x2}" y2="${element.y2}" stroke="${element.color}" stroke-width="${element.strokeWidth}" stroke-linecap="round"/>`);
        if (element.type === 'arrow') {
          const angle = Math.atan2(element.y2 - element.y1, element.x2 - element.x1);
          const size = Math.max(10, element.strokeWidth * 3.4);
          const back = { x: element.x2 - Math.cos(angle) * size, y: element.y2 - Math.sin(angle) * size };
          const p1 = { x: back.x + Math.cos(angle + Math.PI / 2) * size * 0.55, y: back.y + Math.sin(angle + Math.PI / 2) * size * 0.55 };
          const p2 = { x: back.x + Math.cos(angle - Math.PI / 2) * size * 0.55, y: back.y + Math.sin(angle - Math.PI / 2) * size * 0.55 };
          parts.push(`<polygon points="${element.x2},${element.y2} ${p1.x},${p1.y} ${p2.x},${p2.y}" fill="${element.color}"/>`);
        }
        break;
      }
      case 'text': {
        const font = element.fontSize || 22;
        const lines = textLines(element.text || '文字');
        const tspans = lines.map((line, index) => `<tspan x="${element.x}" dy="${index === 0 ? font : font * 1.4}">${esc(line)}</tspan>`).join('');
        parts.push(`<text x="${element.x}" y="${element.y + font * 0.85}" font-size="${font}" fill="${element.color}">${tspans}</text>`);
        break;
      }
      case 'sticky': {
        const lines = textLines(element.text || '');
        const font = 18;
        const tspans = lines.map((line, index) => `<tspan x="${element.x + 14}" dy="${index === 0 ? font : font * 1.45}">${esc(line)}</tspan>`).join('');
        parts.push(
          `<rect x="${element.x}" y="${element.y}" width="${element.width}" height="${element.height}" rx="6" fill="${element.color}" stroke="rgba(0,0,0,0.12)" stroke-width="1"/>`,
          `<text x="${element.x + 14}" y="${element.y + 16 + font * 0.85}" font-size="${font}" fill="#1f2937">${tspans}</text>`
        );
        break;
      }
      case 'image':
        parts.push(`<image x="${element.x}" y="${element.y}" width="${element.width}" height="${element.height}" href="${esc(element.url)}" preserveAspectRatio="xMidYMid meet"/>`);
        break;
    }
  }
  parts.push('</svg>');
  return { svg: parts.join('\n'), width, height };
}

export function pointsToPath(points: WbPoint[]): string {
  if (!points.length) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(2)} ${p.y.toFixed(2)} L ${(p.x + 0.01).toFixed(2)} ${p.y.toFixed(2)}`;
  }
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(2)} ${points[i].y.toFixed(2)}, ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}
