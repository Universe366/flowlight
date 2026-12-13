/** 取色卡用的纯色彩数学：不依赖 DOM，方便单测。 */

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface HSL {
  h: number;
  s: number;
  l: number;
}

export interface HSV {
  h: number;
  s: number;
  v: number;
}

export interface CMYK {
  c: number;
  m: number;
  y: number;
  k: number;
}

export interface LAB {
  l: number;
  a: number;
  b: number;
}

export interface OKLCH {
  l: number;
  c: number;
  h: number;
}

export type ColorBlindness = 'normal' | 'protanopia' | 'deuteranopia' | 'tritanopia';

export const COLOR_BLINDNESS_LABELS: Record<ColorBlindness, string> = {
  normal: '正常',
  protanopia: '红色盲',
  deuteranopia: '绿色盲',
  tritanopia: '蓝色盲'
};

export type HarmonyScheme =
  | 'mono'
  | 'analogous'
  | 'complementary'
  | 'split'
  | 'triadic'
  | 'tetradic';

export type GradientSpace = 'rgb' | 'hsl';

export const HARMONY_LABELS: Record<HarmonyScheme, string> = {
  mono: '同色系',
  analogous: '邻近色',
  complementary: '互补色',
  split: '分离补色',
  triadic: '三角配色',
  tetradic: '四角配色'
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value);
}

export function normalizeHex(input: string): string | null {
  const raw = String(input || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return '#' + raw.split('').map((char) => char + char).join('').toUpperCase();
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) return '#' + raw.toUpperCase();
  return null;
}

export function hexToRgb(hex: string): RGB {
  const normalized = normalizeHex(hex) || '#000000';
  return {
    r: parseInt(normalized.slice(1, 3), 16),
    g: parseInt(normalized.slice(3, 5), 16),
    b: parseInt(normalized.slice(5, 7), 16)
  };
}

export function rgbToHex(rgb: RGB): string {
  const toHex = (value: number) => clamp(round(value), 0, 255).toString(16).padStart(2, '0');
  return ('#' + toHex(rgb.r) + toHex(rgb.g) + toHex(rgb.b)).toUpperCase();
}

export function rgbToHsl(rgb: RGB): HSL {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb(hsl: HSL): RGB {
  const h = ((hsl.h % 360) + 360) % 360;
  const s = clamp(hsl.s, 0, 100) / 100;
  const l = clamp(hsl.l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function rgbToHsv(rgb: RGB): HSV {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : (delta / max) * 100, v: max * 100 };
}

export function hsvToRgb(hsv: HSV): RGB {
  const h = ((hsv.h % 360) + 360) % 360;
  const s = clamp(hsv.s, 0, 100) / 100;
  const v = clamp(hsv.v, 0, 100) / 100;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function rgbToCmyk(rgb: RGB): CMYK {
  const r = clamp(rgb.r, 0, 255) / 255;
  const g = clamp(rgb.g, 0, 255) / 255;
  const b = clamp(rgb.b, 0, 255) / 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  return {
    c: ((1 - r - k) / (1 - k)) * 100,
    m: ((1 - g - k) / (1 - k)) * 100,
    y: ((1 - b - k) / (1 - k)) * 100,
    k: k * 100
  };
}

export function cmykToRgb(cmyk: CMYK): RGB {
  const c = clamp(cmyk.c, 0, 100) / 100;
  const m = clamp(cmyk.m, 0, 100) / 100;
  const y = clamp(cmyk.y, 0, 100) / 100;
  const k = clamp(cmyk.k, 0, 100) / 100;
  return {
    r: 255 * (1 - c) * (1 - k),
    g: 255 * (1 - m) * (1 - k),
    b: 255 * (1 - y) * (1 - k)
  };
}

function pivotRgb(value: number): number {
  const channel = value / 255;
  return channel > 0.04045 ? Math.pow((channel + 0.055) / 1.055, 2.4) : channel / 12.92;
}

function pivotLab(value: number): number {
  return value > 0.008856 ? Math.cbrt(value) : 7.787 * value + 16 / 116;
}

/** sRGB → CIE Lab（D65）。 */
export function rgbToLab(rgb: RGB): LAB {
  const r = pivotRgb(rgb.r);
  const g = pivotRgb(rgb.g);
  const b = pivotRgb(rgb.b);
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const fx = pivotLab(x);
  const fy = pivotLab(y);
  const fz = pivotLab(z);
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

function inversePivotLab(value: number): number {
  const cube = value * value * value;
  return cube > 0.008856 ? cube : (value - 16 / 116) / 7.787;
}

function inversePivotRgb(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

/** CIE Lab（D65）→ sRGB，用于导入 Adobe ASE 里的 LAB 色板。 */
export function labToRgb(lab: LAB): RGB {
  const fy = (lab.l + 16) / 116;
  const fx = fy + lab.a / 500;
  const fz = fy - lab.b / 200;
  const x = inversePivotLab(fx) * 0.95047;
  const y = inversePivotLab(fy);
  const z = inversePivotLab(fz) * 1.08883;
  const r = inversePivotRgb(x * 3.2406 + y * -1.5372 + z * -0.4986);
  const g = inversePivotRgb(x * -0.9689 + y * 1.8758 + z * 0.0415);
  const b = inversePivotRgb(x * 0.0557 + y * -0.204 + z * 1.057);
  return { r: clamp(r * 255, 0, 255), g: clamp(g * 255, 0, 255), b: clamp(b * 255, 0, 255) };
}

/** sRGB → OKLCH（Oklab 近似公式，CSS Color 4 参考实现）。 */
export function rgbToOklch(rgb: RGB): OKLCH {
  const r = pivotRgb(rgb.r);
  const g = pivotRgb(rgb.g);
  const b = pivotRgb(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const axisA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const axisB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const chroma = Math.sqrt(axisA * axisA + axisB * axisB);
  let hue = (Math.atan2(axisB, axisA) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  return { l: lightness * 100, c: chroma, h: hue };
}

export function formatOklch(oklch: OKLCH): string {
  return 'oklch(' + oklch.l.toFixed(1) + '% ' + oklch.c.toFixed(3) + ' ' + oklch.h.toFixed(1) + ')';
}

/**
 * 色觉缺陷模拟矩阵（Machado et al. 2009，severity 1.0），作用在线性 sRGB 上。
 * 行和都约等于 1，因此灰色在模拟后仍然是灰色。
 */
const COLOR_BLINDNESS_MATRICES: Record<Exclude<ColorBlindness, 'normal'>, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998]
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881]
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039]
  ]
};

/** 对单个颜色做色盲模拟；normal 原样返回。 */
export function simulateColorBlindness(rgb: RGB, type: ColorBlindness = 'normal'): RGB {
  if (type === 'normal') return { r: rgb.r, g: rgb.g, b: rgb.b };
  const matrix = COLOR_BLINDNESS_MATRICES[type];
  if (!matrix) return { r: rgb.r, g: rgb.g, b: rgb.b };
  const linear = [pivotRgb(rgb.r), pivotRgb(rgb.g), pivotRgb(rgb.b)];
  const converted = matrix.map((row) =>
    clamp(row[0] * linear[0] + row[1] * linear[1] + row[2] * linear[2], 0, 1)
  );
  return {
    r: clamp(inversePivotRgb(converted[0]) * 255, 0, 255),
    g: clamp(inversePivotRgb(converted[1]) * 255, 0, 255),
    b: clamp(inversePivotRgb(converted[2]) * 255, 0, 255)
  };
}

export function parseColor(input: string): RGB | null {
  const text = String(input || '').trim();
  if (!text) return null;
  const hex = normalizeHex(text);
  if (hex) return hexToRgb(hex);
  const rgbMatch = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text);
  if (rgbMatch) {
    return { r: Number(rgbMatch[1]), g: Number(rgbMatch[2]), b: Number(rgbMatch[3]) };
  }
  const hslMatch = /^hsla?\(\s*([\d.]+)[,\s]+([\d.]+)%?[,\s]+([\d.]+)%?/i.exec(text);
  if (hslMatch) {
    return hslToRgb({ h: Number(hslMatch[1]), s: Number(hslMatch[2]), l: Number(hslMatch[3]) });
  }
  const hsvMatch = /^hsv?a?\(\s*([\d.]+)[,\s]+([\d.]+)%?[,\s]+([\d.]+)%?/i.exec(text);
  if (hsvMatch) {
    return hsvToRgb({ h: Number(hsvMatch[1]), s: Number(hsvMatch[2]), v: Number(hsvMatch[3]) });
  }
  return null;
}

export function relativeLuminance(rgb: RGB): number {
  const r = pivotRgb(rgb.r);
  const g = pivotRgb(rgb.g);
  const b = pivotRgb(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: RGB, second: RGB): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  const light = Math.max(a, b);
  const dark = Math.min(a, b);
  return (light + 0.05) / (dark + 0.05);
}

export function wcagLevel(ratio: number): 'AAA' | 'AA' | 'AA Large' | 'Fail' {
  if (ratio >= 7) return 'AAA';
  if (ratio >= 4.5) return 'AA';
  if (ratio >= 3) return 'AA Large';
  return 'Fail';
}

/** 深色/浅色文字里更清楚的那个。 */
export function readableInk(background: string): '#FFFFFF' | '#101828' {
  const rgb = hexToRgb(background);
  return contrastRatio(rgb, { r: 255, g: 255, b: 255 }) >=
    contrastRatio(rgb, { r: 16, g: 24, b: 40 })
    ? '#FFFFFF'
    : '#101828';
}

function hueOffsets(scheme: HarmonyScheme): number[] {
  switch (scheme) {
    case 'complementary':
      return [0, 180];
    case 'split':
      return [0, 150, 210];
    case 'triadic':
      return [0, 120, 240];
    case 'tetradic':
      return [0, 90, 180, 270];
    case 'analogous':
      return [-30, 0, 30];
    case 'mono':
    default:
      return [0];
  }
}

/** 生成一组协调色；数量比固定偏移多时，用明度/饱和度分层补齐。 */
export function harmony(baseHex: string, scheme: HarmonyScheme, count = 5): string[] {
  const base = rgbToHsl(hexToRgb(baseHex));
  const amount = clamp(round(count), 2, 10);
  if (scheme === 'mono') {
    return Array.from({ length: amount }, (_, index) => {
      const t = amount === 1 ? 0.5 : index / (amount - 1);
      return rgbToHex(
        hslToRgb({
          h: base.h,
          s: clamp(base.s * (0.7 + t * 0.3), 0, 100),
          l: 88 - t * 70
        })
      );
    });
  }
  const offsets = hueOffsets(scheme);
  return Array.from({ length: amount }, (_, index) => {
    const offset = offsets[index % offsets.length];
    const layer = Math.floor(index / offsets.length);
    return rgbToHex(
      hslToRgb({
        h: base.h + offset,
        s: clamp(base.s + layer * 4, 18, 100),
        l: clamp(base.l + (layer === 0 ? 0 : layer % 2 === 0 ? 10 : -10), 18, 88)
      })
    );
  });
}

export function gradient(
  startHex: string,
  endHex: string,
  steps = 7,
  space: GradientSpace = 'rgb'
): string[] {
  const amount = clamp(round(steps), 2, 24);
  const startRgb = hexToRgb(startHex);
  const endRgb = hexToRgb(endHex);
  if (space === 'hsl') {
    const start = rgbToHsl(startRgb);
    const end = rgbToHsl(endRgb);
    const delta = ((end.h - start.h + 540) % 360) - 180;
    return Array.from({ length: amount }, (_, index) => {
      const t = index / (amount - 1);
      return rgbToHex(
        hslToRgb({
          h: start.h + delta * t,
          s: start.s + (end.s - start.s) * t,
          l: start.l + (end.l - start.l) * t
        })
      );
    });
  }
  return Array.from({ length: amount }, (_, index) => {
    const t = index / (amount - 1);
    return rgbToHex({
      r: startRgb.r + (endRgb.r - startRgb.r) * t,
      g: startRgb.g + (endRgb.g - startRgb.g) * t,
      b: startRgb.b + (endRgb.b - startRgb.b) * t
    });
  });
}

export function formatRgb(rgb: RGB): string {
  return '(' + round(rgb.r) + ', ' + round(rgb.g) + ', ' + round(rgb.b) + ')';
}

export function formatHsl(hsl: HSL): string {
  return round(hsl.h) + ', ' + round(hsl.s) + '%, ' + round(hsl.l) + '%';
}

export function formatHsv(hsv: HSV): string {
  return round(hsv.h) + ', ' + round(hsv.s) + '%, ' + round(hsv.v) + '%';
}

export function formatCmyk(cmyk: CMYK): string {
  return (
    round(cmyk.c) + ', ' + round(cmyk.m) + ', ' + round(cmyk.y) + ', ' + round(cmyk.k) + '%'
  );
}

export function formatLab(lab: LAB): string {
  return round(lab.l) + ', ' + round(lab.a) + ', ' + round(lab.b);
}
