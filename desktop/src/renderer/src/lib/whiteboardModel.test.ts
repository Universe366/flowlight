import { describe, expect, it } from 'vitest';
import { boardToSvg, boundsOf, elementCenter, elementRotation, hitElement, hitTopElement, imageCorners, moveElement, normalizeAngle, normalizeRect, pointsToPath, rotatePoint } from './whiteboardModel';
import type { WbElement, WbImage, WbSticky, WbStroke } from './whiteboardModel';

const stroke: WbStroke = { id: 's1', type: 'stroke', color: '#111111', width: 4, points: [{ x: 0, y: 0 }, { x: 100, y: 50 }] };
const sticky: WbSticky = { id: 'n1', type: 'sticky', x: 120, y: 80, width: 200, height: 120, text: '便签', color: '#fde68a' };

describe('whiteboardModel', () => {
  it('计算边界与平移元素', () => {
    expect(boundsOf(sticky)).toEqual({ x: 120, y: 80, width: 200, height: 120 });
    const moved = moveElement(stroke, 10, -5) as WbStroke;
    expect(moved.points[0]).toEqual({ x: 10, y: -5 });
    expect(boundsOf(moved).x).toBe(8);
  });

  it('命中测试按层级取最上层元素', () => {
    const elements: WbElement[] = [stroke, sticky];
    expect(hitTopElement(elements, { x: 150, y: 100 })?.id).toBe('n1');
    expect(hitTopElement(elements, { x: 50, y: 25 })?.id).toBe('s1');
    expect(hitElement(sticky, { x: 500, y: 500 })).toBe(false);
  });

  it('生成可导出的独立 SVG', () => {
    const svg = boardToSvg([stroke, sticky]);
    expect(svg.svg).toContain('<svg');
    expect(svg.svg).toContain('<path');
    expect(svg.svg).toContain('便签');
    expect(svg.width).toBeGreaterThan(200);
    expect(pointsToPath(stroke.points)).toContain('M 0.00 0.00');
    expect(normalizeRect(10, 10, -30, 40)).toEqual({ x: -20, y: 10, width: 30, height: 40 });
  });

  it('图片旋转后命中测试、边界与导出都考虑旋转', () => {
    const image: WbImage = { id: 'i1', type: 'image', x: 0, y: 0, width: 100, height: 50, url: 'x.png', rotation: 90 };
    expect(elementRotation(image)).toBe(90);
    expect(elementCenter(image)).toEqual({ x: 50, y: 25 });
    expect(rotatePoint({ x: 100, y: 25 }, { x: 50, y: 25 }, 90).x).toBeCloseTo(50);
    expect(rotatePoint({ x: 100, y: 25 }, { x: 50, y: 25 }, 90).y).toBeCloseTo(75);
    expect(normalizeAngle(-30)).toBe(330);
    // 旋转 90° 后竖直方向变长
    const box = boundsOf(image);
    expect(box.width).toBeCloseTo(50);
    expect(box.height).toBeCloseTo(100);
    expect(imageCorners(image)).toHaveLength(4);
    // 旋转后原图上方的点（世界坐标中心上方）落入图片
    expect(hitElement(image, { x: 50, y: 10 })).toBe(true);
    // 水平方向远处不应命中
    expect(hitElement(image, { x: 95, y: 25 })).toBe(false);
    const svg = boardToSvg([image]).svg;
    expect(svg).toContain('rotate(90 50 25)');
  });
});
