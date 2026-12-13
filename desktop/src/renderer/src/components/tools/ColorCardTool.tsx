import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Contrast,
  Copy,
  Download,
  Image as ImageIcon,
  Palette,
  Pipette,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Upload
} from 'lucide-react';
import {
  contrastRatio,
  formatCmyk,
  formatHsl,
  formatHsv,
  formatLab,
  formatOklch,
  formatRgb,
  gradient,
  harmony,
  hexToRgb,
  hslToRgb,
  normalizeHex,
  readableInk,
  rgbToCmyk,
  rgbToHex,
  rgbToHsl,
  rgbToHsv,
  rgbToLab,
  rgbToOklch,
  wcagLevel,
  type ColorBlindness,
  type GradientSpace,
  type HarmonyScheme
} from '../../../../shared/color';
import {
  exportAse,
  exportCss,
  exportGpl,
  exportJson,
  exportTailwind,
  exportText,
  mimeOfKind,
  parseColorFile,
  type ImportResult
} from '../../../../shared/colorFormats';
import { AdjustPanel } from './color-card/AdjustPanel';
import { RecentColors } from './color-card/RecentColors';
import { SavedPalettes } from './color-card/SavedPalettes';
import { WorkingPalette } from './color-card/WorkingPalette';
import {
  MAX_PALETTE_COLORS,
  MAX_SAVED,
  MAX_WORKING,
  jitterColor,
  loadRecentColors,
  loadSavedPalettes,
  makeWorkingColor,
  moveItem,
  newId,
  pushRecentColor,
  saveRecentColors,
  saveSavedPalettes,
  type SavedPalette,
  type WorkingColor
} from './color-card/model';
import './color-card.css';

type ExportKind = 'ase' | 'gpl' | 'css' | 'json' | 'txt' | 'tailwind';

interface EyeDropperResult {
  sRGBHex: string;
}

interface EyeDropperApi {
  open: () => Promise<EyeDropperResult>;
}

interface EyeDropperConstructor {
  new (): EyeDropperApi;
}

const PRESETS: Array<{ name: string; colors: string[] }> = [
  { name: '海雾', colors: ['#22637A', '#3E8E9E', '#8AC6DA', '#D7EEF3', '#F2FAFC'] },
  { name: '暮色', colors: ['#2B2D42', '#8D99AE', '#EDF2F4', '#EF233C', '#D90429'] },
  { name: '麦田', colors: ['#7C5C2E', '#C9A227', '#F2D06B', '#FFF3C4', '#3F3A2F'] },
  { name: '森林', colors: ['#1F3D2B', '#2F7D5A', '#5CAF7C', '#B7E0C4', '#F0F7F2'] },
  { name: '莓果', colors: ['#4A1F35', '#9C3D63', '#D96C91', '#F3B6C8', '#FFF0F5'] },
  { name: '霓虹', colors: ['#0B1020', '#5B7CFA', '#38D9C0', '#F9E547', '#FF6B9A'] },
  { name: '纸张', colors: ['#F6F5F1', '#E7E4DC', '#B9B2A4', '#6F6A60', '#1B1C19'] },
  { name: '陶土', colors: ['#5C3A2E', '#A45A42', '#D08A6E', '#EEBFA8', '#FAE9DF'] }
];

const TAILWIND_SWATCHES = [
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#EAB308',
  '#84CC16',
  '#22C55E',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#0EA5E9',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#D946EF',
  '#EC4899',
  '#F43F5E',
  '#64748B'
];

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const done = document.execCommand('copy');
      document.body.removeChild(area);
      return done;
    } catch {
      return false;
    }
  }
}

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function dominantColors(imageData: ImageData): string[] {
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>();
  const data = imageData.data;
  for (let index = 0; index < data.length; index += 4 * 6) {
    const alpha = data[index + 3];
    if (alpha < 120) continue;
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.count += 1;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }
  return [...buckets.values()]
    .sort((left, right) => right.count - left.count)
    .slice(0, 24)
    .filter((bucket) => {
      const average = { r: bucket.r / bucket.count, g: bucket.g / bucket.count, b: bucket.b / bucket.count };
      return Math.max(average.r, average.g, average.b) - Math.min(average.r, average.g, average.b) > 6;
    })
    .slice(0, 6)
    .map((bucket) =>
      rgbToHex({
        r: bucket.r / bucket.count,
        g: bucket.g / bucket.count,
        b: bucket.b / bucket.count
      })
    );
}

export function ColorCardTool() {
  const [base, setBase] = useState('#22637A');
  const [hexDraft, setHexDraft] = useState('#22637A');
  const [scheme, setScheme] = useState<HarmonyScheme>('analogous');
  const [count, setCount] = useState(5);
  const [workspace, setWorkspace] = useState<WorkingColor[]>(() =>
    harmony('#22637A', 'analogous', 5).map(makeWorkingColor)
  );
  const [recent, setRecent] = useState<string[]>(loadRecentColors);
  const [simulation, setSimulation] = useState<ColorBlindness>('normal');
  const [gradStart, setGradStart] = useState('#22637A');
  const [gradEnd, setGradEnd] = useState('#D94F7D');
  const [steps, setSteps] = useState(7);
  const [space, setSpace] = useState<GradientSpace>('rgb');
  const [fg, setFg] = useState('#22637A');
  const [bg, setBg] = useState('#F6F5F1');
  const [imageUrl, setImageUrl] = useState('');
  const [imagePalette, setImagePalette] = useState<string[]>([]);
  const [sample, setSample] = useState<{ x: number; y: number; color: string } | null>(null);
  const [palettes, setPalettes] = useState<SavedPalette[]>(loadSavedPalettes);
  const [paletteName, setPaletteName] = useState('');
  const [exportKind, setExportKind] = useState<ExportKind>('ase');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [importNote, setImportNote] = useState('');
  const [copied, setCopied] = useState('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const copyTimer = useRef<number | null>(null);

  const rgb = hexToRgb(base);
  const hsl = rgbToHsl(rgb);
  const hsv = rgbToHsv(rgb);
  const cmyk = rgbToCmyk(rgb);
  const lab = rgbToLab(rgb);
  const oklch = rgbToOklch(rgb);
  const scaleColors = useMemo(
    () =>
      Array.from({ length: 10 }, (_, index) =>
        rgbToHex(
          hslToRgb({
            h: hsl.h,
            s: Math.min(100, Math.max(0, hsl.s * (0.55 + index * 0.05))),
            l: 96 - index * 7.4
          })
        )
      ),
    [hsl.h, hsl.s]
  );
  const gradientColors = useMemo(
    () => gradient(gradStart, gradEnd, steps, space),
    [gradEnd, gradStart, space, steps]
  );
  const ratio = contrastRatio(hexToRgb(fg), hexToRgb(bg));
  const level = wcagLevel(ratio);

  useEffect(() => {
    saveRecentColors(recent);
  }, [recent]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const flash = (text: string) => {
    setCopied(text);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(''), 1600);
  };

  const copy = async (value: string, label = '已复制') => {
    const done = await copyText(value);
    flash(done ? label : '复制失败，请手动选中');
  };

  const remember = (hex: string) => {
    setRecent((prev) => pushRecentColor(prev, hex));
  };

  const applyBase = (value: string, rememberColor = false) => {
    const hex = normalizeHex(value);
    if (!hex) return;
    setBase(hex);
    setHexDraft(hex);
    if (rememberColor) remember(hex);
  };

  const selectColor = (value: string) => applyBase(value, true);

  const commitHex = () => {
    const hex = normalizeHex(hexDraft);
    if (hex) applyBase(hex, true);
    else setHexDraft(base);
  };

  const pickScreenColor = async () => {
    const Constructor = (window as unknown as { EyeDropper?: EyeDropperConstructor }).EyeDropper;
    if (!Constructor) {
      flash('当前环境不支持屏幕取色，请改用「调整」里的系统取色器');
      return;
    }
    try {
      const result = await new Constructor().open();
      const hex = normalizeHex(result.sRGBHex);
      if (!hex) {
        flash('屏幕取色失败：返回的颜色无法识别');
        return;
      }
      selectColor(hex);
      flash('已从屏幕取色 ' + hex);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        flash('已取消屏幕取色');
      } else {
        flash('屏幕取色失败，请重试或使用系统取色器');
      }
    }
  };

  const persist = (next: SavedPalette[]) => {
    setPalettes(next);
    saveSavedPalettes(next);
  };

  const addPalette = (colors: string[], fallback = '配色') => {
    if (!colors.length) return;
    const name =
      paletteName.trim() ||
      fallback +
        ' ' +
        new Date().toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit'
        });
    const palette: SavedPalette = {
      id: newId(),
      name: name.slice(0, 40),
      colors: colors.slice(0, MAX_PALETTE_COLORS),
      createdAt: Date.now()
    };
    persist([palette, ...palettes].slice(0, MAX_SAVED));
    setPaletteName('');
    flash('已保存到我的色板');
  };

  const addImported = (result: ImportResult) => {
    if (!result.palettes.length) {
      flash(result.warnings[0] || '没有识别到有效色板');
      return false;
    }
    const next: SavedPalette[] = result.palettes.slice(0, 40).map((palette) => ({
      id: newId(),
      name: String(palette.name || '导入色板').slice(0, 40),
      colors: palette.colors.slice(0, MAX_PALETTE_COLORS),
      createdAt: Date.now()
    }));
    persist([...next, ...palettes].slice(0, MAX_SAVED));
    setImportNote(
      '已导入 ' +
        next.length +
        ' 组色板' +
        (result.warnings.length ? '（' + result.warnings[0] + '）' : '')
    );
    flash('已导入 ' + next.length + ' 组色板');
    return true;
  };

  const importFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      addImported(parseColorFile(buffer, file.name));
    } catch {
      flash('导入失败：文件格式无法识别');
    }
  };

  const importPasted = () => {
    if (!pasteText.trim()) {
      flash('先粘贴一段颜色文本');
      return;
    }
    const buffer = new TextEncoder().encode(pasteText).buffer as ArrayBuffer;
    if (addImported(parseColorFile(buffer, 'paste.txt'))) {
      setPasteOpen(false);
      setPasteText('');
    }
  };

  const currentPalettes = (): Array<{ name: string; colors: string[] }> => {
    if (palettes.length) return palettes.map(({ name, colors }) => ({ name, colors }));
    return workspace.length
      ? [{ name: '当前工作色板', colors: workspace.map((item) => item.color) }]
      : [{ name: '当前配色', colors: harmony(base, scheme, count) }];
  };

  const exportAll = () => {
    const list = currentPalettes();
    const extension = exportKind === 'tailwind' ? 'config.js' : exportKind;
    const fileBase = 'shizi-palettes.' + extension;
    if (exportKind === 'ase') {
      const bytes = exportAse(list);
      downloadBlob(
        fileBase,
        new Blob(
          [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
          { type: mimeOfKind('ase') }
        )
      );
    } else if (exportKind === 'gpl') {
      downloadBlob(
        fileBase,
        new Blob([list.map((palette) => exportGpl(palette)).join('\n')], {
          type: mimeOfKind('gpl')
        })
      );
    } else if (exportKind === 'css') {
      downloadBlob(
        fileBase,
        new Blob([list.map((palette) => exportCss(palette)).join('\n')], {
          type: mimeOfKind('css')
        })
      );
    } else if (exportKind === 'tailwind') {
      downloadBlob(
        fileBase,
        new Blob([exportTailwind(list)], { type: 'application/javascript;charset=utf-8' })
      );
    } else if (exportKind === 'txt') {
      downloadBlob(
        fileBase,
        new Blob(
          [list.map((palette) => '# ' + palette.name + '\n' + exportText(palette)).join('\n')],
          { type: mimeOfKind('txt') }
        )
      );
    } else {
      downloadBlob(fileBase, new Blob([exportJson(list)], { type: mimeOfKind('json') }));
    }
    flash('已导出 ' + exportKind.toUpperCase() + '（' + list.length + ' 组）');
  };

  const handleImage = (file: File) => {
    if (!file.type.startsWith('image/')) {
      flash('请选择图片文件');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setImageUrl(String(reader.result || ''));
      setSample(null);
      setImagePalette([]);
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!imageUrl) return;
    const image = new Image();
    image.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const scale = Math.min(1, 960 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context?.drawImage(image, 0, 0, canvas.width, canvas.height);
    };
    image.src = imageUrl;
  }, [imageUrl]);

  const sampleAt = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratioX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const ratioY = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    const x = Math.min(canvas.width - 1, Math.round(ratioX * canvas.width));
    const y = Math.min(canvas.height - 1, Math.round(ratioY * canvas.height));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const data = context?.getImageData(x, y, 1, 1).data;
    if (!data) return;
    const hex = rgbToHex({ r: data[0], g: data[1], b: data[2] });
    setSample({ x: ratioX, y: ratioY, color: hex });
    selectColor(hex);
  };

  const extract = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    const colors = dominantColors(context.getImageData(0, 0, canvas.width, canvas.height));
    setImagePalette(colors);
    if (colors[0]) selectColor(colors[0]);
    flash(colors.length ? '已提取 ' + colors.length + ' 个主色' : '这张图没有明显的主色');
  };

  const randomizeWorking = () => {
    const generated = harmony(base, scheme, count);
    setWorkspace((prev) =>
      generated.map((candidate, index) => {
        const existing = prev[index];
        if (existing?.locked) return existing;
        return {
          id: existing?.id || newId(),
          color: jitterColor(candidate),
          locked: false
        };
      })
    );
    flash('已随机生成未锁定颜色');
  };

  const restoreWorking = () => {
    setWorkspace((prev) =>
      harmony(base, scheme, count).map((candidate, index) => {
        const existing = prev[index];
        return existing?.locked ? existing : makeWorkingColor(candidate);
      })
    );
    flash('已恢复初始候选');
  };

  const addWorkingColor = () => {
    if (workspace.length >= MAX_WORKING) {
      flash('工作色板最多 ' + MAX_WORKING + ' 个颜色');
      return;
    }
    setWorkspace((prev) => [...prev, makeWorkingColor(base)]);
  };

  const toggleWorkingLock = (id: string) => {
    setWorkspace((prev) =>
      prev.map((item) => (item.id === id ? { ...item, locked: !item.locked } : item))
    );
  };

  const removeWorkingColor = (id: string) => {
    setWorkspace((prev) => prev.filter((item) => item.id !== id));
  };

  const reorderWorking = (from: number, to: number) => {
    setWorkspace((prev) => moveItem(prev, from, to));
  };

  const clearWorking = () => {
    setWorkspace([]);
    flash('已清空工作色板');
  };

  const renamePalette = (id: string, name: string) => {
    persist(palettes.map((item) => (item.id === id ? { ...item, name } : item)));
  };

  const deletePalette = (id: string) => {
    persist(palettes.filter((item) => item.id !== id));
  };

  const addColorToPalette = (id: string) => {
    persist(
      palettes.map((item) => {
        if (item.id !== id) return item;
        if (item.colors.length >= MAX_PALETTE_COLORS) {
          flash('每组色板最多 ' + MAX_PALETTE_COLORS + ' 个颜色');
          return item;
        }
        return { ...item, colors: [...item.colors, base] };
      })
    );
  };

  const removeColorFromPalette = (id: string, index: number) => {
    persist(
      palettes.map((item) =>
        item.id === id ? { ...item, colors: item.colors.filter((_, at) => at !== index) } : item
      )
    );
  };

  const reorderPaletteColors = (id: string, from: number, to: number) => {
    persist(
      palettes.map((item) =>
        item.id === id ? { ...item, colors: moveItem(item.colors, from, to) } : item
      )
    );
  };

  const usePaletteGradient = (palette: SavedPalette) => {
    const first = palette.colors[0];
    const last = palette.colors[palette.colors.length - 1];
    if (!first || !last) return;
    setGradStart(first);
    setGradEnd(last);
    selectColor(first);
    flash('已把这组色板设为渐变');
  };

  const handleWorkspaceKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== ' ' && event.code !== 'Space') return;
    const target = event.target as HTMLElement | null;
    if (target) {
      const tag = target.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        target.isContentEditable
      ) {
        return;
      }
    }
    event.preventDefault();
    randomizeWorking();
  };

  const formatRows = [
    { label: 'HEX', value: base },
    { label: 'RGB', value: 'rgb' + formatRgb(rgb) },
    { label: 'HSL', value: 'hsl(' + formatHsl(hsl) + ')' },
    { label: 'HSB', value: 'hsb(' + formatHsv(hsv) + ')' },
    { label: 'CMYK', value: 'cmyk(' + formatCmyk(cmyk) + ')' },
    { label: 'LAB', value: 'lab(' + formatLab(lab) + ')' },
    { label: 'OKLCH', value: formatOklch(oklch) }
  ];

  return (
    <div
      className="cc"
      tabIndex={0}
      aria-label="取色卡工作区"
      onKeyDown={handleWorkspaceKeyDown}
    >
      <section className="cc-hero" style={{ background: base, color: readableInk(base) }}>
        <div className="cc-hero-top">
          <div className="cc-hero-main">
            <span className="cc-hero-label">
              <Pipette size={14} /> 当前颜色
            </span>
            <strong className="cc-hero-hex">{base}</strong>
            <span className="cc-hero-rgb">rgb{formatRgb(rgb)}</span>
          </div>
          <div className="cc-hero-tools">
            <button
              type="button"
              className="cc-picker"
              title="用系统屏幕吸管取色（EyeDropper）"
              onClick={() => void pickScreenColor()}
            >
              <Pipette size={14} /> 屏幕取色
            </button>
            <label className="cc-picker" title="打开系统取色器">
              <SlidersHorizontal size={14} /> 调整
              <input type="color" value={base} onChange={(event) => applyBase(event.target.value)} />
            </label>
            <div className="cc-hexfield">
              <input
                value={hexDraft}
                spellCheck={false}
                aria-label="十六进制颜色"
                onChange={(event) => setHexDraft(event.target.value)}
                onBlur={commitHex}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commitHex();
                }}
              />
              <button type="button" title="复制 HEX" aria-label="复制 HEX" onClick={() => void copy(base, '已复制 ' + base)}>
                <Copy size={13} />
              </button>
            </div>
          </div>
        </div>
        <AdjustPanel hex={base} onChange={(hex) => applyBase(hex)} />
      </section>

      <WorkingPalette
        colors={workspace}
        count={count}
        scheme={scheme}
        simulation={simulation}
        maxCount={MAX_WORKING}
        onCountChange={setCount}
        onSchemeChange={setScheme}
        onSimulationChange={setSimulation}
        onRandomize={randomizeWorking}
        onRestore={restoreWorking}
        onClear={clearWorking}
        onAdd={addWorkingColor}
        onRemove={removeWorkingColor}
        onToggleLock={toggleWorkingLock}
        onSelect={selectColor}
        onCopy={(value, label) => void copy(value, label)}
        onReorder={reorderWorking}
        onSave={() => addPalette(workspace.map((item) => item.color), '工作色板')}
      />

      <RecentColors
        colors={recent}
        onSelect={selectColor}
        onCopy={(color) => void copy(color, '已复制 ' + color)}
        onClear={() => {
          setRecent([]);
          flash('已清空颜色史');
        }}
      />

      <section className="cc-card">
        <header className="cc-card-head">
          <span>
            <Palette size={14} /> 明度色阶 50–900
          </span>
          <small>固定色相，按明度/饱和度生成 10 阶</small>
        </header>
        <div className="cc-scale">
          {scaleColors.map((color, index) => (
            <button
              key={color + index}
              type="button"
              style={{ background: color }}
              title={color}
              aria-label={'色阶 ' + (50 + index * 100) + ' ' + color}
              onClick={() => void copy(color, '已复制 ' + color)}
            >
              <span>{50 + index * 100}</span>
            </button>
          ))}
        </div>
        <div className="cc-card-actions">
          <button type="button" className="cc-btn" onClick={() => void copy(scaleColors.join(', '), '已复制色阶')}>
            <Copy size={13} /> 复制整组
          </button>
          <button type="button" className="cc-btn primary" onClick={() => addPalette(scaleColors, '色阶')}>
            <Plus size={13} /> 收藏色阶
          </button>
        </div>
      </section>

      <section className="cc-card">
        <header className="cc-card-head">
          <span>
            <Palette size={14} /> 颜色值
          </span>
          <small>点击任意一行复制；OKLCH 为只读近似值</small>
        </header>
        <div className="cc-formats">
          {formatRows.map((row) => (
            <button
              key={row.label}
              type="button"
              className="cc-format"
              title={'复制 ' + row.label + ' ' + row.value}
              aria-label={'复制 ' + row.label + ' ' + row.value}
              onClick={() => void copy(row.value, '已复制 ' + row.label)}
            >
              <span>{row.label}</span>
              <code>{row.value}</code>
              <Copy size={12} />
            </button>
          ))}
        </div>
      </section>

      <section className="cc-card">
        <header className="cc-card-head">
          <span>
            <SlidersHorizontal size={14} /> 渐变生成
          </span>
          <div className="cc-inline">
            <select value={space} aria-label="渐变插值空间" onChange={(event) => setSpace(event.target.value as GradientSpace)}>
              <option value="rgb">RGB 插值</option>
              <option value="hsl">HSL 插值</option>
            </select>
            <label className="cc-range">
              {steps} 阶
              <input type="range" min={2} max={16} value={steps} onChange={(event) => setSteps(Number(event.target.value))} />
            </label>
          </div>
        </header>
        <div className="cc-gradient-row">
          <label className="cc-colorbox">
            <input type="color" value={gradStart} onChange={(event) => setGradStart(event.target.value)} />
            <span>{gradStart}</span>
          </label>
          <label className="cc-colorbox">
            <input type="color" value={gradEnd} onChange={(event) => setGradEnd(event.target.value)} />
            <span>{gradEnd}</span>
          </label>
        </div>
        <div className="cc-gradient-preview" style={{ background: 'linear-gradient(90deg, ' + gradientColors.join(', ') + ')' }} />
        <div className="cc-ramp">
          {gradientColors.map((color) => (
            <button
              key={color}
              type="button"
              style={{ background: color }}
              title={'复制 ' + color}
              aria-label={'复制 ' + color}
              onClick={() => void copy(color, '已复制 ' + color)}
            />
          ))}
        </div>
        <div className="cc-card-actions">
          <button
            type="button"
            className="cc-btn"
            onClick={() =>
              void copy('linear-gradient(90deg, ' + gradientColors.join(', ') + ')', '已复制 CSS 渐变')
            }
          >
            <Copy size={13} /> 复制 CSS
          </button>
          <button type="button" className="cc-btn primary" onClick={() => addPalette(gradientColors, '渐变')}>
            <Plus size={13} /> 收藏渐变
          </button>
        </div>
      </section>

      <section className="cc-card">
        <header className="cc-card-head">
          <span>
            <Contrast size={14} /> 对比度检查
          </span>
          <strong className={'cc-level is-' + level.replace(' ', '-').toLowerCase()}>{level}</strong>
        </header>
        <div className="cc-contrast">
          <div className="cc-contrast-controls">
            <label className="cc-colorbox">
              <input type="color" value={fg} onChange={(event) => setFg(event.target.value)} />
              <span>文字 {fg}</span>
            </label>
            <button
              type="button"
              className="cc-swap"
              title="交换前景/背景"
              aria-label="交换前景与背景"
              onClick={() => {
                setFg(bg);
                setBg(fg);
              }}
            >
              <RefreshCw size={13} />
            </button>
            <label className="cc-colorbox">
              <input type="color" value={bg} onChange={(event) => setBg(event.target.value)} />
              <span>背景 {bg}</span>
            </label>
          </div>
          <div className="cc-contrast-picks">
            <span>前景</span>
            <button type="button" className="cc-mini" onClick={() => setFg(base)} title="把前景设为当前色">
              当前色
            </button>
            {workspace.map((item) => (
              <button
                key={'fg-' + item.id}
                type="button"
                className="cc-mini-swatch"
                style={{ background: item.color }}
                title={'前景设为 ' + item.color}
                aria-label={'前景设为 ' + item.color}
                onClick={() => setFg(item.color)}
              />
            ))}
          </div>
          <div className="cc-contrast-picks">
            <span>背景</span>
            <button type="button" className="cc-mini" onClick={() => setBg(base)} title="把背景设为当前色">
              当前色
            </button>
            {workspace.map((item) => (
              <button
                key={'bg-' + item.id}
                type="button"
                className="cc-mini-swatch"
                style={{ background: item.color }}
                title={'背景设为 ' + item.color}
                aria-label={'背景设为 ' + item.color}
                onClick={() => setBg(item.color)}
              />
            ))}
          </div>
          <div className="cc-contrast-preview" style={{ background: bg, color: fg }}>
            <strong>Aa 正文示例</strong>
            <span>对比度 {ratio.toFixed(2)} : 1</span>
          </div>
        </div>
      </section>

      <section className="cc-card">
        <header className="cc-card-head">
          <span>
            <ImageIcon size={14} /> 图片取色
          </span>
          <div className="cc-inline">
            <button type="button" className="cc-btn" onClick={() => fileRef.current?.click()}>
              <Upload size={13} /> 选择图片
            </button>
            {imageUrl ? (
              <button type="button" className="cc-btn" onClick={extract}>
                提取主色
              </button>
            ) : null}
          </div>
        </header>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) handleImage(file);
          }}
        />
        {!imageUrl ? (
          <button
            type="button"
            className="cc-image-empty"
            onClick={() => fileRef.current?.click()}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              const file = event.dataTransfer.files?.[0];
              if (file) handleImage(file);
            }}
          >
            <ImageIcon size={22} />
            <strong>拖入或选择一张图片</strong>
            <span>点击图片任意位置取色，也可以一键提取主色</span>
          </button>
        ) : (
          <div className="cc-image-wrap">
            <div className="cc-canvas-box">
              <canvas ref={canvasRef} onClick={sampleAt} />
              {sample ? (
                <span
                  className="cc-sample-dot"
                  style={{
                    left: sample.x * 100 + '%',
                    top: sample.y * 100 + '%',
                    borderColor: sample.color
                  }}
                />
              ) : null}
            </div>
          </div>
        )}
        {imageUrl ? (
          <div className="cc-image-meta">
            {sample ? (
              <button type="button" className="cc-inline-color" onClick={() => void copy(sample.color, '已复制 ' + sample.color)}>
                <span style={{ background: sample.color }} />
                {sample.color} · 点击复制
              </button>
            ) : (
              <span className="cc-hint">点击图片取色</span>
            )}
            <button type="button" className="cc-btn" onClick={() => fileRef.current?.click()}>
              换一张
            </button>
          </div>
        ) : null}
        {imagePalette.length ? (
          <div className="cc-image-palette">
            {imagePalette.map((color) => (
              <button
                key={color}
                type="button"
                style={{ background: color }}
                title={'设为当前颜色 ' + color}
                aria-label={'设为当前颜色 ' + color}
                onClick={() => selectColor(color)}
              >
                <span>{color}</span>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section
        className="cc-card"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const file = event.dataTransfer.files?.[0];
          if (file) void importFile(file);
        }}
      >
        <header className="cc-card-head">
          <span>
            <Palette size={14} /> 我的色板
          </span>
          <div className="cc-inline">
            <button type="button" className="cc-btn" onClick={() => importRef.current?.click()}>
              <Upload size={13} /> 导入文件
            </button>
            <button type="button" className="cc-btn" onClick={() => setPasteOpen(true)}>
              <Copy size={13} /> 粘贴色值
            </button>
            <select
              value={exportKind}
              aria-label="导出格式"
              onChange={(event) => setExportKind(event.target.value as ExportKind)}
            >
              <option value="ase">Adobe ASE</option>
              <option value="gpl">GIMP GPL</option>
              <option value="css">CSS 变量</option>
              <option value="tailwind">Tailwind config</option>
              <option value="json">JSON</option>
              <option value="txt">纯 HEX</option>
            </select>
            <button type="button" className="cc-btn" onClick={exportAll}>
              <Download size={13} /> 导出
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".ase,.gpl,.json,.css,.txt,application/json,text/plain,text/css"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void importFile(file);
              }}
            />
          </div>
        </header>
        <div className="cc-save-row">
          <input
            value={paletteName}
            placeholder="色板名称（可选）"
            maxLength={40}
            aria-label="收藏色板名称"
            onChange={(event) => setPaletteName(event.target.value)}
          />
          <span>收藏时使用这个名称</span>
        </div>
        <p className="cc-hint">
          支持 ASE / GPL / CSS 变量 / Tailwind config / JSON / 纯 HEX，也可以把文件直接拖到这里；导出的 ASE
          可在 Photoshop / Illustrator / InDesign 里打开。
        </p>
        {importNote ? <p className="cc-hint cc-import-note">{importNote}</p> : null}
        {!palettes.length ? (
          <p className="cc-hint">还没有收藏的色板。生成配色或渐变后点「收藏」。</p>
        ) : (
          <SavedPalettes
            palettes={palettes}
            onRename={renamePalette}
            onDelete={deletePalette}
            onAddColor={addColorToPalette}
            onRemoveColor={removeColorFromPalette}
            onReorderColor={reorderPaletteColors}
            onSelect={selectColor}
            onCopy={(value, label) => void copy(value, label)}
            onUseGradient={usePaletteGradient}
          />
        )}
      </section>

      <section className="cc-card">
        <header className="cc-card-head">
          <span>
            <Pipette size={14} /> 快速取色
          </span>
          <small>点击色块设为当前颜色</small>
        </header>
        <div className="cc-presets">
          {PRESETS.map((preset) => (
            <div className="cc-preset" key={preset.name}>
              <span>{preset.name}</span>
              <div>
                {preset.colors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    style={{ background: color }}
                    title={'设为当前颜色 ' + color}
                    aria-label={'设为当前颜色 ' + color}
                    onClick={() => selectColor(color)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="cc-tailwind">
          {TAILWIND_SWATCHES.map((color) => (
            <button
              key={color}
              type="button"
              style={{ background: color }}
              title={'设为当前颜色 ' + color}
              aria-label={'设为当前颜色 ' + color}
              onClick={() => selectColor(color)}
            />
          ))}
        </div>
      </section>

      {pasteOpen ? (
        <div className="cc-dialog-backdrop" onMouseDown={() => setPasteOpen(false)}>
          <div className="cc-dialog" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <strong>粘贴色值导入</strong>
              <button type="button" className="cc-icon" title="关闭" aria-label="关闭粘贴窗口" onClick={() => setPasteOpen(false)}>
                ×
              </button>
            </header>
            <p className="cc-hint">
              可以直接粘贴 HEX 列表、Coolors 链接、CSS 变量、GPL 或 JSON。会按识别到的颜色生成一组色板。
            </p>
            <textarea
              autoFocus
              value={pasteText}
              aria-label="粘贴颜色文本"
              placeholder={'#22637A\n#D94F7D\n#F2D06B\n\n或 https://coolors.co/22637a-d94f7d-f2d06b'}
              onChange={(event) => setPasteText(event.target.value)}
            />
            <div className="cc-dialog-actions">
              <button type="button" className="cc-btn" onClick={() => setPasteOpen(false)}>
                取消
              </button>
              <button type="button" className="cc-btn primary" onClick={importPasted}>
                解析并导入
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {copied ? (
        <div className="cc-toast" role="status">
          <Check size={13} /> {copied}
        </div>
      ) : null}
    </div>
  );
}
