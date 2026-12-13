import { describe, expect, it } from 'vitest';
import {
  exportAse,
  exportCss,
  exportGpl,
  exportJson,
  exportTailwind,
  extractHexes,
  parseAse,
  parseColorFile,
  parseCss,
  parseGpl,
  parseJson,
  parseText
} from './colorFormats';

const palette = { name: '品牌色', colors: ['#22637A', '#D94F7D', '#F2D06B'] };

describe('colorFormats', () => {
  it('ASE 导出后可再导入，保留色板名与颜色', () => {
    const buffer = exportAse([palette, { name: '第二组', colors: ['#000000', '#FFFFFF'] }]);
    const header = new TextDecoder().decode(buffer.slice(0, 4));
    expect(header).toBe('ASEF');
    const result = parseAse(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
    );
    expect(result.palettes.map((item) => item.name)).toEqual(['品牌色', '第二组']);
    expect(result.palettes[0].colors).toEqual(palette.colors);
    expect(result.warnings).toEqual([]);
  });

  it('GPL 往返与 GIMP 文本解析', () => {
    const text = exportGpl(palette);
    expect(text).toContain('GIMP Palette');
    expect(text).toContain('Name: 品牌色');
    const parsed = parseGpl(text);
    expect(parsed.palettes[0].name).toBe('品牌色');
    expect(parsed.palettes[0].colors).toEqual(palette.colors);
  });

  it('JSON / CSS / 纯文本 / Coolors 链接都能识别', () => {
    const json = parseJson(exportJson([palette]));
    expect(json.palettes[0].colors).toEqual(palette.colors);

    const css = parseCss(exportCss(palette));
    expect(css.palettes[0].colors).toEqual(palette.colors);

    const text = parseText('从网站抄下来的：\n#22637A\n#D94F7D\n#F2D06B');
    expect(text.palettes[0].colors).toHaveLength(3);

    expect(extractHexes('https://coolors.co/22637a-d94f7d-f2d06b')).toEqual(palette.colors);

    const coolors = parseColorFile(new TextEncoder().encode('22637a,d94f7d,f2d06b').buffer, 'coolors.txt');
    expect(coolors.palettes[0].colors).toEqual(palette.colors);
  });

  it('parseColorFile 根据扩展名识别 ASE / GPL / JSON', () => {
    const ase = exportAse([palette]);
    const aseResult = parseColorFile(
      ase.buffer.slice(ase.byteOffset, ase.byteOffset + ase.byteLength) as ArrayBuffer,
      'brand.ase'
    );
    expect(aseResult.palettes[0].name).toBe('品牌色');

    const gpl = parseColorFile(new TextEncoder().encode(exportGpl(palette)).buffer, 'brand.gpl');
    expect(gpl.palettes[0].colors).toHaveLength(3);

    const json = parseColorFile(new TextEncoder().encode(exportJson([palette])).buffer, 'brand.json');
    expect(json.palettes[0].name).toBe('品牌色');
  });

  it('导出 Tailwind 配置片段，保留色板名与色阶键', () => {
    const snippet = exportTailwind([
      palette,
      { name: '品牌色', colors: ['#000000'] },
      { name: 'Brand Colors', colors: ['#FFFFFF'] }
    ]);
    expect(snippet).toContain('/** @type {import(\'tailwindcss\').Config} */');
    expect(snippet).toContain("'品牌色': {");
    expect(snippet).toContain("1: '#22637A',");
    expect(snippet).toContain("'品牌色-2': {");
    expect(snippet).toContain("'brand-colors': {");
    expect(snippet.trimEnd().endsWith('};')).toBe(true);
  });
});
