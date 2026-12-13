/** 取色卡的导入/导出格式：ASE / GPL / CSS / JSON / 纯 HEX。纯函数，方便单测。 */
import {
  cmykToRgb,
  hexToRgb,
  labToRgb,
  normalizeHex,
  rgbToCmyk,
  rgbToHex,
  type RGB
} from './color';

export interface NamedPalette {
  name: string;
  colors: string[];
}

export interface ImportResult {
  palettes: NamedPalette[];
  warnings: string[];
}

const textEncoder = new TextEncoder();

function cleanName(value: unknown, fallback: string): string {
  const name = String(value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  return name || fallback;
}

function uniqueColors(colors: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const color of colors) {
    const hex = normalizeHex(color);
    if (!hex || seen.has(hex)) continue;
    seen.add(hex);
    result.push(hex);
    if (result.length >= 64) break;
  }
  return result;
}

export function normalizePalettes(raw: unknown, fallbackName = '导入的色板'): NamedPalette[] {
  const palettes: NamedPalette[] = [];
  const push = (name: unknown, colors: unknown) => {
    if (!Array.isArray(colors)) return;
    const values = colors
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const record = item as Record<string, unknown>;
          return String(record.hex || record.color || record.value || '');
        }
        return '';
      })
      .filter(Boolean);
    const cleaned = uniqueColors(values);
    if (cleaned.length) palettes.push({ name: cleanName(name, fallbackName), colors: cleaned });
  };

  if (Array.isArray(raw)) {
    const strings = raw.filter((item): item is string => typeof item === 'string');
    if (strings.length === raw.length) {
      push(fallbackName, strings);
    } else {
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        if (Array.isArray(record.palettes)) {
          for (const child of record.palettes) {
            if (child && typeof child === 'object') {
              const palette = child as Record<string, unknown>;
              push(palette.name, palette.colors);
            }
          }
        } else {
          push(record.name, record.colors);
        }
      }
    }
    return palettes;
  }

  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>;
    if (Array.isArray(record.palettes)) {
      for (const item of record.palettes) {
        if (item && typeof item === 'object') {
          const palette = item as Record<string, unknown>;
          push(palette.name, palette.colors);
        }
      }
      return palettes;
    }
    if (Array.isArray(record.colors)) {
      push(record.name, record.colors);
      return palettes;
    }
    for (const [name, value] of Object.entries(record)) {
      if (Array.isArray(value)) push(name, value);
    }
  }
  return palettes;
}

/* ---------------- GPL（GIMP / Inkscape） ---------------- */

export function parseGpl(text: string): ImportResult {
  const palettes: NamedPalette[] = [];
  let name = 'GIMP 色板';
  let colors: string[] = [];
  const flush = () => {
    const cleaned = uniqueColors(colors);
    if (cleaned.length) palettes.push({ name: cleanName(name, 'GIMP 色板'), colors: cleaned });
    colors = [];
    name = 'GIMP 色板';
  };
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^GIMP Palette$/i.test(trimmed)) {
      flush();
      continue;
    }
    const named = /^Name:\s*(.+)$/i.exec(trimmed);
    if (named) {
      name = named[1];
      continue;
    }
    if (!trimmed || trimmed.startsWith('#') || /^Columns:/i.test(trimmed)) continue;
    const match = /^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s+(.*))?$/.exec(trimmed);
    if (!match) continue;
    const rgb: RGB = { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) };
    colors.push(rgbToHex(rgb));
  }
  flush();
  return { palettes, warnings: palettes.length ? [] : ['没有在 GPL 文件里找到颜色'] };
}

export function exportGpl(palette: NamedPalette): string {
  const lines = ['GIMP Palette', 'Name: ' + palette.name, 'Columns: 8', '#'];
  palette.colors.forEach((color, index) => {
    const rgb = hexToRgb(color);
    const name = palette.name + ' ' + (index + 1);
    lines.push(
      String(Math.round(rgb.r)).padStart(3, ' ') +
        ' ' +
        String(Math.round(rgb.g)).padStart(3, ' ') +
        ' ' +
        String(Math.round(rgb.b)).padStart(3, ' ') +
        '\t' +
        name
    );
  });
  return lines.join('\n') + '\n';
}

/* ---------------- ASE（Adobe Swatch Exchange） ---------------- */

function decodeUtf16BE(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    const code = (bytes[index] << 8) | bytes[index + 1];
    if (code === 0) break;
    result += String.fromCharCode(code);
  }
  return result;
}

function encodeUtf16BE(text: string): number[] {
  const bytes: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    bytes.push((code >> 8) & 0xff, code & 0xff);
  }
  bytes.push(0, 0);
  return bytes;
}

class BinaryReader {
  private offset = 0;
  constructor(private readonly view: DataView) {}
  get position(): number {
    return this.offset;
  }
  remaining(end: number): number {
    return end - this.offset;
  }
  u16(): number {
    if (this.offset + 2 > this.view.byteLength) throw new Error('ASE 文件被截断');
    const value = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return value;
  }
  u32(): number {
    if (this.offset + 4 > this.view.byteLength) throw new Error('ASE 文件被截断');
    const value = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return value;
  }
  f32(): number {
    if (this.offset + 4 > this.view.byteLength) throw new Error('ASE 文件被截断');
    const value = this.view.getFloat32(this.offset, false);
    this.offset += 4;
    return value;
  }
  bytes(length: number): Uint8Array {
    if (this.offset + length > this.view.byteLength) throw new Error('ASE 文件被截断');
    const result = new Uint8Array(this.view.buffer, this.view.byteOffset + this.offset, length);
    this.offset += length;
    return result;
  }
  skip(length: number): void {
    this.offset = Math.min(this.view.byteLength, this.offset + Math.max(0, length));
  }
}

function readAseName(reader: BinaryReader): string {
  const length = reader.u16();
  if (!length) return '';
  return decodeUtf16BE(reader.bytes(length * 2));
}

export function parseAse(buffer: ArrayBuffer): ImportResult {
  const view = new DataView(buffer);
  if (view.byteLength < 12) throw new Error('ASE 文件太短');
  const signature = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3)
  );
  if (signature !== 'ASEF') throw new Error('不是 Adobe ASE 文件');
  const reader = new BinaryReader(view);
  reader.skip(4);
  reader.u16();
  reader.u16();
  const blockCount = reader.u32();
  const palettes: NamedPalette[] = [];
  let groupName = '';
  let groupColors: string[] = [];
  const ungrouped: string[] = [];
  const flushGroup = () => {
    const cleaned = uniqueColors(groupColors);
    if (cleaned.length) palettes.push({ name: cleanName(groupName, 'ASE 色板'), colors: cleaned });
    groupName = '';
    groupColors = [];
  };

  for (let block = 0; block < blockCount; block += 1) {
    const type = reader.u16();
    const length = reader.u32();
    const bodyStart = reader.position;
    const bodyEnd = bodyStart + length;
    try {
      if (type === 0xc001) {
        flushGroup();
        groupName = readAseName(reader);
        groupColors = [];
      } else if (type === 0xc002) {
        flushGroup();
      } else if (type === 0x0001) {
        readAseName(reader);
        const model = String.fromCharCode(...reader.bytes(4));
        let rgb: RGB | null = null;
        if (model === 'RGB ') {
          rgb = { r: reader.f32() * 255, g: reader.f32() * 255, b: reader.f32() * 255 };
        } else if (model === 'CMYK') {
          rgb = cmykToRgb({
            c: reader.f32() * 100,
            m: reader.f32() * 100,
            y: reader.f32() * 100,
            k: reader.f32() * 100
          });
        } else if (model === 'LAB ') {
          rgb = labToRgb({ l: reader.f32() * 100, a: reader.f32(), b: reader.f32() });
        } else if (model === 'Gray') {
          const gray = reader.f32() * 255;
          rgb = { r: gray, g: gray, b: gray };
        }
        reader.u16();
        if (rgb) {
          const color = rgbToHex(rgb);
          if (groupName) groupColors.push(color);
          else ungrouped.push(color);
        }
      }
    } catch {
      // 单个块坏掉不阻断其余色板
    }
    reader.skip(bodyEnd - reader.position);
  }
  flushGroup();
  const cleanUngrouped = uniqueColors(ungrouped);
  if (cleanUngrouped.length) palettes.unshift({ name: 'ASE 未分组', colors: cleanUngrouped });
  return {
    palettes,
    warnings: palettes.length ? [] : ['ASE 文件里没有可识别的 RGB/CMYK/LAB 色板']
  };
}

class BinaryWriter {
  private readonly bytes: number[] = [];
  u8(value: number): void {
    this.bytes.push(value & 0xff);
  }
  u16(value: number): void {
    this.bytes.push((value >> 8) & 0xff, value & 0xff);
  }
  u32(value: number): void {
    this.bytes.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
  }
  f32(value: number): void {
    const buffer = new ArrayBuffer(4);
    new DataView(buffer).setFloat32(0, value, false);
    for (const byte of new Uint8Array(buffer)) this.bytes.push(byte);
  }
  raw(values: number[] | Uint8Array): void {
    for (const value of values) this.bytes.push(value);
  }
  patchU32(offset: number, value: number): void {
    this.bytes[offset] = (value >>> 24) & 0xff;
    this.bytes[offset + 1] = (value >>> 16) & 0xff;
    this.bytes[offset + 2] = (value >>> 8) & 0xff;
    this.bytes[offset + 3] = value & 0xff;
  }
  toUint8Array(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

function writeAseName(writer: BinaryWriter, name: string): void {
  const units = encodeUtf16BE(name);
  writer.u16(units.length / 2);
  writer.raw(units);
}

function writeAseColor(writer: BinaryWriter, name: string, color: string): void {
  const rgb = hexToRgb(color);
  const start = writerLengthStart(writer, 0x0001);
  writeAseName(writer, name);
  writer.raw(textEncoder.encode('RGB '));
  writer.f32(rgb.r / 255);
  writer.f32(rgb.g / 255);
  writer.f32(rgb.b / 255);
  writer.u16(2);
  writerLengthFinish(writer, start);
}

function writerLengthStart(writer: BinaryWriter, type: number): number {
  writer.u16(type);
  writer.u32(0);
  return writer.toUint8Array().length - 4;
}

function writerLengthFinish(writer: BinaryWriter, lengthOffset: number): void {
  const total = writer.toUint8Array().length;
  writer.patchU32(lengthOffset, total - lengthOffset - 4);
}

export function exportAse(palettes: NamedPalette[]): Uint8Array {
  const writer = new BinaryWriter();
  writer.raw(textEncoder.encode('ASEF'));
  writer.u16(1);
  writer.u16(0);
  const blocks = palettes.reduce((sum, palette) => sum + 2 + palette.colors.length, 0);
  writer.u32(blocks);
  for (const palette of palettes) {
    let start = writerLengthStart(writer, 0xc001);
    writeAseName(writer, palette.name);
    writerLengthFinish(writer, start);
    palette.colors.forEach((color, index) => {
      writeAseColor(writer, palette.name + ' ' + (index + 1), color);
    });
    start = writerLengthStart(writer, 0xc002);
    writerLengthFinish(writer, start);
  }
  return writer.toUint8Array();
}

/* ---------------- CSS / JSON / 纯文本 ---------------- */

function paletteSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'palette'
  );
}

export function exportCss(palette: NamedPalette): string {
  const slug = paletteSlug(palette.name);
  const lines = [':root {', '  /* ' + palette.name + ' */'];
  palette.colors.forEach((color, index) => {
    lines.push('  --' + slug + '-' + (index + 1) + ': ' + color + ';');
  });
  lines.push('}');
  return lines.join('\n') + '\n';
}

/** 导出 Tailwind 配置片段：每组色板一个颜色对象，键为 1..N。 */
export function exportTailwind(palettes: NamedPalette[]): string {
  const used = new Map<string, number>();
  const lines = [
    '/** @type {import(\'tailwindcss\').Config} */',
    'module.exports = {',
    '  theme: {',
    '    extend: {',
    '      colors: {'
  ];
  for (const palette of palettes) {
    const slug = paletteSlug(palette.name);
    const seen = (used.get(slug) || 0) + 1;
    used.set(slug, seen);
    const key = seen === 1 ? slug : slug + '-' + seen;
    lines.push("        '" + key + "': {");
    palette.colors.forEach((color, index) => {
      lines.push('          ' + (index + 1) + ": '" + color + "',");
    });
    lines.push('        },');
  }
  lines.push('      }', '    }', '  }', '};');
  return lines.join('\n') + '\n';
}

export function exportJson(palettes: NamedPalette[]): string {
  return (
    JSON.stringify(
      palettes.map((palette) => ({ name: palette.name, colors: palette.colors })),
      null,
      2
    ) + '\n'
  );
}

export function exportText(palette: NamedPalette): string {
  return palette.colors.join('\n') + '\n';
}

export function extractHexes(text: string): string[] {
  const withHash = text.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) || [];
  const source = withHash.length ? withHash : text.match(/\b[0-9a-fA-F]{6}\b/g) || [];
  return uniqueColors(source);
}

export function parseText(text: string, name = '导入的色板'): ImportResult {
  const colors = extractHexes(text);
  return {
    palettes: colors.length ? [{ name, colors }] : [],
    warnings: colors.length ? [] : ['没有找到 HEX 颜色值']
  };
}

export function parseCss(text: string, name = 'CSS 色板'): ImportResult {
  const variables = [...text.matchAll(/--([\w-]+)\s*:\s*(#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3}))\b/g)];
  const colors = variables.length
    ? variables.map((match) => match[2])
    : extractHexes(text);
  const cleaned = uniqueColors(colors);
  return {
    palettes: cleaned.length ? [{ name, colors: cleaned }] : [],
    warnings: cleaned.length ? [] : ['CSS 里没有找到颜色变量']
  };
}

export function parseJson(text: string): ImportResult {
  try {
    const parsed: unknown = JSON.parse(text);
    const palettes = normalizePalettes(parsed);
    return {
      palettes,
      warnings: palettes.length ? [] : ['JSON 里没有找到色板']
    };
  } catch {
    return { palettes: [], warnings: ['JSON 解析失败'] };
  }
}

function decodeText(buffer: ArrayBuffer): string {
  return new TextDecoder('utf-8').decode(new Uint8Array(buffer)).replace(/^\uFEFF/, '');
}

function isAseBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 4) return false;
  const bytes = new Uint8Array(buffer, 0, 4);
  return bytes[0] === 0x41 && bytes[1] === 0x53 && bytes[2] === 0x45 && bytes[3] === 0x46;
}

/** 按内容和扩展名自动识别格式。 */
export function parseColorFile(buffer: ArrayBuffer, fileName = ''): ImportResult {
  const lower = fileName.toLowerCase();
  if (isAseBuffer(buffer) || lower.endsWith('.ase')) return parseAse(buffer);
  const text = decodeText(buffer).trim();
  if (!text) return { palettes: [], warnings: ['文件是空的'] };
  if (/^GIMP Palette/i.test(text) || lower.endsWith('.gpl')) return parseGpl(text);
  if (lower.endsWith('.css') || /^:root\b|--[\w-]+\s*:/m.test(text)) return parseCss(text);
  if (lower.endsWith('.json') || text.startsWith('{') || text.startsWith('[')) {
    const result = parseJson(text);
    if (result.palettes.length) return result;
  }
  return parseText(text);
}

export function colorFileExtension(kind: 'ase' | 'gpl' | 'css' | 'json' | 'txt'): string {
  return '.' + kind;
}

export function mimeOfKind(kind: 'ase' | 'gpl' | 'css' | 'json' | 'txt'): string {
  if (kind === 'ase') return 'application/octet-stream';
  if (kind === 'gpl' || kind === 'txt') return 'text/plain;charset=utf-8';
  if (kind === 'css') return 'text/css;charset=utf-8';
  return 'application/json;charset=utf-8';
}

/** ASE 里的 CMYK 色板导出成 RGB 时保持稳定。 */
export function paletteToCmyk(palette: NamedPalette): string {
  return palette.colors
    .map((color) => {
      const cmyk = rgbToCmyk(hexToRgb(color));
      return (
        palette.name +
        ' cmyk(' +
        Math.round(cmyk.c) +
        ', ' +
        Math.round(cmyk.m) +
        ', ' +
        Math.round(cmyk.y) +
        ', ' +
        Math.round(cmyk.k) +
        '%)'
      );
    })
    .join('\n');
}
