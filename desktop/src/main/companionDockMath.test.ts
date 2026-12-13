import { describe, expect, it } from 'vitest';
import {
  clampBoundsToArea,
  dockPlacement,
  exposedThickness,
  isPointInBounds,
  nearestEdge,
  SLIVER
} from './companionDockMath';

const area = { x: 0, y: 0, width: 1920, height: 1040 };
const win = { x: 1400, y: 200, width: 420, height: 620 };

describe('companionDockMath', () => {
  it('吸附最近边：右侧窗口判定为 right，顶部为零距离优先 top', () => {
    expect(nearestEdge(win, area).edge).toBe('right');
    expect(nearestEdge({ x: 800, y: 0, width: 420, height: 620 }, area).edge).toBe('top');
    expect(nearestEdge({ x: 0, y: 300, width: 420, height: 620 }, area).edge).toBe('left');
    expect(nearestEdge({ x: 800, y: 420, width: 420, height: 620 }, area).edge).toBe('bottom');
  });

  it('右侧收起只留一条 6px 细边，呼出位置完整在屏内', () => {
    const placement = dockPlacement(win, area, 'right');
    expect(placement.hidden.x).toBe(area.width - SLIVER);
    expect(placement.hidden.width).toBe(win.width);
    expect(placement.strip).toEqual({ x: area.width - SLIVER, y: win.y, width: SLIVER, height: win.height });
    expect(exposedThickness(placement.hidden, area)).toBe(SLIVER);
    expect(placement.shown.x + placement.shown.width).toBeLessThanOrEqual(area.width);
  });

  it('左边/上边/下边的收起位置与细边方向一致', () => {
    const left = dockPlacement(win, area, 'left');
    expect(left.hidden.x).toBe(SLIVER - win.width);
    expect(left.strip.x).toBe(0);
    const top = dockPlacement({ x: 600, y: 0, width: 420, height: 620 }, area, 'top');
    expect(top.hidden.y).toBe(SLIVER - 620);
    expect(top.strip.y).toBe(0);
    expect(top.strip.height).toBe(SLIVER);
    const bottom = dockPlacement({ x: 600, y: 700, width: 420, height: 620 }, area, 'bottom');
    expect(bottom.hidden.y).toBe(area.height - SLIVER);
    expect(bottom.strip.y).toBe(area.height - SLIVER);
  });

  it('呼出位置会被夹回工作区（负坐标半屏以外也完整可见）', () => {
    const shown = clampBoundsToArea({ x: -200, y: -100, width: 420, height: 620 }, area);
    expect(shown.x).toBe(0);
    expect(shown.y).toBe(0);
    const oversized = clampBoundsToArea({ x: 30, y: 40, width: 4000, height: 2000 }, area);
    expect(oversized).toEqual({ x: 0, y: 0, width: area.width, height: area.height });
  });

  it('细边命中判断带容差，且不把远离细边的点算进去', () => {
    const placement = dockPlacement(win, area, 'right');
    expect(isPointInBounds({ x: area.width - 3, y: win.y + 100 }, placement.strip)).toBe(true);
    expect(isPointInBounds({ x: area.width - 3, y: win.y + 100 }, placement.strip, 4)).toBe(true);
    expect(isPointInBounds({ x: 100, y: 100 }, placement.strip, 4)).toBe(false);
  });

});
