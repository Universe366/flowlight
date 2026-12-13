import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  gradient,
  harmony,
  hexToRgb,
  hslToRgb,
  hsvToRgb,
  normalizeHex,
  parseColor,
  rgbToCmyk,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
  rgbToLab,
  wcagLevel
} from './color';

describe('color', () => {
  it('规范化 HEX 并解析 RGB/HSL/HSV', () => {
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex('22637a')).toBe('#22637A');
    expect(normalizeHex('xyz')).toBeNull();
    expect(rgbToHex(hexToRgb('#22637A'))).toBe('#22637A');
    expect(parseColor('rgb(34, 99, 122)')).toEqual({ r: 34, g: 99, b: 122 });
    expect(parseColor('hsl(197, 56%, 31%)')).not.toBeNull();
  });

  it('RGB / HSL / HSV / CMYK 往返不丢精度', () => {
    const rgb = { r: 226, g: 99, b: 122 };
    const hsl = rgbToHsl(rgb);
    const back = hslToRgb(hsl);
    expect(Math.round(back.r)).toBe(rgb.r);
    expect(Math.round(back.g)).toBe(rgb.g);
    expect(Math.round(back.b)).toBe(rgb.b);

    const hsv = rgbToHsv(rgb);
    const fromHsv = hsvToRgb(hsv);
    expect(Math.round(fromHsv.r)).toBe(rgb.r);
    expect(Math.round(fromHsv.g)).toBe(rgb.g);
    expect(Math.round(fromHsv.b)).toBe(rgb.b);

    const cmyk = rgbToCmyk(rgb);
    expect(cmyk).toMatchObject({ k: expect.any(Number) });
  });

  it('contrast 与 WCAG 分级', () => {
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(21, 5);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
    expect(wcagLevel(7.2)).toBe('AAA');
    expect(wcagLevel(5)).toBe('AA');
    expect(wcagLevel(3.4)).toBe('AA Large');
    expect(wcagLevel(2.1)).toBe('Fail');
  });

  it('生成指定数量的配色与渐变', () => {
    const colors = harmony('#22637A', 'triadic', 6);
    expect(colors).toHaveLength(6);
    expect(colors.every((color) => normalizeHex(color))).toBe(true);
    expect(new Set(colors).size).toBeGreaterThan(2);

    const ramp = gradient('#000000', '#FFFFFF', 5, 'rgb');
    expect(ramp).toEqual(['#000000', '#404040', '#808080', '#BFBFBF', '#FFFFFF']);
    const hslRamp = gradient('#FF0000', '#0000FF', 3, 'hsl');
    expect(hslRamp[0]).toBe('#FF0000');
    expect(hslRamp[2]).toBe('#0000FF');
  });

  it('计算 Lab 亮度（红色参考值）', () => {
    const lab = rgbToLab({ r: 255, g: 0, b: 0 });
    expect(lab.l).toBeCloseTo(53.24, 1);
    expect(lab.a).toBeCloseTo(80.09, 0);
  });
});
