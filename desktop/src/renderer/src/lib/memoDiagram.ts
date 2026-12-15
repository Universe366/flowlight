/**
 * 轻量 Mermaid 流程图解析与布局：支持 flowchart/graph 的 LR/RL/TB/BT、
 * 常用节点形状、实线/虚线/粗线、箭头与 |标签|。不引入额外依赖，
 * 解析失败时由渲染层把原始代码交还给代码块。
 */

export type DiagramDirection = 'LR' | 'RL' | 'TB' | 'TD' | 'BT';
export type DiagramShape = 'rect' | 'round' | 'diamond' | 'circle';
export type DiagramArrow = 'solid' | 'dashed' | 'thick';
export type DiagramTone = 'default' | 'accent' | 'warn' | 'ok' | 'muted';

export interface DiagramNode {
  id: string;
  label: string;
  shape: DiagramShape;
  tone: DiagramTone;
}

export interface DiagramEdge {
  from: string;
  to: string;
  label: string;
  style: DiagramArrow;
  arrow: boolean;
}

export interface DiagramGraph {
  direction: DiagramDirection;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export interface DiagramBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

export interface DiagramLayout {
  direction: DiagramDirection;
  width: number;
  height: number;
  nodes: DiagramBox[];
  edges: Array<DiagramEdge & { x1: number; y1: number; x2: number; y2: number; cx: number; cy: number }>;
}

const STYLE_CLASS: Record<string, DiagramTone> = {
  default: 'default',
  accent: 'accent',
  primary: 'accent',
  blue: 'accent',
  warn: 'warn',
  orange: 'warn',
  red: 'warn',
  ok: 'ok',
  green: 'ok',
  muted: 'muted',
  grey: 'muted',
  gray: 'muted'
};

function cleanLabel(raw: string): string {
  return raw
    .trim()
    .replace(/^(["'`])([\s\S]*)\1$/, '$2')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shapeOf(wrapper: string): { shape: DiagramShape; inner: string } {
  const text = wrapper.trim();
  if (text.startsWith('((') && text.endsWith('))')) return { shape: 'circle', inner: text.slice(2, -2) };
  if (text.startsWith('([') && text.endsWith('])')) return { shape: 'round', inner: text.slice(2, -2) };
  if (text.startsWith('[') && text.endsWith(']')) return { shape: 'rect', inner: text.slice(1, -1) };
  if (text.startsWith('(') && text.endsWith(')')) return { shape: 'round', inner: text.slice(1, -1) };
  if (text.startsWith('{') && text.endsWith('}')) return { shape: 'diamond', inner: text.slice(1, -1) };
  return { shape: 'rect', inner: text };
}

function normalizeArrowSyntax(line: string): string {
  return line
    .replace(/\s+--\s*([^->|]+?)\s*-->\s+/g, ' -->|$1| ')
    .replace(/\s+-\.[\s]*([^.|]+?)\s*\.->\s+/g, ' -.->|$1| ')
    .replace(/\s+==\s*([^=>|]+?)\s*==>\s+/g, ' ==>|$1| ');
}

/** 解析第一个 flowchart/graph 区块；没有有效节点时返回 null。 */
export function parseMermaidFlowchart(source: string): DiagramGraph | null {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  let direction: DiagramDirection = 'TB';
  let started = false;
  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  const classNames = new Map<string, string>();

  const ensureNode = (id: string, wrapper = ''): DiagramNode => {
    const existing = nodes.get(id);
    if (wrapper) {
      const { shape, inner } = shapeOf(wrapper);
      const label = cleanLabel(inner) || id;
      if (existing) {
        existing.label = label;
        existing.shape = shape;
      } else {
        nodes.set(id, { id, label, shape, tone: 'default' });
      }
    } else if (!existing) {
      nodes.set(id, { id, label: id, shape: 'rect', tone: 'default' });
    }
    return nodes.get(id)!;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%%')) continue;
    const header = /^(?:flowchart|graph)(?:-elk)?(?:\s+(LR|RL|TB|TD|BT))?\b/i.exec(line);
    if (header) {
      direction = ((header[1] || 'TB').toUpperCase() as DiagramDirection) || 'TB';
      started = true;
      continue;
    }
    if (!started) continue;
    if (/^(?:subgraph|end)\b/i.test(line)) continue;
    const classDef = /^classDef\s+(\w+)\s+([\s\S]+)$/i.exec(line);
    if (classDef) {
      const tone = /fill\s*:\s*#?(\w+)/i.exec(classDef[2])?.[1]?.toLowerCase() || '';
      if (STYLE_CLASS[tone]) classNames.set(classDef[1], STYLE_CLASS[tone]);
      else if (/accent|blue|primary/i.test(classDef[2])) classNames.set(classDef[1], 'accent');
      else if (/red|orange|warn/i.test(classDef[2])) classNames.set(classDef[1], 'warn');
      else if (/green|ok/i.test(classDef[2])) classNames.set(classDef[1], 'ok');
      else if (/gray|grey|muted/i.test(classDef[2])) classNames.set(classDef[1], 'muted');
      continue;
    }
    const classLine = /^class\s+([\w,-]+)\s+(\w+)\s*;?$/.exec(line);
    if (classLine) {
      const tone = STYLE_CLASS[classLine[2].toLowerCase()] || 'default';
      for (const id of classLine[1].split(',')) {
        const node = nodes.get(id.trim());
        if (node) node.tone = tone;
      }
      continue;
    }
    if (/^(?:style|linkStyle|click)\b/i.test(line)) continue;

    const normalized = normalizeArrowSyntax(line).replace(/\s*;\s*$/, '');
    const tokenPattern = /\s*(?:(-->|---|-\.->|-\.-|==>|===)(?:\s*\|([^|]*)\||\s*\|([^|]*)\|)?|([A-Za-z0-9_\u4e00-\u9fa5-]+)(\(\([^)]*\)\)|\[\([^\]]*\)\]|\[[^\]]*\]|\([^)]*\)|\{[^}]*\})?)/gu;
    let cursor = 0;
    let previous: DiagramNode | null = null;
    let pending: { style: DiagramArrow; label: string; arrow: boolean } | null = null;
    let matchedAny = false;
    let match: RegExpExecArray | null;
    while ((match = tokenPattern.exec(normalized)) !== null) {
      if (match.index > cursor && normalized.slice(cursor, match.index).trim()) {
        matchedAny = false;
        break;
      }
      cursor = tokenPattern.lastIndex;
      if (match[1]) {
        const token = match[1];
        const dashed = token.startsWith('-.');
        const thick = token.startsWith('==');
        pending = {
          style: dashed ? 'dashed' : thick ? 'thick' : 'solid',
          arrow: token.endsWith('>'),
          label: cleanLabel(match[2] || match[3] || '')
        };
        matchedAny = true;
        continue;
      }
      if (!match[4]) continue;
      const node = ensureNode(match[4], match[5] || '');
      if (previous && pending) {
        edges.push({
          from: previous.id,
          to: node.id,
          label: pending.label,
          style: pending.style,
          arrow: pending.arrow
        });
      }
      previous = node;
      pending = null;
      matchedAny = true;
    }
    if (!matchedAny) continue;
  }

  for (const [id, className] of classNames) {
    const node = nodes.get(id);
    if (node) node.tone = STYLE_CLASS[className] || 'default';
  }
  if (!nodes.size) return null;
  return { direction, nodes: [...nodes.values()], edges };
}

function nodeSize(node: DiagramNode): { width: number; height: number } {
  const chars = Math.max(2, [...node.label].reduce((sum, ch) => sum + (/[\u4e00-\u9fff]/.test(ch) ? 1 : 0.58), 0));
  const textWidth = Math.max(48, Math.ceil(chars * 15));
  if (node.shape === 'diamond') return { width: Math.max(96, textWidth + 42), height: 58 };
  if (node.shape === 'circle') return { width: Math.max(76, textWidth + 30), height: 46 };
  if (node.shape === 'round') return { width: Math.max(72, textWidth + 30), height: 40 };
  return { width: Math.max(72, textWidth + 28), height: 38 };
}

function clipToBox(box: DiagramBox, towardX: number, towardY: number): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = towardX - cx;
  const dy = towardY - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  const halfW = box.width / 2 + (box.id ? 0 : 0);
  const halfH = box.height / 2;
  const scale = Math.min(dx ? halfW / Math.abs(dx) : Infinity, dy ? halfH / Math.abs(dy) : Infinity);
  return { x: cx + dx * scale, y: cy + dy * scale };
}

/** 分层布局：LR/RL 按列排，TB/BT 按行排；节点过少或未知方向也能得到稳定结果。 */
export function layoutDiagram(graph: DiagramGraph): DiagramLayout {
  const depth = new Map<string, number>();
  for (const node of graph.nodes) depth.set(node.id, 0);
  for (let round = 0; round < graph.nodes.length; round += 1) {
    let changed = false;
    for (const edge of graph.edges) {
      if (!depth.has(edge.from) || !depth.has(edge.to)) continue;
      const next = Math.min(graph.nodes.length - 1, (depth.get(edge.from) || 0) + 1);
      if (next > (depth.get(edge.to) || 0)) {
        depth.set(edge.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  // 有环时上面的迭代会把节点推到最大层；把没有入边的环外节点拉回 0 层，避免整图倾斜。
  const incoming = new Set(graph.edges.map((edge) => edge.to));
  for (const node of graph.nodes) {
    if (!incoming.has(node.id)) depth.set(node.id, 0);
  }
  // 没有根节点（强连通）时只保留第一个节点为 0 层。
  if (graph.nodes.length && !graph.nodes.some((node) => depth.get(node.id) === 0)) {
    depth.set(graph.nodes[0].id, 0);
  }

  const horizontal = graph.direction === 'LR' || graph.direction === 'RL';
  const reverse = graph.direction === 'RL' || graph.direction === 'BT';
  const maxDepth = Math.max(0, ...graph.nodes.map((node) => depth.get(node.id) || 0));
  const layers: DiagramNode[][] = Array.from({ length: maxDepth + 1 }, () => []);
  for (const node of graph.nodes) layers[depth.get(node.id) || 0].push(node);
  for (const layer of layers) layer.sort((a, b) => a.id.localeCompare(b.id));

  const gapMain = horizontal ? 72 : 58;
  const gapCross = horizontal ? 24 : 26;
  const sizes = new Map<string, { width: number; height: number }>();
  for (const node of graph.nodes) sizes.set(node.id, nodeSize(node));

  const layerMain: number[] = [];
  const layerCross: number[] = [];
  let mainTotal = 0;
  for (const layer of layers) {
    const mainSize = Math.max(
      0,
      ...layer.map((node) => {
        const size = sizes.get(node.id)!;
        return horizontal ? size.width : size.height;
      })
    );
    const crossSize = layer.reduce((sum, node, index) => {
      const size = sizes.get(node.id)!;
      return sum + (horizontal ? size.height : size.width) + (index ? gapCross : 0);
    }, 0);
    layerMain.push(mainSize);
    layerCross.push(crossSize);
    mainTotal += mainSize + (mainTotal ? gapMain : 0);
  }
  const maxCross = Math.max(0, ...layerCross);
  const padding = 18;
  const boxes = new Map<string, DiagramBox>();
  let mainCursor = padding;
  layers.forEach((layer, layerIndex) => {
    const crossTotal = layerCross[layerIndex];
    let crossCursor = padding + (maxCross - crossTotal) / 2;
    const mainSize = layerMain[layerIndex];
    for (const node of layer) {
      const size = sizes.get(node.id)!;
      let mainPos = mainCursor + (mainSize - (horizontal ? size.width : size.height)) / 2;
      const crossPos = crossCursor;
      if (reverse) {
        mainPos = padding + (mainTotal - (mainPos - padding) - (horizontal ? size.width : size.height));
      }
      boxes.set(node.id, {
        id: node.id,
        width: size.width,
        height: size.height,
        depth: layerIndex,
        x: horizontal ? mainPos : crossPos,
        y: horizontal ? crossPos : mainPos
      });
      crossCursor += (horizontal ? size.height : size.width) + gapCross;
    }
    mainCursor += mainSize + gapMain;
  });

  const width = horizontal ? (mainTotal ? padding * 2 + mainTotal : 0) : maxCross + padding * 2;
  const height = horizontal ? maxCross + padding * 2 : mainTotal ? padding * 2 + mainTotal : 0;
  const edgeLayouts = graph.edges
    .filter((edge) => boxes.has(edge.from) && boxes.has(edge.to))
    .map((edge) => {
      const from = boxes.get(edge.from)!;
      const to = boxes.get(edge.to)!;
      const fromCenter = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
      const toCenter = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
      const start = clipToBox(from, toCenter.x, toCenter.y);
      const end = clipToBox(to, fromCenter.x, fromCenter.y);
      return {
        ...edge,
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        cx: (start.x + end.x) / 2,
        cy: (start.y + end.y) / 2
      };
    });

  return {
    direction: graph.direction,
    width: Math.ceil(width),
    height: Math.ceil(height),
    nodes: graph.nodes.map((node) => boxes.get(node.id)!).filter(Boolean),
    edges: edgeLayouts
  };
}
