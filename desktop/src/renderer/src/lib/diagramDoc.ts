import { layoutDiagram } from './memoDiagram';
import type { DiagramArrow, DiagramBox, DiagramDirection, DiagramShape, DiagramTone } from './memoDiagram';
import { layoutMindmap, mindmapToSource, flowDraftToSource, parseDiagramDraft } from './memoDiagramModel';
import type { MindNode } from './memoDiagramModel';

export type DiagramLayoutMode = 'mindmap' | 'flowchart';

export interface DocNode {
  id: string;
  label: string;
  shape: DiagramShape;
  tone: DiagramTone;
}

export interface DocEdge {
  from: string;
  to: string;
  label: string;
  style: DiagramArrow;
  arrow: boolean;
}

/** 流程图与思维导图共用的图文档：节点 + 连线，同一份数据可切换两种自动布局。 */
export interface DiagramDoc {
  layout: DiagramLayoutMode;
  direction: DiagramDirection;
  nodes: DocNode[];
  edges: DocEdge[];
}

export interface DocLayoutEdge {
  from: string;
  to: string;
  label: string;
  style: DiagramArrow;
  arrow: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
}

export interface DocLayout {
  width: number;
  height: number;
  nodes: DiagramBox[];
  edges: DocLayoutEdge[];
}

export function nextDocNodeId(nodes: DocNode[]): string {
  const used = new Set(nodes.map((node) => node.id));
  let index = nodes.length + 1;
  while (used.has(`n${index}`)) index += 1;
  return `n${index}`;
}

export function createBlankDoc(layout: DiagramLayoutMode = 'mindmap'): DiagramDoc {
  const root: DocNode = { id: 'n1', label: '中心主题', shape: 'round', tone: 'default' };
  return {
    layout,
    direction: 'LR',
    nodes: [root],
    edges: layout === 'mindmap' ? [] : []
  };
}

function treeToDoc(root: MindNode): DiagramDoc {
  const nodes: DocNode[] = [];
  const edges: DocEdge[] = [];
  let seq = 0;
  const walk = (node: MindNode, parentId: string | null, depth: number) => {
    seq += 1;
    const id = `n${seq}`;
    nodes.push({ id, label: node.label, shape: depth === 0 ? 'round' : 'rect', tone: 'default' });
    if (parentId) edges.push({ from: parentId, to: id, label: '', style: 'solid', arrow: false });
    node.children.forEach((child) => walk(child, id, depth + 1));
  };
  walk(root, null, 0);
  return { layout: 'mindmap', direction: 'LR', nodes, edges };
}

export function docFromSource(source: string): DiagramDoc {
  const draft = parseDiagramDraft(source || '');
  if (draft.kind === 'mindmap') return treeToDoc(draft.mind);
  return {
    layout: 'flowchart',
    direction: draft.flow.direction,
    nodes: draft.flow.nodes.map((node) => ({ id: node.id, label: node.label, shape: node.shape, tone: node.tone || 'default' })),
    edges: draft.flow.edges.map((edge) => ({ ...edge, label: edge.label || '', style: edge.style || 'solid', arrow: edge.arrow !== false }))
  };
}

export function treeFromDoc(doc: DiagramDoc): MindNode {
  const labels = new Map(doc.nodes.map((node) => [node.id, node.label]));
  const children = new Map<string, string[]>();
  const incoming = new Set<string>();
  for (const edge of doc.edges) {
    if (!labels.has(edge.from) || !labels.has(edge.to) || edge.from === edge.to) continue;
    const list = children.get(edge.from) || [];
    if (!list.includes(edge.to)) list.push(edge.to);
    children.set(edge.from, list);
    incoming.add(edge.to);
  }
  const rootId = doc.nodes.find((node) => !incoming.has(node.id))?.id || doc.nodes[0]?.id || 'n1';
  const visited = new Set<string>();
  const build = (id: string, depth: number): MindNode => {
    visited.add(id);
    if (depth > 50) return { id, label: labels.get(id) || '未命名', children: [] };
    const kids = (children.get(id) || []).filter((child) => !visited.has(child));
    return { id, label: labels.get(id) || '未命名', children: kids.map((child) => build(child, depth + 1)) };
  };
  const root = build(rootId, 0);
  // 散落在图里、从根不可达的节点挂到根下，避免切换导图布局时丢节点。
  for (const node of doc.nodes) {
    if (!visited.has(node.id)) root.children.push(build(node.id, 1));
  }
  return root;
}

export function docToSource(doc: DiagramDoc): string {
  if (doc.layout === 'mindmap') return mindmapToSource(treeFromDoc(doc));
  return flowDraftToSource({
    direction: doc.direction,
    nodes: doc.nodes.map((node) => ({ id: node.id, label: node.label, shape: node.shape, tone: node.tone })),
    edges: doc.edges.map((edge) => ({ ...edge }))
  });
}

export function layoutDoc(doc: DiagramDoc): DocLayout {
  if (doc.layout === 'mindmap') {
    const layout = layoutMindmap(treeFromDoc(doc));
    return {
      width: Math.max(1, layout.width),
      height: Math.max(1, layout.height),
      nodes: layout.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, width: node.width, height: node.height, depth: node.depth })),
      edges: layout.edges.map((edge) => ({
        from: edge.from, to: edge.to, label: '', style: 'solid', arrow: false,
        x1: edge.x1, y1: edge.y1, x2: edge.x2, y2: edge.y2,
        cx: (edge.x1 + edge.x2) / 2, cy: (edge.y1 + edge.y2) / 2
      }))
    };
  }
  const graph = {
    direction: doc.direction,
    nodes: doc.nodes.map((node) => ({ id: node.id, label: node.label, shape: node.shape, tone: node.tone })),
    edges: doc.edges.map((edge) => ({ ...edge }))
  };
  const layout = layoutDiagram(graph);
  return {
    width: Math.max(1, layout.width),
    height: Math.max(1, layout.height),
    nodes: layout.nodes.map((node) => ({ id: node.id, x: node.x, y: node.y, width: node.width, height: node.height, depth: node.depth })),
    edges: layout.edges.map((edge) => ({
      from: edge.from, to: edge.to,
      label: edge.label || '', style: edge.style || 'solid', arrow: edge.arrow !== false,
      x1: edge.x1, y1: edge.y1, x2: edge.x2, y2: edge.y2, cx: edge.cx, cy: edge.cy
    }))
  };
}
