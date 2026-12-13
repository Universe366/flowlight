/** 取色卡的本地数据模型：收藏色板 / 最近颜色 / 安全随机扰动。 */
import {
  hexToRgb,
  hslToRgb,
  normalizeHex,
  rgbToHex,
  rgbToHsl
} from '../../../../../shared/color';

export interface SavedPalette {
  id: string;
  name: string;
  colors: string[];
  createdAt: number;
}

export interface WorkingColor {
  id: string;
  color: string;
  locked: boolean;
}

export const SAVED_STORAGE_KEY = 'color-card-palettes';
export const RECENT_STORAGE_KEY = 'color-card-recent';
export const MAX_RECENT = 24;
export const MAX_SAVED = 60;
export const MAX_PALETTE_COLORS = 12;
export const MAX_WORKING = 12;

const randomBuffer = new Uint32Array(1);

/** 安全随机数 [0, 1)；不使用 Math.random。 */
export function secureRandom(): number {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') return 0.5;
  crypto.getRandomValues(randomBuffer);
  return randomBuffer[0] / 0x100000000;
}

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'cc-' + Date.now().toString(36) + '-' + Math.floor(secureRandom() * 1e9).toString(36);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 以 HSL 小幅扰动一个颜色，用于工作色板的随机生成。 */
export function jitterColor(hex: string): string {
  const hsl = rgbToHsl(hexToRgb(hex));
  const hue = hsl.h + (secureRandom() * 2 - 1) * 16;
  const saturation = clamp(hsl.s + (secureRandom() * 2 - 1) * 16, 12, 96);
  const lightness = clamp(hsl.l + (secureRandom() * 2 - 1) * 12, 12, 92);
  return rgbToHex(hslToRgb({ h: hue, s: saturation, l: lightness }));
}

export function makeWorkingColor(color: string): WorkingColor {
  return { id: newId(), color: normalizeHex(color) || '#000000', locked: false };
}

export function loadRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? normalizeHex(item) : null))
      .filter((item): item is string => Boolean(item))
      .filter((color, index, list) => list.indexOf(color) === index)
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function saveRecentColors(colors: string[]): void {
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(colors.slice(0, MAX_RECENT)));
  } catch {
    // localStorage 满了不影响当前页面使用
  }
}

export function pushRecentColor(colors: string[], color: string): string[] {
  const hex = normalizeHex(color);
  if (!hex) return colors;
  return [hex, ...colors.filter((item) => item !== hex)].slice(0, MAX_RECENT);
}

export function loadSavedPalettes(): SavedPalette[] {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedPalette => {
        const record = item as Partial<SavedPalette> | null;
        return Boolean(
          record &&
            typeof record.id === 'string' &&
            typeof record.name === 'string' &&
            Array.isArray(record.colors)
        );
      })
      .map((item) => ({
        ...item,
        colors: item.colors
          .map((color) => normalizeHex(color))
          .filter((color): color is string => Boolean(color))
          .slice(0, MAX_PALETTE_COLORS)
      }))
      .filter((item) => item.colors.length > 0)
      .slice(0, MAX_SAVED);
  } catch {
    return [];
  }
}

export function saveSavedPalettes(palettes: SavedPalette[]): void {
  try {
    localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(palettes.slice(0, MAX_SAVED)));
  } catch {
    // localStorage 满了也不影响当前页面使用
  }
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return items;
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
