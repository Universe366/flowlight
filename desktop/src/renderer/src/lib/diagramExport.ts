import { layoutDiagram, parseMermaidFlowchart } from './memoDiagram';
import type { DiagramNode } from './memoDiagram';
import { layoutMindmap, parseMindmap } from './memoDiagramModel';
import type { MindNode } from './memoDiagramModel';

export type DiagramExportFormat = 'svg' | 'png' | 'md' | 'mermaid' | 'opml' | 'json';

const FONT = "'Segoe UI', 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif";

function esc(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function svgOpen(width: number, height: number, label: string): string[] {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`,
    `<style>text { font-family: ${FONT}; }</style>`
  ];
}

function flowNodeMarkup(node: DiagramNode, box: { x: number; y: number; width: number; height: number }): string {
  const tone = node.tone || 'default';
  const fills: Record<string, { fill: string; stroke: string }> = {
    default: { fill: '#ffffff', stroke: '#94a3b8' },
    accent: { fill: '#e0efff', stroke: '#3b82f6' },
    warn: { fill: '#fff5e6', stroke: '#d98a2b' },
    ok: { fill: '#e8f7ef', stroke: '#3f9a67' },
    muted: { fill: '#f1f5f9', stroke: '#cbd5e1' }
  };
  const paint = fills[tone] || fills.default;
  const style = `fill="${paint.fill}" stroke="${paint.stroke}" stroke-width="1.6"`;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  if (node.shape === 'diamond') {
    return `<polygon points="${cx},${box.y} ${box.x + box.width},${cy} ${cx},${box.y + box.height} ${box.x},${cy}" ${style}/>`;
  }
  if (node.shape === 'circle') {
    return `<ellipse cx="${cx}" cy="${cy}" rx="${box.width / 2}" ry="${box.height / 2}" ${style}/>`;
  }
  return `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${node.shape === 'round' ? box.height / 2 : 9}" ${style}/>`;
}

/** 生成带内联样式的独立 SVG 文本，可保存为图片或在画布中栅格化。 */
export function diagramToSvg(source: string): { svg: string; width: number; height: number; label: string } | null {
  const text = String(source || '');
  if (/^\s*mindmap\b/i.test(text)) {
    const root = parseMindmap(text);
    if (!root) return null;
    const layout = layoutMindmap(root);
    const parts = svgOpen(layout.width, layout.height, '思维导图：' + root.label);
    for (const edge of layout.edges) {
      const bend = Math.max(24, (edge.x2 - edge.x1) * 0.48);
      parts.push(
        `<path d="M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} C ${(edge.x1 + bend).toFixed(1)} ${edge.y1.toFixed(1)}, ${(edge.x2 - bend).toFixed(1)} ${edge.y2.toFixed(1)}, ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}" fill="none" stroke="#8fb4ea" stroke-width="1.8"/>`
      );
    }
    for (const node of layout.nodes) {
      const rootNode = node.depth === 0;
      const branch = node.depth === 1;
      const fill = rootNode ? '#3b82f6' : branch ? '#e3efff' : '#ffffff';
      const stroke = rootNode ? '#3b82f6' : branch ? '#9ec5ff' : '#d7e0ec';
      const labelFill = rootNode ? '#ffffff' : '#1e293b';
      parts.push(
        `<rect x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}" rx="${rootNode ? 16 : 10}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
        `<text x="${node.x + node.width / 2}" y="${node.y + node.height / 2 + 4}" text-anchor="middle" font-size="12" font-weight="600" fill="${labelFill}">${esc(node.label)}</text>`
      );
    }
    parts.push('</svg>');
    return { svg: parts.join('\n'), width: layout.width, height: layout.height, label: root.label };
  }

  const graph = parseMermaidFlowchart(text);
  if (!graph || !graph.nodes.length) return null;
  const layout = layoutDiagram(graph);
  const labels = new Map(graph.nodes.map((node) => [node.id, node]));
  const markerId = 'diagram-arrow-export';
  const parts = svgOpen(layout.width, layout.height, '流程图：' + graph.nodes.map((node) => node.label).join('，'));
  parts.push(
    `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#64748b"/></marker></defs>`
  );
  for (const edge of layout.edges) {
    const dash = edge.style === 'dashed' ? ' stroke-dasharray="5 4"' : '';
    const strokeWidth = edge.style === 'thick' ? '2.6' : '1.6';
    const marker = edge.arrow ? ` marker-end="url(#${markerId})"` : '';
    parts.push(
      `<path d="M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} L ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}" fill="none" stroke="#64748b" stroke-width="${strokeWidth}"${dash}${marker}/>`
    );
    if (edge.label) {
      const width = Math.max(30, edge.label.length * 12.4 + 16);
      parts.push(
        `<rect x="${(edge.cx - width / 2).toFixed(1)}" y="${(edge.cy - 9).toFixed(1)}" width="${width.toFixed(1)}" height="18" rx="5" fill="#f8fafc" stroke="#cbd5e1"/>`,
        `<text x="${edge.cx.toFixed(1)}" y="${(edge.cy + 4).toFixed(1)}" text-anchor="middle" font-size="10" fill="#475569">${esc(edge.label)}</text>`
      );
    }
  }
  for (const box of layout.nodes) {
    const node = labels.get(box.id);
    if (!node) continue;
    parts.push(
      flowNodeMarkup(node, box),
      `<text x="${box.x + box.width / 2}" y="${box.y + box.height / 2 + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="#1e293b">${esc(node.label)}</text>`
    );
  }
  parts.push('</svg>');
  return { svg: parts.join('\n'), width: layout.width, height: layout.height, label: graph.nodes[0]?.label || '流程图' };
}

/** 思维导图 → Markdown 大纲。 */
export function mindmapToMarkdown(root: MindNode): string {
  const lines = ['# ' + root.label];
  const walk = (node: MindNode, depth: number) => {
    for (const child of node.children) {
      lines.push('  '.repeat(depth) + '- ' + child.label);
      walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return lines.join('\n');
}

/** 思维导图 → OPML（可导入 XMind / MindManager 等）。 */
export function mindmapToOpml(root: MindNode): string {
  const walk = (node: MindNode, depth: number): string[] => {
    const pad = '  '.repeat(depth);
    const open = `${pad}<outline text="${esc(node.label)}"`;
    if (!node.children.length) return [open + '/>'];
    return [open + '>', ...node.children.flatMap((child) => walk(child, depth + 1)), `${pad}</outline>`];
  };
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${esc(root.label)}</title>`,
    '  </head>',
    '  <body>',
    ...walk(root, 2),
    '  </body>',
    '</opml>'
  ].join('\n');
}

/** 流程图 → Markdown（mermaid 代码块）。 */
export function flowchartToMarkdown(source: string): string {
  return ['# 流程图', '', '\x60\x60\x60mermaid', source, '\x60\x60\x60'].join('\n');
}

/** 通过 SVG → Canvas 栅格化为 PNG（返回 base64，不含 data URL 前缀）。 */
export async function svgToPngBase64(svg: string, scale = 2): Promise<string> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('SVG 渲染失败'));
      image.src = url;
    });
    const width = image.naturalWidth || image.width || 800;
    const height = image.naturalHeight || image.height || 600;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前环境不支持导出 PNG');
    ctx.scale(scale, scale);
    ctx.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL('image/png').split(',')[1] || '';
  } finally {
    URL.revokeObjectURL(url);
  }
}
