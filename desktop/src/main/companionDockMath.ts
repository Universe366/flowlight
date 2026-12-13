export type DockEdge = 'left' | 'right' | 'top' | 'bottom';

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** 收起后留在屏幕内的细边宽度。 */
export const SLIVER = 6;

export function nearestEdge(bounds: Bounds, area: Bounds): { edge: DockEdge; distance: number } {
  const distances: Array<{ edge: DockEdge; distance: number }> = [
    { edge: 'left', distance: bounds.x - area.x },
    { edge: 'right', distance: area.x + area.width - (bounds.x + bounds.width) },
    { edge: 'top', distance: bounds.y - area.y },
    { edge: 'bottom', distance: area.y + area.height - (bounds.y + bounds.height) }
  ];
  return distances.reduce((best, item) => (item.distance < best.distance ? item : best));
}

/** 保证窗口完整落在工作区内（尺寸超出时按工作区裁到上限）。 */
export function clampBoundsToArea(bounds: Bounds, area: Bounds): Bounds {
  const width = Math.min(Math.max(1, Math.round(bounds.width)), area.width);
  const height = Math.min(Math.max(1, Math.round(bounds.height)), area.height);
  const x = Math.round(Math.min(Math.max(bounds.x, area.x), area.x + area.width - width));
  const y = Math.round(Math.min(Math.max(bounds.y, area.y), area.y + area.height - height));
  return { x, y, width, height };
}

export interface DockPlacement {
  edge: DockEdge;
  /** 完全可见时的位置（呼出态）。 */
  shown: Bounds;
  /** 只留一条细边时的位置（收起态）。 */
  hidden: Bounds;
  /** 收起态下仍然暴露给鼠标的细边区域。 */
  strip: Bounds;
}

export function dockPlacement(
  bounds: Bounds,
  area: Bounds,
  edge: DockEdge,
  sliver = SLIVER
): DockPlacement {
  const shown = clampBoundsToArea(bounds, area);
  const thickness = Math.max(2, Math.min(Math.round(sliver), 24));
  const hidden: Bounds =
    edge === 'left'
      ? { x: area.x - shown.width + thickness, y: shown.y, width: shown.width, height: shown.height }
      : edge === 'right'
        ? { x: area.x + area.width - thickness, y: shown.y, width: shown.width, height: shown.height }
        : edge === 'top'
          ? { x: shown.x, y: area.y - shown.height + thickness, width: shown.width, height: shown.height }
          : { x: shown.x, y: area.y + area.height - thickness, width: shown.width, height: shown.height };
  const strip: Bounds =
    edge === 'left'
      ? { x: area.x, y: shown.y, width: thickness, height: shown.height }
      : edge === 'right'
        ? { x: area.x + area.width - thickness, y: shown.y, width: thickness, height: shown.height }
        : edge === 'top'
          ? { x: shown.x, y: area.y, width: shown.width, height: thickness }
          : { x: shown.x, y: area.y + area.height - thickness, width: shown.width, height: thickness };
  return { edge, shown, hidden, strip };
}

export function isPointInBounds(point: Point, bounds: Bounds, padding = 0): boolean {
  return (
    point.x >= bounds.x - padding &&
    point.x <= bounds.x + bounds.width + padding &&
    point.y >= bounds.y - padding &&
    point.y <= bounds.y + bounds.height + padding
  );
}

/** 收起态还剩多少像素在屏内：给视觉/测试用。 */
export function exposedThickness(hidden: Bounds, area: Bounds): number {
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const horizontal = Math.max(0, Math.min(hidden.x + hidden.width, right) - Math.max(hidden.x, area.x));
  const vertical = Math.max(0, Math.min(hidden.y + hidden.height, bottom) - Math.max(hidden.y, area.y));
  if (hidden.x < area.x) return Math.max(0, hidden.x + hidden.width - area.x);
  if (hidden.x + hidden.width > right) return Math.max(0, right - hidden.x);
  if (hidden.y < area.y) return Math.max(0, hidden.y + hidden.height - area.y);
  if (hidden.y + hidden.height > bottom) return Math.max(0, bottom - hidden.y);
  return Math.min(horizontal, vertical);
}
