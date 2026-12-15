export interface IslandRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface IslandPlacement extends IslandRect {
  side: 'top' | 'bottom' | 'left' | 'right';
  overlapsHost: boolean;
}

function overlapArea(a: IslandRect, b: IslandRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}

function inside(rect: IslandRect, area: IslandRect): boolean {
  return (
    rect.x >= area.x &&
    rect.y >= area.y &&
    rect.x + rect.width <= area.x + area.width &&
    rect.y + rect.height <= area.y + area.height
  );
}

/**
 * 计算灵动岛相对随身窗口的位置。
 * 依次尝试：正上方居中、右侧、左侧、正下方；
 * 选第一个完全落在工作区内且不遮挡随身窗口的位置。
 * 当随身窗口贴近屏幕顶部/占满工作区导致无处可放时，取与随身窗口重叠面积最小的位置，
 * 避免展开面板一直盖住随身窗口。
 */
export function placeIsland(
  host: IslandRect,
  area: IslandRect,
  size: { width: number; height: number },
  gap = 2,
  edge = 4
): IslandPlacement {
  const width = Math.max(160, Math.min(Math.round(size.width), area.width - edge * 2));
  const height = Math.max(32, Math.min(Math.round(size.height), area.height - edge * 2));
  const centeredX = Math.round(host.x + (host.width - width) / 2);
  const centeredYTop = Math.round(area.y + (area.height - height) / 2);
  const raw: Array<{ side: IslandPlacement['side']; x: number; y: number }> = [
    { side: 'top', x: centeredX, y: host.y - height - gap },
    { side: 'right', x: host.x + host.width + gap, y: Math.round(host.y) },
    { side: 'left', x: host.x - width - gap, y: Math.round(host.y) },
    { side: 'bottom', x: centeredX, y: host.y + host.height + gap }
  ];

  const candidates: IslandPlacement[] = raw.map((item) => {
    const rect = {
      x: clamp(Math.round(item.x), area.x + edge, area.x + area.width - width - edge),
      y: clamp(Math.round(item.y), area.y + edge, area.y + area.height - height - edge),
      width,
      height
    };
    return {
      ...rect,
      side: item.side,
      overlapsHost: overlapArea(rect, host) > 0
    };
  });

  const free = candidates.find((item) => inside(item, area) && !item.overlapsHost);
  if (free) return free;

  // 没有完全空位：优先选重叠面积最小且仍在工作区内的位置；正上方优先，其次右侧/左侧/下方。
  const safe = candidates.filter((item) => inside(item, area));
  const pool = safe.length ? safe : candidates;
  let best = pool[0];
  let bestScore = overlapArea(best, host);
  for (const item of pool.slice(1)) {
    const score = overlapArea(item, host);
    if (score < bestScore) {
      best = item;
      bestScore = score;
    }
  }
  void centeredYTop;
  return best;
}
