import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import QRCode from "qrcode";
import {
  Calculator,
  Check,
  Clock,
  Coins,
  Code2,
  Copy,
  Dices,
  Eye,
  EyeOff,
  FileText,
  Gamepad2,
  GitBranch,
  GripVertical,
  Hash,
  KeyRound,
  Palette,
  Pencil,
  Plus,
  QrCode,
  RotateCw,
  Shuffle,
  Sparkles,
  Trash2,
  Wrench,
  X
} from "lucide-react";
import "./toolbox.css";
import { ColorCardTool } from "./components/tools/ColorCardTool";
import { DiagramTool } from "./components/DiagramTool";
import { GamesTool } from "./components/tools/GamesTool";
import { moveToolInOrder, normalizeToolOrder } from "./lib/toolboxLayout";
import {
  CODE_TOOL_STARTER,
  loadCodeTools,
  saveCodeTools,
  validateCodeTool,
  type CodeTool
} from "./lib/toolboxCode";

const CUSTOM_KEY = "toolbox-custom-tools";
const ORDER_KEY = "toolbox-order";
const HIDDEN_KEY = "toolbox-hidden";
const TAU = Math.PI * 2;
const MAX_RANDOM_RANGE = 0x100000000;

type ToolKind = "calculator" | "color" | "wheel" | "random" | "dice" | "coin" | "password" | "text" | "qr" | "time" | "diagram" | "games";
type CustomKind = Exclude<ToolKind, "calculator" | "color" | "text" | "qr" | "time" | "diagram" | "games">;
type CoinSide = "正" | "反";

interface CustomTool {
  id: string;
  name: string;
  kind: CustomKind;
  createdAt: number;
  options?: string[];
  min?: number;
  max?: number;
  count?: number;
  unique?: boolean;
  length?: number;
  lower?: boolean;
  upper?: boolean;
  digits?: boolean;
  symbols?: boolean;
  excludeAmbiguous?: boolean;
}

const BUILTIN_KINDS: ToolKind[] = ["calculator", "color", "diagram", "games", "wheel", "random", "dice", "coin", "password", "text", "qr", "time"];
const CUSTOM_KINDS: CustomKind[] = ["wheel", "random", "dice", "coin", "password"];

function loadStringList(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

const TOOL_META: Record<ToolKind, { name: string; hint: string }> = {
  calculator: {
    name: "计算器",
    hint: "加减乘除、括号、百分号与正负号；支持键盘直接输入。"
  },
  color: {
    name: "取色卡",
    hint: "取色、配色方案、渐变、对比度与图片主色提取，支持格式复制与色板收藏。"
  },
  diagram: {
    name: "流程图 / 思维导图",
    hint: "独立图表工作台：可视化编辑节点与连线、AI 生成与修改、导出 PNG/SVG/Markdown/OPML。"
  },
  games: {
    name: "小游戏",
    hint: "休息一下：俄罗斯方块、贪吃蛇、2048、吃豆人，支持键盘与触屏操作，最高分保存在本机。"
  },
  wheel: {
    name: "转盘",
    hint: "每行一个选项，点一下随机转起来；角度由系统安全随机数决定。"
  },
  random: {
    name: "随机数",
    hint: "指定范围和个数，可选择是否去重；使用拒绝采样保证均匀。"
  },
  dice: {
    name: "掷骰子",
    hint: "一次掷 1 到 6 颗骰子，显示每颗点数和总和。"
  },
  coin: {
    name: "抛硬币",
    hint: "一次抛多枚硬币，累计统计正面与反面的次数和占比。"
  },
  password: {
    name: "密码生成器",
    hint: "8 到 64 位，可组合大小写、数字、符号，并可排除易混淆字符。"
  },
  text: {
    name: "文本工具",
    hint: "字数统计、大小写转换、JSON 格式化/压缩、Base64 与 URL 编解码，全部本地离线处理。"
  },
  qr: {
    name: "二维码",
    hint: "把文字、网址或联系方式生成二维码，可调尺寸与容错等级，复制图片或保存 PNG。"
  },
  time: {
    name: "时间工具",
    hint: "Unix 时间戳与本地/UTC 时间互转，实时显示当前时间戳，支持秒与毫秒。"
  }
};

const CUSTOM_KIND_META: Record<CustomKind, { label: string }> = {
  wheel: { label: "转盘" },
  random: { label: "随机数" },
  dice: { label: "掷骰子" },
  coin: { label: "抛硬币" },
  password: { label: "密码" }
};

const WHEEL_PALETTE_VARS = [
  "--accent",
  "--brand",
  "--ok",
  "--warn",
  "--group-blue",
  "--group-purple",
  "--group-green",
  "--group-red",
  "--group-yellow"
];
const WHEEL_FALLBACK = [
  "#4f5bff",
  "#d94f7d",
  "#2f7d5a",
  "#a66a17",
  "#4c8dff",
  "#9a6bff",
  "#35b57a",
  "#e5544b",
  "#d9a21b"
];

const LOWER_CHARS = "abcdefghijklmnopqrstuvwxyz";
const UPPER_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DIGIT_CHARS = "0123456789";
const SYMBOL_CHARS = "!@#$%^&*()-_=+[]{};:,.?/";
const AMBIGUOUS_CHARS = new Set(["O", "0", "o", "I", "l", "1", "|"]);
const DICE_PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8]
};

function isToolKind(value: string): value is ToolKind {
  return (BUILTIN_KINDS as string[]).includes(value);
}

function isCustomKind(value: unknown): value is CustomKind {
  return value === "wheel" || value === "random" || value === "dice" || value === "coin" || value === "password";
}

function numberOption(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function booleanOption(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function loadCustomTools(): CustomTool[] {
  try {
    const raw = localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const tools: CustomTool[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const kind = record.kind;
      if (typeof record.id !== "string" || typeof record.name !== "string" || !isCustomKind(kind)) {
        continue;
      }
      const name = record.name.trim();
      if (!name) continue;
      tools.push({
        id: record.id,
        name: name.slice(0, 24),
        kind,
        createdAt: numberOption(record.createdAt) ?? Date.now(),
        options: Array.isArray(record.options)
          ? record.options.filter((value): value is string => typeof value === "string").slice(0, 24)
          : undefined,
        min: numberOption(record.min),
        max: numberOption(record.max),
        count: numberOption(record.count),
        unique: booleanOption(record.unique),
        length: numberOption(record.length),
        lower: booleanOption(record.lower),
        upper: booleanOption(record.upper),
        digits: booleanOption(record.digits),
        symbols: booleanOption(record.symbols),
        excludeAmbiguous: booleanOption(record.excludeAmbiguous)
      });
      if (tools.length >= 50) break;
    }
    return tools;
  } catch (error) {
    console.warn("[toolbox] 读取自定义工具失败:", error);
    return [];
  }
}

function createId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

function randomUint32(): number {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return buffer[0];
}

/** 无偏随机整数：拒绝掉落在最后一个不完整区间里的采样。 */
function secureRandomInt(min: number, max: number): number {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || max < min) {
    throw new Error("随机范围不正确");
  }
  const range = max - min + 1;
  if (!Number.isSafeInteger(range) || range <= 0) throw new Error("随机范围不正确");
  if (range > MAX_RANDOM_RANGE) throw new Error("范围过大，最多支持 2^32 个整数");
  if (range === 1) return min;
  const limit = Math.floor(MAX_RANDOM_RANGE / range) * range;
  let value = randomUint32();
  while (value >= limit) value = randomUint32();
  return min + (value % range);
}

function secureRandomFloat(): number {
  return randomUint32() / MAX_RANDOM_RANGE;
}

function secureShuffle<T>(items: T[]): T[] {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = secureRandomInt(0, index);
    const current = items[index];
    items[index] = items[swap];
    items[swap] = current;
  }
  return items;
}

function parseInteger(raw: string): number | null {
  const text = raw.trim();
  if (!/^-?\d+$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function clampInteger(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function sanitizePool(pool: string, excludeAmbiguous: boolean): string {
  if (!excludeAmbiguous) return pool;
  return Array.from(pool).filter((char) => !AMBIGUOUS_CHARS.has(char)).join("");
}

/* ---------------- 计算器：tokenizer + 递归下降，不走 eval ---------------- */

type CalcToken =
  | { type: "number"; value: number }
  | { type: "operator"; value: "+" | "-" | "*" | "/" }
  | { type: "lparen" }
  | { type: "rparen" }
  | { type: "percent" };

class ExpressionError extends Error {}

function tokenize(expression: string): CalcToken[] {
  const tokens: CalcToken[] = [];
  let index = 0;
  while (index < expression.length) {
    const char = expression[index];
    if (char === " ") {
      index += 1;
      continue;
    }
    if ((char >= "0" && char <= "9") || char === ".") {
      let cursor = index;
      let dots = 0;
      let digits = 0;
      while (cursor < expression.length) {
        const current = expression[cursor];
        if (current === ".") {
          dots += 1;
          cursor += 1;
        } else if (current >= "0" && current <= "9") {
          digits += 1;
          cursor += 1;
        } else {
          break;
        }
      }
      if (dots > 1) throw new ExpressionError("数字格式不正确");
      if (digits === 0) throw new ExpressionError("数字格式不正确");
      const raw = expression.slice(index, cursor);
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new ExpressionError("数字超出可计算范围");
      tokens.push({ type: "number", value });
      index = cursor;
      continue;
    }
    if (char === "+" || char === "-" || char === "*" || char === "/") {
      tokens.push({ type: "operator", value: char });
      index += 1;
      continue;
    }
    if (char === "(") {
      tokens.push({ type: "lparen" });
      index += 1;
      continue;
    }
    if (char === ")") {
      tokens.push({ type: "rparen" });
      index += 1;
      continue;
    }
    if (char === "%") {
      tokens.push({ type: "percent" });
      index += 1;
      continue;
    }
    throw new ExpressionError("包含无法识别的字符");
  }
  return tokens;
}

class CalcParser {
  private index = 0;

  constructor(private readonly tokens: CalcToken[]) {}

  parse(): number {
    if (this.tokens.length === 0) throw new ExpressionError("表达式不完整");
    const value = this.expression();
    const rest = this.tokens[this.index];
    if (rest) {
      if (rest.type === "rparen") throw new ExpressionError("括号不匹配");
      throw new ExpressionError("表达式不完整");
    }
    return value;
  }

  private peek(): CalcToken | undefined {
    return this.tokens[this.index];
  }

  private expression(): number {
    let value = this.term();
    for (;;) {
      const token = this.peek();
      if (!token || token.type !== "operator" || (token.value !== "+" && token.value !== "-")) break;
      this.index += 1;
      const right = this.term();
      value = token.value === "+" ? value + right : value - right;
    }
    return value;
  }

  private term(): number {
    let value = this.unary();
    for (;;) {
      const token = this.peek();
      if (!token || token.type !== "operator" || (token.value !== "*" && token.value !== "/")) break;
      this.index += 1;
      const right = this.unary();
      if (token.value === "/" && right === 0) throw new ExpressionError("不能除以零");
      value = token.value === "*" ? value * right : value / right;
    }
    return value;
  }

  private unary(): number {
    const token = this.peek();
    if (token && token.type === "operator" && (token.value === "+" || token.value === "-")) {
      this.index += 1;
      const value = this.unary();
      return token.value === "-" ? -value : value;
    }
    return this.postfix();
  }

  private postfix(): number {
    let value = this.primary();
    while (this.peek()?.type === "percent") {
      this.index += 1;
      value /= 100;
    }
    return value;
  }

  private primary(): number {
    const token = this.peek();
    if (!token) throw new ExpressionError("表达式不完整");
    if (token.type === "number") {
      this.index += 1;
      return token.value;
    }
    if (token.type === "lparen") {
      this.index += 1;
      const value = this.expression();
      const close = this.peek();
      if (!close || close.type !== "rparen") throw new ExpressionError("缺少右括号");
      this.index += 1;
      return value;
    }
    if (token.type === "rparen") throw new ExpressionError("括号不匹配");
    throw new ExpressionError("表达式不完整");
  }
}

function evaluateExpression(expression: string): number {
  return new CalcParser(tokenize(expression)).parse();
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) throw new ExpressionError("结果超出可计算范围");
  const rounded = Math.abs(value) < 1e-12 ? 0 : Number(value.toPrecision(12));
  if (Number.isInteger(rounded) && Math.abs(rounded) < 1e15) return String(rounded);
  return String(rounded);
}

/* ---------------- 画布转盘 ---------------- */

interface WheelTheme {
  palette: string[];
  surface: string;
  text: string;
  border: string;
  accent: string;
}

function cssVariable(styles: CSSStyleDeclaration, name: string, fallback: string): string {
  return styles.getPropertyValue(name).trim() || fallback;
}

function readWheelTheme(): WheelTheme {
  const styles = getComputedStyle(document.documentElement);
  return {
    palette: WHEEL_PALETTE_VARS.map((name, index) => cssVariable(styles, name, WHEEL_FALLBACK[index])),
    surface: cssVariable(styles, "--surface", "#ffffff"),
    text: cssVariable(styles, "--text", "#1b1c19"),
    border: cssVariable(styles, "--border", "#e7e4dc"),
    accent: cssVariable(styles, "--accent", "#4f5bff")
  };
}

function contrastInk(color: string): string {
  const hex = color.trim();
  if (!hex.startsWith("#")) return "#ffffff";
  const raw = hex.slice(1);
  const expanded = raw.length === 3 ? raw.split("").map((char) => char + char).join("") : raw;
  if (expanded.length !== 6) return "#ffffff";
  const red = parseInt(expanded.slice(0, 2), 16);
  const green = parseInt(expanded.slice(2, 4), 16);
  const blue = parseInt(expanded.slice(4, 6), 16);
  if (!Number.isFinite(red) || !Number.isFinite(green) || !Number.isFinite(blue)) return "#ffffff";
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  return luminance > 0.62 ? "#1b1c19" : "#ffffff";
}

function drawWheel(
  canvas: HTMLCanvasElement | null,
  options: string[],
  rotation: number,
  highlight: number,
  theme: WheelTheme
): void {
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) return;
  const size = canvas.width;
  const center = size / 2;
  const radius = size / 2 - 12;
  context.clearRect(0, 0, size, size);

  if (options.length === 0) {
    context.beginPath();
    context.arc(center, center, radius, 0, TAU);
    context.fillStyle = theme.surface;
    context.fill();
    context.lineWidth = 4;
    context.strokeStyle = theme.border;
    context.stroke();
    context.fillStyle = theme.text;
    context.font = "600 28px 'Microsoft YaHei UI', 'Segoe UI', sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("添加选项", center, center);
    return;
  }

  const step = TAU / options.length;
  for (let index = 0; index < options.length; index += 1) {
    const start = -Math.PI / 2 + rotation + index * step;
    const end = start + step;
    const fill = theme.palette[index % theme.palette.length];
    context.beginPath();
    context.moveTo(center, center);
    context.arc(center, center, radius, start, end);
    context.closePath();
    context.fillStyle = fill;
    context.fill();
    context.lineWidth = 2;
    context.strokeStyle = "rgba(0, 0, 0, 0.12)";
    context.stroke();

    const fontSize =
      options.length <= 5 ? 30 : options.length <= 9 ? 26 : options.length <= 14 ? 22 : 18;
    const labelText = options[index];
    const maxChars = Math.max(5, Math.floor((radius - 60) / (fontSize * 0.62)));
    const label = labelText.length > maxChars ? labelText.slice(0, maxChars - 1) + "…" : labelText;
    context.save();
    context.translate(center, center);
    context.rotate(start + step / 2);
    context.fillStyle = contrastInk(fill);
    context.font = "600 " + fontSize + "px 'Microsoft YaHei UI', 'Segoe UI', sans-serif";
    context.textAlign = "right";
    context.textBaseline = "middle";
    context.fillText(label, radius - 28, 0);
    context.restore();
  }

  if (highlight >= 0 && highlight < options.length) {
    const start = -Math.PI / 2 + rotation + highlight * step + 0.012;
    const end = start + step - 0.024;
    context.beginPath();
    context.arc(center, center, radius - 5, start, end);
    context.strokeStyle = theme.accent;
    context.lineWidth = 8;
    context.stroke();
  }

  context.beginPath();
  context.arc(center, center, radius, 0, TAU);
  context.lineWidth = 3;
  context.strokeStyle = theme.border;
  context.stroke();

  context.beginPath();
  context.arc(center, center, radius * 0.16, 0, TAU);
  context.fillStyle = theme.surface;
  context.fill();
  context.lineWidth = 4;
  context.strokeStyle = theme.border;
  context.stroke();

  context.beginPath();
  context.arc(center, center, radius * 0.055, 0, TAU);
  context.fillStyle = theme.accent;
  context.fill();
}

/* ---------------- 通用小组件 ---------------- */

function ToolIcon({ kind, size = 15 }: { kind: ToolKind; size?: number }) {
  switch (kind) {
    case "calculator":
      return <Calculator size={size} aria-hidden />;
    case "color":
      return <Palette size={size} aria-hidden />;
    case "wheel":
      return <Shuffle size={size} aria-hidden />;
    case "random":
      return <Hash size={size} aria-hidden />;
    case "dice":
      return <Dices size={size} aria-hidden />;
    case "coin":
      return <Coins size={size} aria-hidden />;
    case "password":
      return <KeyRound size={size} aria-hidden />;
    case "text":
      return <FileText size={size} aria-hidden />;
    case "qr":
      return <QrCode size={size} aria-hidden />;
    case "time":
      return <Clock size={size} aria-hidden />;
    case "diagram":
      return <GitBranch size={size} aria-hidden />;
    case "games":
      return <Gamepad2 size={size} aria-hidden />;
    default:
      return <Wrench size={size} aria-hidden />;
  }
}

function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <label className="toolbox-toggle">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

function DieFace({ value }: { value: number }) {
  const pips = DICE_PIPS[value] ?? [];
  return (
    <div className="toolbox-die" aria-label={String(value) + " 点"}>
      {Array.from({ length: 9 }, (_, index) => (
        <span key={index} className={pips.includes(index) ? "is-on" : ""} />
      ))}
    </div>
  );
}

/* ---------------- 计算器 ---------------- */

function CalculatorTool({ keyboardEnabled }: { keyboardEnabled: boolean }) {
  const [expression, setExpression] = useState("");
  const [error, setError] = useState("");
  const [justEvaluated, setJustEvaluated] = useState(false);

  const clear = () => {
    setExpression("");
    setError("");
    setJustEvaluated(false);
  };

  const append = (token: string) => {
    setError("");
    setExpression((previous) => {
      if (justEvaluated) {
        if (token === ".") return "0.";
        if (/^[0-9]$/.test(token) || token === "(") return token;
        return previous + token;
      }
      if (previous.length >= 80) return previous;
      return previous + token;
    });
    setJustEvaluated(false);
  };

  const backspace = () => {
    setError("");
    setJustEvaluated(false);
    setExpression((previous) => previous.slice(0, -1));
  };

  const toggleSign = () => {
    setError("");
    setJustEvaluated(false);
    setExpression((previous) => {
      if (!previous) return "-";
      const wrapped = previous.match(/\(-(\d*\.?\d+)\)$/);
      if (wrapped) {
        return previous.slice(0, previous.length - wrapped[0].length) + wrapped[1];
      }
      const trailing = previous.match(/(\d*\.?\d+)$/);
      if (trailing) {
        const start = previous.length - trailing[0].length;
        const before = previous.slice(0, start);
        if (before.endsWith("-") && (start === 1 || /[+*/(]$/.test(before.slice(0, -1)))) {
          return before.slice(0, -1) + trailing[0];
        }
        return before + "(-" + trailing[0] + ")";
      }
      return previous + "-";
    });
  };

  const evaluate = () => {
    if (!expression.trim()) {
      setError("表达式不完整");
      return;
    }
    try {
      const value = evaluateExpression(expression);
      setExpression(formatNumber(value));
      setJustEvaluated(true);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "无法计算");
      setJustEvaluated(false);
    }
  };

  const preview = useMemo(() => {
    if (!expression.trim() || error) return "";
    try {
      return formatNumber(evaluateExpression(expression));
    } catch {
      return "";
    }
  }, [expression, error]);

  useEffect(() => {
    if (!keyboardEnabled) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key;
      if (key === "Enter" || key === "=") {
        event.preventDefault();
        evaluate();
        return;
      }
      if (key === "Backspace") {
        event.preventDefault();
        backspace();
        return;
      }
      if (key === "Escape" || key === "Delete") {
        event.preventDefault();
        clear();
        return;
      }
      if (key.length === 1 && "0123456789.+-*/()%".includes(key)) {
        event.preventDefault();
        append(key);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <div className="toolbox-calc">
      <div className="toolbox-calc-readout">
        <div className="toolbox-calc-display" aria-live="polite">
          {expression || "0"}
        </div>
        <div className={error ? "toolbox-calc-preview is-error" : "toolbox-calc-preview"}>
          {error || (preview && !justEvaluated ? "= " + preview : "支持 + − × ÷ ( ) % 和键盘输入")}
        </div>
      </div>

      <div className="toolbox-calc-grid">
        <button type="button" className="toolbox-key is-fn" onClick={clear}>
          AC
        </button>
        <button type="button" className="toolbox-key is-fn" onClick={() => append("(")}>
          (
        </button>
        <button type="button" className="toolbox-key is-fn" onClick={() => append(")")}>
          )
        </button>
        <button type="button" className="toolbox-key is-fn" title="退格" onClick={backspace}>
          ⌫
        </button>
        <button type="button" className="toolbox-key is-op" onClick={() => append("/")}>
          ÷
        </button>

        <button type="button" className="toolbox-key" onClick={() => append("7")}>
          7
        </button>
        <button type="button" className="toolbox-key" onClick={() => append("8")}>
          8
        </button>
        <button type="button" className="toolbox-key" onClick={() => append("9")}>
          9
        </button>
        <button type="button" className="toolbox-key is-fn" onClick={() => append("%")}>
          %
        </button>
        <button type="button" className="toolbox-key is-op" onClick={() => append("*")}>
          ×
        </button>

        <button type="button" className="toolbox-key" onClick={() => append("4")}>
          4
        </button>
        <button type="button" className="toolbox-key" onClick={() => append("5")}>
          5
        </button>
        <button type="button" className="toolbox-key" onClick={() => append("6")}>
          6
        </button>
        <button type="button" className="toolbox-key is-fn" title="正负号" onClick={toggleSign}>
          ±
        </button>
        <button type="button" className="toolbox-key is-op" onClick={() => append("-")}>
          −
        </button>

        <button type="button" className="toolbox-key" onClick={() => append("1")}>
          1
        </button>
        <button type="button" className="toolbox-key" onClick={() => append("2")}>
          2
        </button>
        <button type="button" className="toolbox-key" onClick={() => append("3")}>
          3
        </button>
        <button type="button" className="toolbox-key" onClick={() => append(".")}>
          .
        </button>
        <button type="button" className="toolbox-key is-op" onClick={() => append("+")}>
          +
        </button>

        <button type="button" className="toolbox-key span-2" onClick={() => append("0")}>
          0
        </button>
        <button type="button" className="toolbox-key is-eq" onClick={evaluate}>
          =
        </button>
      </div>

      <p className="toolbox-hint">
        回车求值，退格删除，Esc / Delete 清空。计算由本地解析器完成，不使用 eval。
      </p>
    </div>
  );
}

/* ---------------- 转盘 ---------------- */

function WheelTool({ preset }: { preset?: CustomTool }) {
  const defaultOptions = ["今天吃什么", "随便走走", "看部电影", "早点睡觉"];
  const [optionsText, setOptionsText] = useState(() => {
    const options = preset?.options?.filter((item) => item.trim());
    return (options && options.length >= 2 ? options : defaultOptions).join("\n");
  });
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [resultIndex, setResultIndex] = useState(-1);
  const [theme] = useState<WheelTheme>(readWheelTheme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef(0);
  const frameRef = useRef<number | null>(null);

  const options = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const line of optionsText.split(/\r?\n/)) {
      const value = line.trim();
      if (!value || seen.has(value)) continue;
      seen.add(value);
      list.push(value);
      if (list.length >= 24) break;
    }
    return list;
  }, [optionsText]);

  useEffect(() => {
    drawWheel(canvasRef.current, options, rotationRef.current, resultIndex, theme);
  }, [options, resultIndex, theme]);

  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    []
  );

  const changeOptions = (value: string) => {
    if (spinning) return;
    setOptionsText(value);
    setResult(null);
    setResultIndex(-1);
    rotationRef.current = 0;
  };

  const spin = () => {
    if (spinning || options.length < 2) return;
    const index = secureRandomInt(0, options.length - 1);
    const step = TAU / options.length;
    const jitter = 0.2 + secureRandomFloat() * 0.6;
    const targetNorm = (((-(index + jitter) * step) % TAU) + TAU) % TAU;
    const current = rotationRef.current;
    const currentNorm = ((current % TAU) + TAU) % TAU;
    const delta = (((targetNorm - currentNorm) % TAU) + TAU) % TAU;
    const turns = 3 + secureRandomInt(0, 2);
    const from = current;
    const to = current + turns * TAU + delta;
    const duration = 3000 + secureRandomInt(0, 500);
    let startedAt = 0;

    setSpinning(true);
    setResult(null);
    setResultIndex(-1);

    const tick = (now: number) => {
      if (!startedAt) startedAt = now;
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      rotationRef.current = from + (to - from) * eased;
      drawWheel(canvasRef.current, options, rotationRef.current, -1, theme);
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
        return;
      }
      rotationRef.current = to % TAU;
      frameRef.current = null;
      setResultIndex(index);
      setResult(options[index]);
      setSpinning(false);
    };

    frameRef.current = requestAnimationFrame(tick);
  };

  return (
    <div className="toolbox-wheel-layout">
      <div className="toolbox-wheel-panel">
        <div className="toolbox-wheel-stage">
          <span className="toolbox-wheel-pointer" aria-hidden />
          <canvas
            ref={canvasRef}
            className="toolbox-wheel-canvas"
            width={720}
            height={720}
            role="img"
            aria-label="转盘"
          />
        </div>
        <div className="toolbox-wheel-result" aria-live="polite">
          {result ? (
            <>
              <span>本次结果</span>
              <strong>{result}</strong>
            </>
          ) : (
            <span>{spinning ? "转动中…" : "点击开始旋转"}</span>
          )}
        </div>
        <button
          type="button"
          className="toolbox-btn primary toolbox-spin-btn"
          onClick={spin}
          disabled={spinning || options.length < 2}
        >
          <RotateCw size={15} className={spinning ? "toolbox-spin" : ""} />
          {spinning ? "转动中…" : "开始旋转"}
        </button>
      </div>

      <div className="toolbox-card">
        <div className="toolbox-field">
          <label htmlFor="toolbox-wheel-options">
            选项（每行一个，最多 24 个，至少 2 个）
          </label>
          <textarea
            id="toolbox-wheel-options"
            className="toolbox-textarea toolbox-wheel-options"
            value={optionsText}
            disabled={spinning}
            onChange={(event) => changeOptions(event.target.value)}
            spellCheck={false}
          />
        </div>
        <p className={options.length < 2 ? "toolbox-error" : "toolbox-hint"}>
          {options.length < 2
            ? "至少需要两个选项才能转动"
            : "已识别 " + options.length + " 个选项；重复项会自动合并。"}
        </p>
      </div>
    </div>
  );
}

/* ---------------- 随机数 ---------------- */

function RandomTool({ preset }: { preset?: CustomTool }) {
  const [min, setMin] = useState(String(preset?.min ?? 1));
  const [max, setMax] = useState(String(preset?.max ?? 100));
  const [count, setCount] = useState(String(preset?.count ?? 5));
  const [unique, setUnique] = useState(preset?.unique === true);
  const [results, setResults] = useState<number[]>([]);
  const [error, setError] = useState("");

  const generate = () => {
    const low = parseInteger(min);
    const high = parseInteger(max);
    const amount = parseInteger(count);
    if (low === null || high === null) {
      setError("请输入整数的最小值和最大值");
      return;
    }
    if (low > high) {
      setError("最小值不能大于最大值");
      return;
    }
    if (amount === null || amount < 1 || amount > 100) {
      setError("个数需在 1 到 100 之间");
      return;
    }
    const range = high - low + 1;
    if (!Number.isSafeInteger(range) || range <= 0 || range > MAX_RANDOM_RANGE) {
      setError("范围过大，最多支持 2^32 个整数");
      return;
    }
    if (unique && amount > range) {
      setError("不允许重复时，个数不能超过范围内的整数总数");
      return;
    }
    try {
      const values: number[] = [];
      if (unique) {
        const seen = new Set<number>();
        while (values.length < amount) {
          const value = secureRandomInt(low, high);
          if (seen.has(value)) continue;
          seen.add(value);
          values.push(value);
        }
      } else {
        for (let index = 0; index < amount; index += 1) {
          values.push(secureRandomInt(low, high));
        }
      }
      setResults(values);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "生成失败");
    }
  };

  return (
    <div className="toolbox-card">
      <div className="toolbox-row">
        <div className="toolbox-field">
          <label htmlFor="toolbox-random-min">最小值</label>
          <input
            id="toolbox-random-min"
            className="toolbox-input"
            type="number"
            step={1}
            value={min}
            onChange={(event) => {
              setMin(event.target.value);
              setError("");
            }}
          />
        </div>
        <div className="toolbox-field">
          <label htmlFor="toolbox-random-max">最大值</label>
          <input
            id="toolbox-random-max"
            className="toolbox-input"
            type="number"
            step={1}
            value={max}
            onChange={(event) => {
              setMax(event.target.value);
              setError("");
            }}
          />
        </div>
        <div className="toolbox-field">
          <label htmlFor="toolbox-random-count">个数</label>
          <input
            id="toolbox-random-count"
            className="toolbox-input"
            type="number"
            min={1}
            max={100}
            step={1}
            value={count}
            onChange={(event) => {
              setCount(event.target.value);
              setError("");
            }}
          />
        </div>
      </div>

      <div className="toolbox-actions">
        <Toggle checked={unique} onChange={setUnique} label="不允许重复" />
        <button type="button" className="toolbox-btn primary" onClick={generate}>
          <Hash size={15} /> 生成随机数
        </button>
      </div>

      {error ? <p className="toolbox-error">{error}</p> : null}

      {results.length > 0 ? (
        <div className="toolbox-chips" aria-live="polite">
          {results.map((value, index) => (
            <span key={String(index) + "-" + String(value)} className="toolbox-chip">
              {value}
            </span>
          ))}
        </div>
      ) : (
        <p className="toolbox-empty">设置范围后点击生成。</p>
      )}

      <p className="toolbox-hint">
        采用 crypto.getRandomValues + 拒绝采样，范围均匀且不依赖 Math.random。
      </p>
    </div>
  );
}

/* ---------------- 骰子 ---------------- */

function DiceTool({ preset }: { preset?: CustomTool }) {
  const [count, setCount] = useState(() =>
    clampInteger(preset?.count ?? 2, 1, 6, 2)
  );
  const [values, setValues] = useState<number[]>([]);

  const roll = () => {
    const next: number[] = [];
    for (let index = 0; index < count; index += 1) {
      next.push(secureRandomInt(1, 6));
    }
    setValues(next);
  };

  const total = values.reduce((sum, value) => sum + value, 0);

  return (
    <div className="toolbox-card">
      <div className="toolbox-field">
        <span className="toolbox-label">骰子数量</span>
        <div className="toolbox-seg">
          {[1, 2, 3, 4, 5, 6].map((value) => (
            <button
              key={value}
              type="button"
              className={count === value ? "is-active" : ""}
              onClick={() => setCount(value)}
            >
              {value} 颗
            </button>
          ))}
        </div>
      </div>

      <div className="toolbox-actions">
        <button type="button" className="toolbox-btn primary" onClick={roll}>
          <Dices size={15} /> 掷骰子
        </button>
        {values.length > 0 ? (
          <span className="toolbox-total">
            合计 <strong>{total}</strong> 点
          </span>
        ) : null}
      </div>

      <div className="toolbox-dice">
        {values.length > 0 ? (
          values.map((value, index) => <DieFace key={index} value={value} />)
        ) : (
          <p className="toolbox-empty">按「掷骰子」开始。</p>
        )}
      </div>
      <p className="toolbox-hint">每颗骰子 1–6 点，点数由 crypto.getRandomValues 生成。</p>
    </div>
  );
}

/* ---------------- 硬币 ---------------- */

function CoinTool({ preset }: { preset?: CustomTool }) {
  const [count, setCount] = useState(() =>
    clampInteger(preset?.count ?? 1, 1, 20, 1)
  );
  const [tosses, setTosses] = useState<CoinSide[]>([]);
  const [stats, setStats] = useState({ heads: 0, tails: 0 });

  const toss = () => {
    const batch: CoinSide[] = [];
    for (let index = 0; index < count; index += 1) {
      batch.push(secureRandomInt(0, 1) === 0 ? "正" : "反");
    }
    let heads = 0;
    for (const side of batch) if (side === "正") heads += 1;
    setTosses(batch);
    setStats((previous) => ({
      heads: previous.heads + heads,
      tails: previous.tails + (batch.length - heads)
    }));
  };

  const reset = () => {
    setTosses([]);
    setStats({ heads: 0, tails: 0 });
  };

  const total = stats.heads + stats.tails;
  const headsPercent = total === 0 ? 0 : Math.round((stats.heads / total) * 100);
  const tailsPercent = total === 0 ? 0 : 100 - headsPercent;

  return (
    <div className="toolbox-card">
      <div className="toolbox-row">
        <div className="toolbox-field">
          <label htmlFor="toolbox-coin-count">每次抛几枚</label>
          <input
            id="toolbox-coin-count"
            className="toolbox-input"
            type="number"
            min={1}
            max={20}
            step={1}
            value={count}
            onChange={(event) =>
              setCount(clampInteger(Number(event.target.value), 1, 20, count))
            }
          />
        </div>
        <div className="toolbox-actions">
          <button type="button" className="toolbox-btn primary" onClick={toss}>
            <Coins size={15} /> 抛硬币
          </button>
          <button type="button" className="toolbox-btn" onClick={reset} disabled={total === 0}>
            清空统计
          </button>
        </div>
      </div>

      <div className="toolbox-coins">
        {tosses.length > 0 ? (
          tosses.map((side, index) => (
            <span
              key={String(index) + "-" + side}
              className={side === "正" ? "toolbox-coin" : "toolbox-coin is-tail"}
            >
              {side}
            </span>
          ))
        ) : (
          <p className="toolbox-empty">按「抛硬币」开始，统计会累计。</p>
        )}
      </div>

      <div className="toolbox-stats">
        <div className="toolbox-stat">
          <span>正面</span>
          <strong>{stats.heads} 次</strong>
          <small>{headsPercent}%</small>
        </div>
        <div className="toolbox-stat">
          <span>反面</span>
          <strong>{stats.tails} 次</strong>
          <small>{tailsPercent}%</small>
        </div>
      </div>
      <p className="toolbox-hint">每次结果独立随机，统计从本次打开工具起累计。</p>
    </div>
  );
}

/* ---------------- 密码 ---------------- */

function PasswordTool({ preset }: { preset?: CustomTool }) {
  const [length, setLength] = useState(String(clampInteger(preset?.length ?? 16, 8, 64, 16)));
  const [lower, setLower] = useState(preset?.lower !== false);
  const [upper, setUpper] = useState(preset?.upper !== false);
  const [digits, setDigits] = useState(preset?.digits !== false);
  const [symbols, setSymbols] = useState(preset?.symbols === true);
  const [excludeAmbiguous, setExcludeAmbiguous] = useState(preset?.excludeAmbiguous !== false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    []
  );

  const generate = () => {
    const lengthValue = parseInteger(length);
    if (lengthValue === null || lengthValue < 8 || lengthValue > 64) {
      setError("长度需在 8 到 64 之间");
      return;
    }
    const pools: string[] = [];
    if (lower) pools.push(sanitizePool(LOWER_CHARS, excludeAmbiguous));
    if (upper) pools.push(sanitizePool(UPPER_CHARS, excludeAmbiguous));
    if (digits) pools.push(sanitizePool(DIGIT_CHARS, excludeAmbiguous));
    if (symbols) pools.push(SYMBOL_CHARS);
    if (pools.length === 0) {
      setError("至少启用一种字符");
      return;
    }
    const all = pools.join("");
    const characters: string[] = pools.map((pool) => pool[secureRandomInt(0, pool.length - 1)]);
    while (characters.length < lengthValue) {
      characters.push(all[secureRandomInt(0, all.length - 1)]);
    }
    secureShuffle(characters);
    setPassword(characters.join(""));
    setError("");
    setCopied(false);
  };

  const copy = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("复制失败，请手动选中密码复制");
    }
  };

  return (
    <div className="toolbox-card">
      <div className="toolbox-password-output">
        <div className={password ? "toolbox-password-value" : "toolbox-password-value is-empty"}>
          {password || "点击下方按钮生成密码"}
        </div>
        <button
          type="button"
          className="toolbox-btn toolbox-copy-btn"
          title="复制密码"
          disabled={!password}
          onClick={() => void copy()}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "已复制" : "复制"}
        </button>
      </div>

      <div className="toolbox-row">
        <div className="toolbox-field toolbox-length-field">
          <label htmlFor="toolbox-password-length">长度（8–64）</label>
          <input
            id="toolbox-password-length"
            className="toolbox-input"
            type="number"
            min={8}
            max={64}
            step={1}
            value={length}
            onChange={(event) => {
              setLength(event.target.value);
              setError("");
            }}
          />
        </div>
        <div className="toolbox-field">
          <span className="toolbox-label">字符组合</span>
          <div className="toolbox-toggle-grid">
            <Toggle checked={lower} onChange={setLower} label="小写字母" />
            <Toggle checked={upper} onChange={setUpper} label="大写字母" />
            <Toggle checked={digits} onChange={setDigits} label="数字" />
            <Toggle checked={symbols} onChange={setSymbols} label="符号" />
            <Toggle
              checked={excludeAmbiguous}
              onChange={setExcludeAmbiguous}
              label="排除易混淆字符（O0Il1|）"
            />
          </div>
        </div>
      </div>

      <div className="toolbox-actions">
        <button type="button" className="toolbox-btn primary" onClick={generate}>
          <KeyRound size={15} /> 生成密码
        </button>
        {copied ? <span className="toolbox-ok">已复制到剪贴板</span> : null}
      </div>
      {error ? <p className="toolbox-error">{error}</p> : null}
      <p className="toolbox-hint">使用 crypto.getRandomValues 逐位生成，保证每种启用的字符至少出现一次。</p>
    </div>
  );
}

/* ---------------- 文本工具 ---------------- */

type TextMode = "count" | "case" | "json" | "base64" | "url";

const TEXT_MODES: Array<{ id: TextMode; label: string; hint: string }> = [
  { id: "count", label: "字数统计", hint: "实时统计字符、中文、英文单词、行与段落。" },
  { id: "case", label: "大小写", hint: "整段转大写、小写或单词首字母大写。" },
  { id: "json", label: "JSON", hint: "校验并格式化或压缩 JSON 文本。" },
  { id: "base64", label: "Base64", hint: "UTF-8 文本与 Base64 互转。" },
  { id: "url", label: "URL 编解码", hint: "对 URL 或查询参数做百分号编码/解码。" }
];

function textStats(value: string) {
  const chars = [...value].length;
  const noSpace = value.replace(/\s/g, "").length;
  const cjk = (value.match(/[\u3400-\u9fff]/g) || []).length;
  const latinWords = (value.match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)*/g) || []).length;
  const lines = value ? value.split(/\r?\n/).length : 0;
  const paragraphs = value.trim() ? value.trim().split(/\n\s*\n/).length : 0;
  return [
    { label: "字符数", value: chars },
    { label: "不含空白", value: noSpace },
    { label: "中文字符", value: cjk },
    { label: "英文单词/数字", value: latinWords },
    { label: "行数", value: lines },
    { label: "段落数", value: paragraphs }
  ];
}

function base64Encode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64Decode(value: string): string {
  const binary = atob(value.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new TextDecoder().decode(bytes);
}

function TextTool() {
  const [mode, setMode] = useState<TextMode>("count");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const stats = useMemo(() => textStats(input), [input]);
  const current = TEXT_MODES.find((item) => item.id === mode) || TEXT_MODES[0];

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    []
  );

  const apply = (action: string) => {
    setError("");
    setCopied(false);
    try {
      if (action === "upper") setOutput(input.toUpperCase());
      else if (action === "lower") setOutput(input.toLowerCase());
      else if (action === "title") setOutput(input.replace(/\b([a-z])/g, (_match, letter: string) => letter.toUpperCase()));
      else if (action === "pretty") setOutput(JSON.stringify(JSON.parse(input), null, 2));
      else if (action === "minify") setOutput(JSON.stringify(JSON.parse(input)));
      else if (action === "encode64") setOutput(base64Encode(input));
      else if (action === "decode64") setOutput(base64Decode(input));
      else if (action === "encodeUrl") setOutput(encodeURIComponent(input));
      else if (action === "decodeUrl") setOutput(decodeURIComponent(input));
      else if (action === "swap") {
        setInput(output);
        setOutput(input);
      }
    } catch (err) {
      setOutput("");
      setError((err as Error)?.message || "转换失败，请检查输入内容");
    }
  };

  const copy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("复制失败，请手动选中结果复制");
    }
  };

  const actions =
    mode === "case"
      ? [
          { id: "upper", label: "全部大写" },
          { id: "lower", label: "全部小写" },
          { id: "title", label: "首字母大写" }
        ]
      : mode === "json"
        ? [
            { id: "pretty", label: "格式化" },
            { id: "minify", label: "压缩" }
          ]
        : mode === "base64"
          ? [
              { id: "encode64", label: "编码为 Base64" },
              { id: "decode64", label: "Base64 解码" }
            ]
          : mode === "url"
            ? [
                { id: "encodeUrl", label: "URL 编码" },
                { id: "decodeUrl", label: "URL 解码" }
              ]
            : [];

  return (
    <div className="toolbox-card toolbox-text-tool">
      <div className="toolbox-segmented" role="tablist" aria-label="文本工具模式">
        {TEXT_MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={mode === item.id}
            className={mode === item.id ? "is-active" : ""}
            onClick={() => {
              setMode(item.id);
              setOutput("");
              setError("");
              setCopied(false);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="toolbox-text-grid">
        <div className="toolbox-field">
          <label htmlFor="toolbox-text-input">输入文本</label>
          <textarea
            id="toolbox-text-input"
            className="toolbox-textarea toolbox-text-area"
            value={input}
            spellCheck={false}
            placeholder={mode === "json" ? "粘贴 JSON 文本…" : mode === "base64" ? "输入要编码/解码的文本…" : "在这里输入或粘贴文本…"}
            onChange={(event) => {
              setInput(event.target.value);
              setError("");
              setCopied(false);
              if (mode !== "count") setOutput("");
            }}
          />
        </div>
        {mode === "count" ? (
          <div className="toolbox-text-stats" aria-live="polite">
            {stats.map((item) => (
              <div key={item.label} className="toolbox-stat-card">
                <strong>{item.value}</strong>
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="toolbox-field">
            <label htmlFor="toolbox-text-output">结果</label>
            <textarea
              id="toolbox-text-output"
              className="toolbox-textarea toolbox-text-area"
              value={output}
              readOnly
              spellCheck={false}
              placeholder="点击下方按钮生成结果"
            />
          </div>
        )}
      </div>

      <div className="toolbox-actions">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className={"toolbox-btn" + (action.id === actions[0]?.id ? " primary" : "")}
            disabled={!input}
            onClick={() => apply(action.id)}
          >
            {action.label}
          </button>
        ))}
        {mode !== "count" ? (
          <>
            <button type="button" className="toolbox-btn" disabled={!output} onClick={() => apply("swap")}>
              结果 ↔ 输入
            </button>
            <button type="button" className="toolbox-btn" disabled={!output} onClick={() => void copy()}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "已复制" : "复制结果"}
            </button>
          </>
        ) : null}
        <button
          type="button"
          className="toolbox-btn"
          disabled={!input && !output}
          onClick={() => {
            setInput("");
            setOutput("");
            setError("");
            setCopied(false);
          }}
        >
          清空
        </button>
      </div>
      {error ? <p className="toolbox-error">{error}</p> : null}
      <p className="toolbox-hint">{current.hint} 所有处理都在本机完成，不会上传到网络。</p>
    </div>
  );
}

/* ---------------- 二维码 ---------------- */

function QrTool() {
  const [text, setText] = useState("https://");
  const [size, setSize] = useState("280");
  const [level, setLevel] = useState<"L" | "M" | "Q" | "H">("M");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const noticeTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    []
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const value = text.trim();
    if (!canvas) return;
    if (!value) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      setError("");
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const pixels = Number(size);
      QRCode.toCanvas(canvas, value, {
        width: pixels,
        margin: 2,
        errorCorrectionLevel: level,
        color: { dark: "#0f172a", light: "#ffffff" }
      })
        .then(() => {
          if (!cancelled) setError("");
        })
        .catch((err: unknown) => {
          if (!cancelled) setError((err as Error)?.message || "二维码生成失败，内容可能过长");
        });
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text, size, level]);

  const flash = (message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 1800);
  };

  const dataUrl = () => canvasRef.current?.toDataURL("image/png") || "";

  const copyImage = async () => {
    const url = dataUrl();
    if (!url || !text.trim()) return;
    const res = await window.bsub.writeClipboardImage?.(url);
    if (res?.ok) flash("已复制二维码图片");
    else setError(res?.error || "复制图片失败");
  };

  const savePng = async () => {
    const url = dataUrl();
    if (!url || !text.trim()) return;
    const res = await window.bsub.saveTextFile?.({
      content: url.split(",")[1] || "",
      filename: "二维码.png",
      encoding: "base64",
      filters: [{ name: "PNG 图片", extensions: ["png"] }]
    });
    if (res?.ok && res.data && "path" in res.data) flash("已保存 PNG");
    else if (res && !res.ok) setError(res.error || "保存失败");
  };

  return (
    <div className="toolbox-card toolbox-qr-tool">
      <div className="toolbox-qr-layout">
        <div className="toolbox-qr-preview">
          <canvas ref={canvasRef} className="toolbox-qr-canvas" aria-label="二维码预览" />
          {!text.trim() ? <span>输入内容后生成二维码</span> : null}
        </div>
        <div className="toolbox-qr-side">
          <div className="toolbox-field">
            <label htmlFor="toolbox-qr-text">内容（网址 / 文字 / 联系方式）</label>
            <textarea
              id="toolbox-qr-text"
              className="toolbox-textarea toolbox-qr-input"
              value={text}
              spellCheck={false}
              placeholder="https://example.com"
              onChange={(event) => {
                setText(event.target.value);
                setError("");
              }}
            />
          </div>
          <div className="toolbox-row">
            <div className="toolbox-field">
              <label htmlFor="toolbox-qr-size">图片尺寸</label>
              <select id="toolbox-qr-size" className="toolbox-select" value={size} onChange={(event) => setSize(event.target.value)}>
                <option value="200">200 px</option>
                <option value="280">280 px</option>
                <option value="360">360 px</option>
                <option value="480">480 px</option>
              </select>
            </div>
            <div className="toolbox-field">
              <label htmlFor="toolbox-qr-level">容错等级</label>
              <select id="toolbox-qr-level" className="toolbox-select" value={level} onChange={(event) => setLevel(event.target.value as "L" | "M" | "Q" | "H")}>
                <option value="L">L（7%）</option>
                <option value="M">M（15%）</option>
                <option value="Q">Q（25%）</option>
                <option value="H">H（30%，更抗污损）</option>
              </select>
            </div>
          </div>
          <div className="toolbox-actions">
            <button type="button" className="toolbox-btn primary" disabled={!text.trim()} onClick={() => void copyImage()}>
              <Copy size={14} /> 复制图片
            </button>
            <button type="button" className="toolbox-btn" disabled={!text.trim()} onClick={() => void savePng()}>
              保存 PNG
            </button>
            {notice ? <span className="toolbox-ok">{notice}</span> : null}
          </div>
        </div>
      </div>
      {error ? <p className="toolbox-error">{error}</p> : null}
      <p className="toolbox-hint">二维码完全在本机生成，不上传任何内容；内容过长时会提示并保持上一次有效结果。</p>
    </div>
  );
}

/* ---------------- 时间工具 ---------------- */

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatLocalDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function formatUtcDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}:${pad2(date.getUTCSeconds())} UTC`;
}

function toLocalInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function TimeTool() {
  const [now, setNow] = useState(() => Date.now());
  const [stampInput, setStampInput] = useState("");
  const [dateInput, setDateInput] = useState(() => toLocalInputValue(new Date()));
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    },
    []
  );

  const flash = (message: string) => {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 1600);
  };

  const copy = async (value: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      flash("已复制" + label);
    } catch {
      flash("复制失败");
    }
  };

  const parsedStamp = useMemo(() => {
    const raw = stampInput.trim();
    if (!/^-?\d+(\.\d+)?$/.test(raw)) return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) return null;
    // 10 位按秒，13 位按毫秒；其余按数值大小猜测，兼容负时间戳（1970 前）。
    const abs = Math.abs(value);
    const milliseconds = abs >= 1e11 ? value : value * 1000;
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? null : { milliseconds, date };
  }, [stampInput]);

  const parsedDate = useMemo(() => {
    if (!dateInput) return null;
    const timestamp = new Date(dateInput).getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }, [dateInput]);

  return (
    <div className="toolbox-card toolbox-time-tool">
      <div className="toolbox-time-now">
        <div>
          <span className="toolbox-label">当前时间</span>
          <strong>{formatLocalDateTime(now)}</strong>
          <small>{formatUtcDateTime(now)}</small>
        </div>
        <div className="toolbox-time-now-actions">
          <button type="button" className="toolbox-btn" onClick={() => void copy(String(Math.floor(now / 1000)), "秒级时间戳")}>
            复制秒级
          </button>
          <button type="button" className="toolbox-btn" onClick={() => void copy(String(now), "毫秒时间戳")}>
            复制毫秒
          </button>
        </div>
      </div>

      <div className="toolbox-time-grid">
        <div className="toolbox-time-panel">
          <h3>时间戳 → 日期</h3>
          <div className="toolbox-field">
            <label htmlFor="toolbox-time-stamp">Unix 时间戳（秒或毫秒）</label>
            <input
              id="toolbox-time-stamp"
              className="toolbox-input"
              value={stampInput}
              inputMode="numeric"
              spellCheck={false}
              placeholder="例如 1765790000 或 1765790000000"
              onChange={(event) => setStampInput(event.target.value)}
            />
          </div>
          <div className="toolbox-time-actions">
            <button type="button" className="toolbox-btn" onClick={() => setStampInput(String(Math.floor(now / 1000)))}>
              填入当前秒级
            </button>
            <button type="button" className="toolbox-btn" onClick={() => setStampInput(String(now))}>
              填入当前毫秒
            </button>
          </div>
          {parsedStamp ? (
            <div className="toolbox-time-result">
              <div><span>本地时间</span><strong>{formatLocalDateTime(parsedStamp.milliseconds)}</strong></div>
              <div><span>UTC 时间</span><strong>{formatUtcDateTime(parsedStamp.milliseconds)}</strong></div>
              <div><span>ISO 8601</span><strong>{parsedStamp.date.toISOString()}</strong></div>
              <div className="toolbox-time-result-actions">
                <button type="button" className="toolbox-btn" onClick={() => void copy(formatLocalDateTime(parsedStamp.milliseconds), "本地时间")}>复制本地</button>
                <button type="button" className="toolbox-btn" onClick={() => void copy(parsedStamp.date.toISOString(), "ISO 时间")}>复制 ISO</button>
              </div>
            </div>
          ) : stampInput.trim() ? (
            <p className="toolbox-error">请输入数字时间戳（秒或毫秒）。</p>
          ) : null}
        </div>

        <div className="toolbox-time-panel">
          <h3>日期 → 时间戳</h3>
          <div className="toolbox-field">
            <label htmlFor="toolbox-time-date">本地日期时间</label>
            <input
              id="toolbox-time-date"
              className="toolbox-input"
              type="datetime-local"
              step={1}
              value={dateInput}
              onChange={(event) => setDateInput(event.target.value)}
            />
          </div>
          <div className="toolbox-time-actions">
            <button type="button" className="toolbox-btn" onClick={() => setDateInput(toLocalInputValue(new Date()))}>
              现在
            </button>
            <button type="button" className="toolbox-btn" onClick={() => setDateInput(toLocalInputValue(new Date(Date.now() + 24 * 3600 * 1000)))}>
              明天此刻
            </button>
          </div>
          {parsedDate !== null ? (
            <div className="toolbox-time-result">
              <div><span>秒级时间戳</span><strong>{Math.floor(parsedDate / 1000)}</strong></div>
              <div><span>毫秒时间戳</span><strong>{parsedDate}</strong></div>
              <div><span>UTC 时间</span><strong>{formatUtcDateTime(parsedDate)}</strong></div>
              <div className="toolbox-time-result-actions">
                <button type="button" className="toolbox-btn" onClick={() => void copy(String(Math.floor(parsedDate / 1000)), "秒级时间戳")}>复制秒级</button>
                <button type="button" className="toolbox-btn" onClick={() => void copy(String(parsedDate), "毫秒时间戳")}>复制毫秒</button>
              </div>
            </div>
          ) : (
            <p className="toolbox-hint">请选择日期时间。</p>
          )}
        </div>
      </div>
      {notice ? <p className="toolbox-ok">{notice}</p> : null}
      <p className="toolbox-hint">时间换算按本机时区显示本地时间，同时提供 UTC 与 ISO 8601；不联网校时。</p>
    </div>
  );
}

/* ---------------- 自定义工具表单 ---------------- */

interface CustomDraft {
  name: string;
  kind: CustomKind;
  wheelOptions: string;
  randomMin: string;
  randomMax: string;
  randomCount: string;
  randomUnique: boolean;
  diceCount: string;
  coinCount: string;
  passwordLength: string;
  passwordLower: boolean;
  passwordUpper: boolean;
  passwordDigits: boolean;
  passwordSymbols: boolean;
  passwordExclude: boolean;
}

function defaultDraft(): CustomDraft {
  return {
    name: "",
    kind: "wheel",
    wheelOptions: "今天吃什么\n随便走走\n看部电影",
    randomMin: "1",
    randomMax: "100",
    randomCount: "5",
    randomUnique: true,
    diceCount: "2",
    coinCount: "1",
    passwordLength: "16",
    passwordLower: true,
    passwordUpper: true,
    passwordDigits: true,
    passwordSymbols: false,
    passwordExclude: true
  };
}

interface CodeDraft {
  name: string;
  description: string;
  html: string;
}

function defaultCodeDraft(): CodeDraft {
  return { name: "", description: "", html: CODE_TOOL_STARTER };
}

function CodeToolDialog({
  draft,
  error,
  editing,
  onPatch,
  onClose,
  onSave
}: {
  draft: CodeDraft;
  error: string;
  editing: boolean;
  onPatch: (patch: Partial<CodeDraft>) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="toolbox-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="toolbox-modal toolbox-code-modal"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <div className="toolbox-modal-head">
          <h2>
            <Code2 size={17} /> {editing ? "编辑代码工具" : "新建代码工具"}
          </h2>
          <button type="button" className="toolbox-win-btn" title="关闭" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <p className="toolbox-custom-hint">
          自己写 HTML / CSS / JavaScript，保存后在本机沙箱 iframe 里运行，不接触 Node 或应用数据。
        </p>
        <div className="toolbox-field">
          <label htmlFor="toolbox-code-name">工具名称</label>
          <input
            id="toolbox-code-name"
            className="toolbox-input"
            value={draft.name}
            maxLength={40}
            autoFocus
            placeholder="例如：番茄钟 / 单位换算"
            onChange={(event) => onPatch({ name: event.target.value })}
          />
        </div>
        <div className="toolbox-field">
          <label htmlFor="toolbox-code-desc">说明（可选）</label>
          <input
            id="toolbox-code-desc"
            className="toolbox-input"
            value={draft.description}
            maxLength={120}
            placeholder="这个工具做什么"
            onChange={(event) => onPatch({ description: event.target.value })}
          />
        </div>
        <div className="toolbox-field">
          <label htmlFor="toolbox-code-html">HTML（可包含内联 CSS / JS）</label>
          <textarea
            id="toolbox-code-html"
            className="toolbox-textarea toolbox-code-editor"
            value={draft.html}
            spellCheck={false}
            onChange={(event) => onPatch({ html: event.target.value })}
          />
        </div>
        {error ? <p className="toolbox-error">{error}</p> : null}
        <div className="toolbox-modal-foot">
          <button type="button" className="toolbox-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="toolbox-btn primary">
            <Plus size={15} /> {editing ? "保存修改" : "保存并运行"}
          </button>
        </div>
      </form>
    </div>
  );
}

function draftOfTool(tool: CustomTool): CustomDraft {
  const draft = defaultDraft();
  draft.name = tool.name;
  draft.kind = tool.kind;
  if (tool.kind === "wheel") draft.wheelOptions = (tool.options || []).join("\n");
  if (tool.kind === "random") {
    draft.randomMin = String(tool.min ?? 1);
    draft.randomMax = String(tool.max ?? 100);
    draft.randomCount = String(tool.count ?? 5);
    draft.randomUnique = tool.unique !== false;
  }
  if (tool.kind === "dice") draft.diceCount = String(tool.count ?? 2);
  if (tool.kind === "coin") draft.coinCount = String(tool.count ?? 1);
  if (tool.kind === "password") {
    draft.passwordLength = String(tool.length ?? 16);
    draft.passwordLower = tool.lower !== false;
    draft.passwordUpper = tool.upper !== false;
    draft.passwordDigits = tool.digits !== false;
    draft.passwordSymbols = tool.symbols === true;
    draft.passwordExclude = tool.excludeAmbiguous !== false;
  }
  return draft;
}

function CustomToolDialog({
  draft,
  error,
  editing,
  onPatch,
  onClose,
  onSave
}: {
  draft: CustomDraft;
  error: string;
  editing: boolean;
  onPatch: (patch: Partial<CustomDraft>) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="toolbox-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form
        className="toolbox-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="toolbox-custom-title"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <div className="toolbox-modal-head">
          <h2 id="toolbox-custom-title">
            <Sparkles size={17} /> {editing ? "编辑快捷工具" : "新建快捷工具"}
          </h2>
          <button
            type="button"
            className="toolbox-win-btn"
            title="关闭"
            aria-label="关闭快捷工具表单"
            onClick={onClose}
          >
            <X size={15} />
          </button>
          </div>

          <p className="toolbox-custom-hint">
            这里保存的是内置工具的快捷参数（例如固定选项的转盘、固定范围的随机数），不是可执行代码。
            需要自己写界面或逻辑，请使用「插件」。
            <button type="button" className="toolbox-link" onClick={() => void window.bsub.openSettings?.()}>
              打开插件设置
            </button>
          </p>

          <div className="toolbox-field">
          <label htmlFor="toolbox-custom-name">快捷名称</label>
          <input
            id="toolbox-custom-name"
            className="toolbox-input"
            value={draft.name}
            maxLength={24}
            autoFocus
            placeholder="例如：今天吃什么"
            onChange={(event) => onPatch({ name: event.target.value })}
          />
        </div>

        <div className="toolbox-field">
          <label htmlFor="toolbox-custom-kind">内置类型</label>
          <select
            id="toolbox-custom-kind"
            className="toolbox-select"
            value={draft.kind}
            onChange={(event) => onPatch({ kind: event.target.value as CustomKind })}
          >
            {CUSTOM_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {CUSTOM_KIND_META[kind].label}
              </option>
            ))}
          </select>
        </div>

        {draft.kind === "wheel" ? (
          <div className="toolbox-field">
            <label htmlFor="toolbox-custom-wheel">转盘选项（每行一个，至少 2 个）</label>
            <textarea
              id="toolbox-custom-wheel"
              className="toolbox-textarea"
              value={draft.wheelOptions}
              onChange={(event) => onPatch({ wheelOptions: event.target.value })}
              spellCheck={false}
            />
          </div>
        ) : null}

        {draft.kind === "random" ? (
          <>
            <div className="toolbox-form-grid">
              <div className="toolbox-field">
                <label htmlFor="toolbox-custom-random-min">最小值</label>
                <input
                  id="toolbox-custom-random-min"
                  className="toolbox-input"
                  type="number"
                  step={1}
                  value={draft.randomMin}
                  onChange={(event) => onPatch({ randomMin: event.target.value })}
                />
              </div>
              <div className="toolbox-field">
                <label htmlFor="toolbox-custom-random-max">最大值</label>
                <input
                  id="toolbox-custom-random-max"
                  className="toolbox-input"
                  type="number"
                  step={1}
                  value={draft.randomMax}
                  onChange={(event) => onPatch({ randomMax: event.target.value })}
                />
              </div>
              <div className="toolbox-field">
                <label htmlFor="toolbox-custom-random-count">个数</label>
                <input
                  id="toolbox-custom-random-count"
                  className="toolbox-input"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={draft.randomCount}
                  onChange={(event) => onPatch({ randomCount: event.target.value })}
                />
              </div>
            </div>
            <Toggle
              checked={draft.randomUnique}
              onChange={(value) => onPatch({ randomUnique: value })}
              label="不允许重复"
            />
          </>
        ) : null}

        {draft.kind === "dice" ? (
          <div className="toolbox-field">
            <label htmlFor="toolbox-custom-dice">骰子数量（1–6）</label>
            <input
              id="toolbox-custom-dice"
              className="toolbox-input"
              type="number"
              min={1}
              max={6}
              step={1}
              value={draft.diceCount}
              onChange={(event) => onPatch({ diceCount: event.target.value })}
            />
          </div>
        ) : null}

        {draft.kind === "coin" ? (
          <div className="toolbox-field">
            <label htmlFor="toolbox-custom-coin">每次抛几枚（1–20）</label>
            <input
              id="toolbox-custom-coin"
              className="toolbox-input"
              type="number"
              min={1}
              max={20}
              step={1}
              value={draft.coinCount}
              onChange={(event) => onPatch({ coinCount: event.target.value })}
            />
          </div>
        ) : null}

        {draft.kind === "password" ? (
          <>
            <div className="toolbox-field">
              <label htmlFor="toolbox-custom-password-length">密码长度（8–64）</label>
              <input
                id="toolbox-custom-password-length"
                className="toolbox-input"
                type="number"
                min={8}
                max={64}
                step={1}
                value={draft.passwordLength}
                onChange={(event) => onPatch({ passwordLength: event.target.value })}
              />
            </div>
            <div className="toolbox-toggle-grid">
              <Toggle
                checked={draft.passwordLower}
                onChange={(value) => onPatch({ passwordLower: value })}
                label="小写字母"
              />
              <Toggle
                checked={draft.passwordUpper}
                onChange={(value) => onPatch({ passwordUpper: value })}
                label="大写字母"
              />
              <Toggle
                checked={draft.passwordDigits}
                onChange={(value) => onPatch({ passwordDigits: value })}
                label="数字"
              />
              <Toggle
                checked={draft.passwordSymbols}
                onChange={(value) => onPatch({ passwordSymbols: value })}
                label="符号"
              />
              <Toggle
                checked={draft.passwordExclude}
                onChange={(value) => onPatch({ passwordExclude: value })}
                label="排除易混淆字符"
              />
            </div>
          </>
        ) : null}

        {error ? <p className="toolbox-error">{error}</p> : null}

        <div className="toolbox-modal-foot">
          <button type="button" className="toolbox-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="toolbox-btn primary">
              <Plus size={15} /> {editing ? "保存修改" : "保存快捷工具"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ---------------- 窗口主组件 ---------------- */

export function ToolboxWindow({ embedded = false }: { embedded?: boolean }) {
  const [customTools, setCustomTools] = useState<CustomTool[]>(loadCustomTools);
  const [codeTools, setCodeTools] = useState<CodeTool[]>(loadCodeTools);
  const [activeId, setActiveId] = useState<string>(() => {
    try {
      return localStorage.getItem("toolbox-active") || "calculator";
    } catch {
      return "calculator";
    }
  });
  const [customOpen, setCustomOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeEditingId, setCodeEditingId] = useState<string | null>(null);
  const [codeDraft, setCodeDraft] = useState<CodeDraft>(defaultCodeDraft);
  const [codeReload, setCodeReload] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomDraft>(defaultDraft);
  const [formError, setFormError] = useState("");
  const [order, setOrder] = useState<string[]>(() => loadStringList(ORDER_KEY));
  const [hidden, setHidden] = useState<string[]>(() => loadStringList(HIDDEN_KEY));
  const [manageTools, setManageTools] = useState(false);
  const [draggingTool, setDraggingTool] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify(customTools));
    } catch (error) {
      console.warn("[toolbox] 保存自定义工具失败:", error);
    }
  }, [customTools]);

  useEffect(() => {
    saveCodeTools(codeTools);
  }, [codeTools]);

  useEffect(() => {
    try {
      localStorage.setItem(ORDER_KEY, JSON.stringify(order));
    } catch {
      // 存不下不影响本次使用
    }
  }, [order]);

  useEffect(() => {
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    } catch {
      // 存不下不影响本次使用
    }
  }, [hidden]);

  const allToolIds = useMemo(
    () => [
      ...BUILTIN_KINDS,
      ...customTools.map((tool) => "custom:" + tool.id),
      ...codeTools.map((tool) => "code:" + tool.id)
    ],
    [codeTools, customTools]
  );
  const orderedToolIds = useMemo(
    () => normalizeToolOrder(order, allToolIds),
    [allToolIds, order]
  );
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);

  useEffect(() => {
    if (manageTools || !hiddenSet.has(activeId)) return;
    const fallback = orderedToolIds.find((id) => !hiddenSet.has(id));
    if (fallback) setActiveId(fallback);
  }, [activeId, hiddenSet, manageTools, orderedToolIds]);

  // 记住上次使用的工具（包括自定义工具/代码工具）；切换随身视图后回来不会重置到计算器。
  useEffect(() => {
    if (!allToolIds.includes(activeId)) {
      const fallback = orderedToolIds.find((id) => !hiddenSet.has(id)) || orderedToolIds[0];
      if (fallback) setActiveId(fallback);
      return;
    }
    try {
      localStorage.setItem("toolbox-active", activeId);
    } catch {
      // 忽略本地存储限制
    }
  }, [activeId, allToolIds, hiddenSet, orderedToolIds]);

  const activeCustom = activeId.startsWith("custom:")
    ? customTools.find((tool) => "custom:" + tool.id === activeId) ?? null
      : null;
  const activeCode = activeId.startsWith("code:")
    ? codeTools.find((tool) => "code:" + tool.id === activeId) ?? null
    : null;
  const activeKind: ToolKind | "code" = activeCode
    ? "code"
    : activeCustom
    ? activeCustom.kind
    : isToolKind(activeId)
      ? activeId
      : "calculator";
  const meta = activeCode
    ? { name: activeCode.name, hint: activeCode.description || "自己编写的工具" }
    : TOOL_META[activeKind as ToolKind];

  const openCustomForm = (tool?: CustomTool) => {
    setEditingId(tool ? tool.id : null);
    setDraft(tool ? draftOfTool(tool) : defaultDraft());
    setFormError("");
    setCustomOpen(true);
  };

  const deleteCustom = (tool: CustomTool) => {
    if (!window.confirm("确定删除「" + tool.name + "」吗？")) return;
    setCustomTools((previous) => previous.filter((item) => item.id !== tool.id));
    if (activeId === "custom:" + tool.id) setActiveId(tool.kind);
  };

  const openCodeForm = (tool?: CodeTool) => {
    setCodeEditingId(tool ? tool.id : null);
    setCodeDraft(
      tool
        ? { name: tool.name, description: tool.description, html: tool.html }
        : defaultCodeDraft()
    );
    setFormError("");
    setCodeOpen(true);
  };

  const saveCode = () => {
    const problem = validateCodeTool(codeDraft.name, codeDraft.html);
    if (problem) {
      setFormError(problem);
      return;
    }
    if (!codeEditingId && codeTools.length >= 20) {
      setFormError("代码工具最多保存 20 个");
      return;
    }
    const previous = codeEditingId
      ? codeTools.find((tool) => tool.id === codeEditingId)
      : null;
    const tool: CodeTool = {
      id: previous?.id ?? createId(),
      name: codeDraft.name.trim().slice(0, 40),
      description: codeDraft.description.trim().slice(0, 120),
      html: codeDraft.html,
      createdAt: previous?.createdAt ?? Date.now()
    };
    setCodeTools((current) =>
      codeEditingId
        ? current.map((item) => (item.id === codeEditingId ? tool : item))
        : [tool, ...current]
    );
    setActiveId("code:" + tool.id);
    setCodeReload((value) => value + 1);
    setCodeOpen(false);
    setCodeEditingId(null);
  };

  const deleteCode = (tool: CodeTool) => {
    if (!window.confirm("确定删除「" + tool.name + "」吗？")) return;
    setCodeTools((current) => current.filter((item) => item.id !== tool.id));
    if (activeId === "code:" + tool.id) setActiveId("calculator");
  };

  const toggleToolHidden = (id: string) => {
    setHidden((current) => {
      const next = current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id];
      if (next.includes(activeId) && id === activeId) {
        const fallback = orderedToolIds.find((item) => item !== id && !next.includes(item));
        if (fallback) setActiveId(fallback);
      }
      return next;
    });
  };

  const moveToolItem = (dragged: string, target: string, after: boolean) => {
    setOrder((current) => moveToolInOrder(current, allToolIds, dragged, target, after));
  };

  const showAllTools = () => setHidden([]);

  const patchDraft = (patch: Partial<CustomDraft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
    setFormError("");
  };

  const saveCustom = () => {
    const name = draft.name.trim();
    if (!name) {
      setFormError("请填写快捷名称");
      return;
    }
    if (!editingId && customTools.length >= 50) {
      setFormError("自定义工具最多保存 50 个");
      return;
    }
    const previous = editingId ? customTools.find((item) => item.id === editingId) : null;
    const tool: CustomTool = {
      id: previous?.id ?? createId(),
      name: name.slice(0, 24),
      kind: draft.kind,
      createdAt: previous?.createdAt ?? Date.now()
    };

    if (draft.kind === "wheel") {
      const seen = new Set<string>();
      const options: string[] = [];
      for (const line of draft.wheelOptions.split(/\r?\n/)) {
        const value = line.trim();
        if (!value || seen.has(value)) continue;
        seen.add(value);
        options.push(value);
        if (options.length >= 24) break;
      }
      if (options.length < 2) {
        setFormError("转盘至少需要两个不同的选项");
        return;
      }
      tool.options = options;
    }

    if (draft.kind === "random") {
      const low = parseInteger(draft.randomMin);
      const high = parseInteger(draft.randomMax);
      const amount = parseInteger(draft.randomCount);
      if (low === null || high === null) {
        setFormError("请输入整数的最小值和最大值");
        return;
      }
      if (low > high) {
        setFormError("最小值不能大于最大值");
        return;
      }
      if (amount === null || amount < 1 || amount > 100) {
        setFormError("个数需在 1 到 100 之间");
        return;
      }
      const range = high - low + 1;
      if (!Number.isSafeInteger(range) || range <= 0 || range > MAX_RANDOM_RANGE) {
        setFormError("范围过大，最多支持 2^32 个整数");
        return;
      }
      if (draft.randomUnique && amount > range) {
        setFormError("不允许重复时，个数不能超过范围内的整数总数");
        return;
      }
      tool.min = low;
      tool.max = high;
      tool.count = amount;
      tool.unique = draft.randomUnique;
    }

    if (draft.kind === "dice") {
      const amount = parseInteger(draft.diceCount);
      if (amount === null || amount < 1 || amount > 6) {
        setFormError("骰子数量需在 1 到 6 之间");
        return;
      }
      tool.count = amount;
    }

    if (draft.kind === "coin") {
      const amount = parseInteger(draft.coinCount);
      if (amount === null || amount < 1 || amount > 20) {
        setFormError("硬币数量需在 1 到 20 之间");
        return;
      }
      tool.count = amount;
    }

    if (draft.kind === "password") {
      const length = parseInteger(draft.passwordLength);
      if (length === null || length < 8 || length > 64) {
        setFormError("密码长度需在 8 到 64 之间");
        return;
      }
      if (!draft.passwordLower && !draft.passwordUpper && !draft.passwordDigits && !draft.passwordSymbols) {
        setFormError("至少启用一种字符");
        return;
      }
      tool.length = length;
      tool.lower = draft.passwordLower;
      tool.upper = draft.passwordUpper;
      tool.digits = draft.passwordDigits;
      tool.symbols = draft.passwordSymbols;
      tool.excludeAmbiguous = draft.passwordExclude;
    }

    setCustomTools((current) =>
      editingId
        ? current.map((item) => (item.id === editingId ? tool : item))
        : [tool, ...current]
    );
    setActiveId("custom:" + tool.id);
    setCustomOpen(false);
    setEditingId(null);
  };

  const renderTool = () => {
    if (activeKind === "code" && activeCode) {
      return (
        <div className="toolbox-code-run">
          <div className="toolbox-code-bar">
            <span>沙箱运行 · 不支持 Node / 应用数据</span>
            <span className="toolbox-bar-spacer" />
            <button type="button" className="toolbox-btn" onClick={() => setCodeReload((value) => value + 1)}>
              <RotateCw size={13} /> 刷新
            </button>
            <button type="button" className="toolbox-btn" onClick={() => openCodeForm(activeCode)}>
              <Pencil size={13} /> 编辑
            </button>
          </div>
          <iframe
            key={activeCode.id + ":" + codeReload}
            className="toolbox-code-frame"
            title={activeCode.name}
            sandbox="allow-scripts allow-forms allow-modals"
            srcDoc={activeCode.html}
          />
        </div>
      );
    }
    switch (activeKind) {
      case "calculator":
        return <CalculatorTool key={activeId} keyboardEnabled={!customOpen} />;
      case "color":
        return <ColorCardTool key={activeId} />;
      case "wheel":
        return <WheelTool key={activeId} preset={activeCustom ?? undefined} />;
      case "random":
        return <RandomTool key={activeId} preset={activeCustom ?? undefined} />;
      case "dice":
        return <DiceTool key={activeId} preset={activeCustom ?? undefined} />;
      case "coin":
        return <CoinTool key={activeId} preset={activeCustom ?? undefined} />;
      case "password":
        return <PasswordTool key={activeId} preset={activeCustom ?? undefined} />;
      case "text":
        return <TextTool key={activeId} />;
      case "qr":
        return <QrTool key={activeId} />;
      case "time":
        return <TimeTool key={activeId} />;
      case "diagram":
        return <DiagramTool key={activeId} />;
      case "games":
        return <GamesTool key={activeId} />;
      default:
        return null;
    }
    };

  const renderToolRow = (
    id: string,
    label: string,
    hint: string,
    icon: ReactNode,
    extra?: ReactNode
  ) => {
    const isHidden = hiddenSet.has(id);
    if (!manageTools && isHidden) return null;
    const active = activeId === id;
    return (
      <div
        key={id}
        className={
          "toolbox-nav-row" +
          (active ? " is-active" : "") +
          (isHidden ? " is-hidden" : "") +
          (draggingTool === id ? " is-dragging" : "")
        }
        draggable={manageTools}
        onDragStart={() => setDraggingTool(id)}
        onDragEnd={() => setDraggingTool(null)}
        onDragOver={(event) => {
          if (!draggingTool || draggingTool === id) return;
          event.preventDefault();
        }}
        onDrop={(event) => {
          if (!draggingTool || draggingTool === id) return;
          event.preventDefault();
          const rect = event.currentTarget.getBoundingClientRect();
          // 工具条始终是单行横向排列，按水平中线判断插入位置。
          const after = event.clientX > rect.left + rect.width / 2;
          moveToolItem(draggingTool, id, after);
          setDraggingTool(null);
        }}
      >
        {manageTools ? (
          <span className="toolbox-nav-grip" title="拖动调整顺序" aria-hidden>
            <GripVertical size={12} />
          </span>
        ) : null}
        <button
          type="button"
          className="toolbox-nav-item"
          title={hint}
          onClick={() => setActiveId(id)}
        >
          {icon}
          <span className="toolbox-nav-label">{label}</span>
        </button>
        {manageTools ? (
          <button
            type="button"
            className="toolbox-nav-eye"
            title={isHidden ? "显示「" + label + "」" : "隐藏「" + label + "」"}
            aria-label={isHidden ? "显示" + label : "隐藏" + label}
            onClick={() => toggleToolHidden(id)}
          >
            {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
        ) : null}
        {extra}
      </div>
    );
  };

  return (
    <div className={'toolbox' + (embedded ? ' is-embedded' : '')}>
      {!embedded ? (
      <header className="toolbox-bar">
        <div className="toolbox-brand">
          <Wrench size={16} aria-hidden />
          <span>小工具</span>
        </div>
        <span className="toolbox-bar-sub">摸鱼 / 日常</span>
        <span className="toolbox-bar-spacer" />
        <button
          type="button"
          className="toolbox-win-btn is-close"
          title="关闭"
          aria-label="关闭小工具窗口"
          onClick={() => window.close()}
        >
          <X size={16} />
        </button>
      </header>
      ) : null}

      <div className="toolbox-body">
        <aside className="toolbox-side">
          <div className="toolbox-side-group">
            <span className="toolbox-side-label">
              工具
              <button
                type="button"
                className={"toolbox-manage-btn" + (manageTools ? " is-active" : "")}
                title="管理显示与顺序"
                onClick={() => setManageTools((value) => !value)}
              >
                {manageTools ? "完成" : "管理"}
              </button>
            </span>
            <div className="toolbox-side-list">
              {orderedToolIds
                .filter((id) => isToolKind(id))
                .map((id) => {
                  const kind = id as ToolKind;
                  return renderToolRow(
                    kind,
                    TOOL_META[kind].name,
                    manageTools ? TOOL_META[kind].hint + "（可拖动排序）" : TOOL_META[kind].hint,
                    <ToolIcon kind={kind} size={14} />
                  );
                })}
            </div>
          </div>

          <div className="toolbox-side-group">
            <span className="toolbox-side-label">我的工具</span>
            <div className="toolbox-side-list">
                {customTools.length === 0 && codeTools.length === 0 ? (
                  <span className="toolbox-side-empty">还没有自定义工具</span>
                ) : (
                  orderedToolIds
                    .filter((id) => id.startsWith("custom:") || id.startsWith("code:"))
                    .map((id) => {
                      if (id.startsWith("code:")) {
                        const tool = codeTools.find((item) => "code:" + item.id === id);
                        if (!tool) return null;
                        return renderToolRow(
                          id,
                          tool.name,
                          tool.description || "自己编写的 HTML 工具",
                          <Code2 size={14} />,
                          <>
                            <button
                              type="button"
                              className="toolbox-nav-edit"
                              title={"编辑「" + tool.name + "」"}
                              aria-label={"编辑" + tool.name}
                              onClick={() => openCodeForm(tool)}
                            >
                              <Pencil size={12} />
                            </button>
                            <button
                              type="button"
                              className="toolbox-nav-delete"
                              title={"删除「" + tool.name + "」"}
                              aria-label={"删除" + tool.name}
                              onClick={() => deleteCode(tool)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        );
                      }
                      const tool = customTools.find((item) => "custom:" + item.id === id);
                      if (!tool) return null;
                    return renderToolRow(
                      id,
                      tool.name,
                      tool.name + " · " + CUSTOM_KIND_META[tool.kind].label,
                        <ToolIcon kind={tool.kind} size={14} />,
                      <>
                        <button
                          type="button"
                          className="toolbox-nav-edit"
                          title={"编辑「" + tool.name + "」"}
                          aria-label={"编辑" + tool.name}
                          onClick={() => openCustomForm(tool)}
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="toolbox-nav-delete"
                          title={"删除「" + tool.name + "」"}
                          aria-label={"删除" + tool.name}
                          onClick={() => deleteCustom(tool)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    );
                  })
              )}
              {(customTools.length > 0 || codeTools.length > 0) &&
                !manageTools &&
                orderedToolIds
                  .filter((id) => id.startsWith("custom:") || id.startsWith("code:"))
                  .every((id) => hiddenSet.has(id)) ? (
                <span className="toolbox-side-empty">自定义工具已全部隐藏</span>
              ) : null}
            </div>
          </div>

          <div className="toolbox-side-foot">
            {manageTools && hidden.length > 0 ? (
              <button type="button" className="toolbox-manage-btn" onClick={showAllTools}>
                显示全部
              </button>
            ) : null}
              <button type="button" className="toolbox-new-btn primary" onClick={() => openCodeForm()}>
                <Code2 size={14} /> 新建代码工具
              </button>
              <button type="button" className="toolbox-new-btn" onClick={() => openCustomForm()}>
                <Plus size={14} /> 新建快捷工具
              </button>
          </div>
        </aside>

        <main className="toolbox-main">
          <div className="toolbox-main-inner">
            <header className="toolbox-head">
                <span className="toolbox-head-icon">
                  {activeCode ? <Code2 size={20} /> : <ToolIcon kind={activeKind as ToolKind} size={20} />}
              </span>
              <div className="toolbox-head-text">
                <h1>{activeCustom ? activeCustom.name : meta.name}</h1>
                <p>
                  {activeCustom
                      ? "快捷工具 · 基于「" + meta.name + "」，选择后以保存的参数作为初始值。"
                    : meta.hint}
                </p>
              </div>
            </header>
            <div className="toolbox-work">{renderTool()}</div>
          </div>
        </main>
      </div>

      {customOpen ? (
        <CustomToolDialog
          draft={draft}
          error={formError}
          editing={Boolean(editingId)}
          onPatch={patchDraft}
          onClose={() => {
            setCustomOpen(false);
            setEditingId(null);
          }}
          onSave={saveCustom}
        />
      ) : null}
      {codeOpen ? (
        <CodeToolDialog
          draft={codeDraft}
          error={formError}
          editing={Boolean(codeEditingId)}
          onPatch={(patch) => {
            setCodeDraft((current) => ({ ...current, ...patch }));
            setFormError("");
          }}
          onClose={() => {
            setCodeOpen(false);
            setCodeEditingId(null);
          }}
          onSave={saveCode}
        />
      ) : null}
    </div>
  );
}
