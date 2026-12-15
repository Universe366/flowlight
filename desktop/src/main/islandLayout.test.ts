import { describe, expect, it } from 'vitest';
import { placeIsland } from './islandLayout';

const area = { x: 0, y: 0, width: 1920, height: 1040 };
const size = { width: 398, height: 350 };

describe('placeIsland', () => {
  it('空间足够时悬在随身窗口正上方，不遮挡窗口', () => {
    const host = { x: 600, y: 420, width: 420, height: 620 };
    const placed = placeIsland(host, area, size);
    expect(placed.side).toBe('top');
    expect(placed.y + placed.height).toBeLessThanOrEqual(host.y);
    expect(placed.overlapsHost).toBe(false);
  });

  it('随身窗口贴顶时改放右侧，不再盖住窗口', () => {
    const host = { x: 100, y: 0, width: 420, height: 620 };
    const placed = placeIsland(host, area, size);
    expect(placed.side).toBe('right');
    expect(placed.x).toBeGreaterThanOrEqual(host.x + host.width);
    expect(placed.overlapsHost).toBe(false);
  });

  it('右侧放不下时改放左侧或下方', () => {
    const host = { x: 1400, y: 0, width: 420, height: 620 };
    const placed = placeIsland(host, area, size);
    expect(placed.side).toBe('left');
    expect(placed.overlapsHost).toBe(false);
  });

  it('占满工作区时缩小尺寸并尽量少遮挡', () => {
    const host = { x: 0, y: 0, width: 1920, height: 1040 };
    const placed = placeIsland(host, area, size);
    expect(placed.width).toBeLessThanOrEqual(area.width);
    expect(placed.height).toBeLessThanOrEqual(area.height);
  });
});
