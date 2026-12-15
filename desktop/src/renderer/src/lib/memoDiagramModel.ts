import { parseMermaidFlowchart } from './memoDiagram';
import type { DiagramDirection, DiagramEdge, DiagramNode, DiagramShape, DiagramArrow } from './memoDiagram';

/** 思维导图节点（树形）。 */
export interface MindNode {
  id: string;
  label: string;
  children: MindNode[];
}

export interface MindLayoutNode {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

export interface MindLayoutEdge {
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MindLayout {
  width: number;
  height: number;
  nodes: MindLayoutNode[];
  edges: MindLayoutEdge[];
}

export interface FlowDraft {
  direction: DiagramDirection;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}

export type DiagramDraft =
  | { kind: 'flowchart'; flow: FlowDraft }
  | { kind: 'mindmap'; mind: MindNode };

let mindSeq = 0;
export function newMindId(): string {
  mindSeq += 1;
  return `mind-${mindSeq}`;
}

function cleanMindLabel(raw: string): string {
  let text = String(raw || '').trim();
  // Mermaid 允许 root((中心主题)) / A[说明] 这种「节点 id + 形状」写法；只保留形状里的文字。
  text = text.replace(/^(?:root|[A-Za-z_][\w-]*)(?=\(\(|\(|\[|\{\{)/, '').trim();
  const pairs: Array<[string, string]> = [['((', '))'], ['{{', '}}'], ['[[', ']]'], ['(', ')'], ['[', ']'], ['{', '}']];
  for (const [open, close] of pairs) {
    if (text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(open.length, -close.length).trim();
      break;
    }
  }
  return text.replace(/^(["'`])([\s\S]*)\1$/, '$2').replace(/\s+/g, ' ').trim() || '未命名';
}

/** 解析 Mermaid mindmap 的缩进树；忽略样式行，遇到不支持的结构尽量保留为普通节点。 */
export function parseMindmap(source: string): MindNode | null {
  const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
  let root: MindNode | null = null;
  const stack: Array<{ indent: number; node: MindNode }> = [];
  for (const raw of lines) {
    const line = raw.replace(/\t/g, '  ');
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (/^mindmap\b/i.test(trimmed)) continue;
    if (/^(?:classDef|class|style|::icon|:::)\b/i.test(trimmed)) continue;
    const indent = line.length - line.trimStart().length;
    const node: MindNode = { id: newMindId(), label: cleanMindLabel(trimmed), children: [] };
    if (!root) {
      root = node;
      stack.push({ indent, node });
      continue;
    }
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1]?.node || root;
    parent.children.push(node);
    stack.push({ indent, node });
  }
  return root;
}

function cleanMindSourceLabel(label: string): string {
  return String(label || '未命名').replace(/[\r\n]+/g, ' ').replace(/[()[\]{}]/g, '').trim() || '未命名';
}

/** 树 → Mermaid mindmap 文本；根节点用 ((...)) 包裹，子节点按缩进表达层级。 */
export function mindmapToSource(root: MindNode): string {
  const lines = ['mindmap'];
  const walk = (node: MindNode, depth: number, isRoot: boolean) => {
    const label = cleanMindSourceLabel(node.label);
    lines.push('  '.repeat(depth) + (isRoot ? `((${label}))` : label));
    for (const child of node.children) walk(child, depth + 1, false);
  };
  walk(root, 1, true);
  return lines.join('\n');
}

function mindNodeSize(node: MindNode, depth: number): { width: number; height: number } {
  const units = [...node.label].reduce((sum, ch) => sum + (/[\u4e00-\u9fff]/.test(ch) ? 1 : 0.58), 0);
  const width = Math.max(depth === 0 ? 96 : 72, Math.min(224, Math.ceil(units * 14) + (depth === 0 ? 34 : 28)));
  return { width, height: depth === 0 ? 44 : 34 };
}

/** 水平树布局：叶子按顺序纵向排列，父节点居中于子节点；连线用贝塞尔曲线在节点之间连接。 */
export function layoutMindmap(root: MindNode): MindLayout {
  const padding = 18;
  const gapX = 54;
  const gapY = 12;
  const items: Array<{ node: MindNode; depth: number; size: { width: number; height: number }; children: Array<{ node: MindNode; depth: number; size: { width: number; height: number }; children: unknown[] }> } > = [];
  const maxWidthByDepth: number[] = [];
  const visit = (node: MindNode, depth: number): { node: MindNode; depth: number; size: { width: number; height: number }; children: unknown[] } => {
    const size = mindNodeSize(node, depth);
    maxWidthByDepth[depth] = Math.max(maxWidthByDepth[depth] || 0, size.width);
    return { node, depth, size, children: node.children.map((child) => visit(child, depth + 1)) };
  };
  const rootEntry = visit(root, 0);
  const xByDepth: number[] = [];
  let cursorX = padding;
  for (let depth = 0; depth < maxWidthByDepth.length; depth += 1) {
    xByDepth[depth] = cursorX;
    cursorX += (maxWidthByDepth[depth] || 80) + gapX;
  }
  let cursorY = padding;
  const boxes = new Map<string, MindLayoutNode>();
  const computeY = (entry: { node: MindNode; depth: number; size: { width: number; height: number }; children: unknown[] }): number => {
    const children = entry.children as Array<typeof entry>;
    if (!children.length) {
      const center = cursorY + entry.size.height / 2;
      cursorY += entry.size.height + gapY;
      boxes.set(entry.node.id, {
        id: entry.node.id, label: entry.node.label, depth: entry.depth,
        x: xByDepth[entry.depth], y: center - entry.size.height / 2, ...entry.size
      });
      return center;
    }
    const centers = children.map(computeY);
    const center = (centers[0] + centers[centers.length - 1]) / 2;
    boxes.set(entry.node.id, {
      id: entry.node.id, label: entry.node.label, depth: entry.depth,
      x: xByDepth[entry.depth], y: center - entry.size.height / 2, ...entry.size
    });
    return center;
  };
  computeY(rootEntry as never);
  void items;
  const nodes = [...boxes.values()];
  const edges: MindLayoutEdge[] = [];
  const walkEdges = (entry: { node: MindNode; depth: number; children: unknown[] }) => {
    const parent = boxes.get(entry.node.id);
    if (!parent) return;
    for (const child of entry.children as Array<typeof entry>) {
      const childBox = boxes.get(child.node.id);
      if (childBox) {
        edges.push({
          from: entry.node.id, to: child.node.id,
          x1: parent.x + parent.width, y1: parent.y + parent.height / 2,
          x2: childBox.x, y2: childBox.y + childBox.height / 2
        });
      }
      walkEdges(child);
    }
  };
  walkEdges(rootEntry as never);
  return {
    width: Math.ceil(cursorX - gapX + padding),
    height: Math.ceil(Math.max(0, cursorY - gapY + padding)),
    nodes,
    edges
  };
}

export function defaultFlowDraft(): FlowDraft {
  return {
    direction: 'LR',
    nodes: [
      { id: 'A', label: '开始', shape: 'rect', tone: 'default' },
      { id: 'B', label: '要做吗？', shape: 'diamond', tone: 'default' },
      { id: 'C', label: '行动', shape: 'round', tone: 'default' },
      { id: 'D', label: '结束', shape: 'round', tone: 'default' }
    ],
    edges: [
      { from: 'A', to: 'B', label: '', style: 'solid', arrow: true },
      { from: 'B', to: 'C', label: '是', style: 'solid', arrow: true },
      { from: 'B', to: 'D', label: '否', style: 'solid', arrow: true }
    ]
  };
}

export function defaultMindDraft(): MindNode {
  return {
    id: newMindId(), label: '中心主题',
    children: [
      { id: newMindId(), label: '分支一', children: [{ id: newMindId(), label: '要点 A', children: [] }, { id: newMindId(), label: '要点 B', children: [] }] },
      { id: newMindId(), label: '分支二', children: [] }
    ]
  };
}

function sanitizeFlowLabel(label: string): string {
  return String(label || '未命名').replace(/[\r\n]+/g, ' ').replace(/[[\]{}()]/g, '').trim() || '未命名';
}

function wrapNode(node: DiagramNode): string {
  const label = sanitizeFlowLabel(node.label);
  if (node.shape === 'diamond') return `${node.id}{${label}}`;
  if (node.shape === 'circle') return `${node.id}((${label}))`;
  if (node.shape === 'round') return `${node.id}(${label})`;
  return `${node.id}[${label}]`;
}

function edgeToken(style: DiagramArrow, arrow: boolean): string {
  if (style === 'dashed') return arrow ? '-.->' : '-.-';
  if (style === 'thick') return arrow ? '==>' : '===';
  return arrow ? '-->' : '---';
}

/** 流程图草稿 → Mermaid 文本（节点 + 连线），供渲染器与笔记 block 使用。 */
export function flowDraftToSource(flow: FlowDraft): string {
  const lines = [`flowchart ${flow.direction}`];
  for (const node of flow.nodes) lines.push(`  ${wrapNode(node)}`);
  for (const edge of flow.edges) {
    const label = String(edge.label || '').replace(/[|\r\n]/g, ' ').trim();
    lines.push(`  ${edge.from} ${edgeToken(edge.style, edge.arrow)}${label ? `|${label}|` : ''} ${edge.to}`);
  }
  return lines.join('\n');
}

/** 解析已有图表源码：mindmap 走树解析，其余按流程图解析；失败时返回默认流程图。 */
export function parseDiagramDraft(source: string): DiagramDraft {
  const text = String(source || '').trim();
  if (/^mindmap\b/i.test(text)) {
    const mind = parseMindmap(text);
    if (mind) return { kind: 'mindmap', mind };
    return { kind: 'mindmap', mind: defaultMindDraft() };
  }
  const graph = parseMermaidFlowchart(text);
  if (graph && graph.nodes.length) {
    return {
      kind: 'flowchart',
      flow: { direction: graph.direction === 'TD' ? 'TB' : graph.direction, nodes: graph.nodes, edges: graph.edges }
    };
  }
  return { kind: 'flowchart', flow: defaultFlowDraft() };
}

export function draftToSource(draft: DiagramDraft): string {
  return draft.kind === 'mindmap' ? mindmapToSource(draft.mind) : flowDraftToSource(draft.flow);
}

/** 新建导图时给根节点改名用（保留子节点）。 */
export function withMindLabel(root: MindNode, label: string): MindNode {
  return { ...root, label };
}

export function createFlowNode(existing: DiagramNode[], label: string, shape: DiagramShape = 'rect'): DiagramNode {
  let n = existing.length + 1;
  let id = `N${n}`;
  const used = new Set(existing.map((node) => node.id));
  while (used.has(id)) { n += 1; id = `N${n}`; }
  return { id, label, shape, tone: 'default' };
}

export interface MindFlatItem {
  node: MindNode;
  depth: number;
  parentId: string | null;
}

/** 深度优先展开树，供导图编辑器按缩进列出节点。 */
export function flattenMind(root: MindNode): MindFlatItem[] {
  const items: MindFlatItem[] = [];
  const walk = (node: MindNode, depth: number, parentId: string | null) => {
    items.push({ node, depth, parentId });
    for (const child of node.children) walk(child, depth + 1, node.id);
  };
  walk(root, 0, null);
  return items;
}

export function updateMindLabel(root: MindNode, id: string, label: string): MindNode {
  if (root.id === id) return { ...root, label };
  return { ...root, children: root.children.map((child) => updateMindLabel(child, id, label)) };
}

export function addMindChild(root: MindNode, parentId: string, label = '新分支', id = newMindId()): MindNode {
  const child: MindNode = { id, label, children: [] };
  const walk = (node: MindNode): MindNode => {
    if (node.id === parentId) return { ...node, children: [...node.children, child] };
    return { ...node, children: node.children.map(walk) };
  };
  return walk(root);
}

/** 在目标节点后面添加同级节点；目标为根时退化为添加子节点。 */
export function addMindSibling(root: MindNode, targetId: string, label = '新分支', id = newMindId()): MindNode {
  if (root.id === targetId) return addMindChild(root, root.id, label, id);
  const sibling: MindNode = { id, label, children: [] };
  const walk = (node: MindNode): MindNode => {
    const index = node.children.findIndex((child) => child.id === targetId);
    if (index >= 0) {
      const children = [...node.children];
      children.splice(index + 1, 0, sibling);
      return { ...node, children };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return walk(root);
}

/** 删除非根节点及其整棵子树。 */
export function removeMindNode(root: MindNode, id: string): MindNode {
  if (root.id === id) return root;
  const walk = (node: MindNode): MindNode => ({
    ...node,
    children: node.children.filter((child) => child.id !== id).map(walk)
  });
  return walk(root);
}
