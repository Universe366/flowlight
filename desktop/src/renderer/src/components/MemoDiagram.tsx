import { useMemo } from 'react';
import { layoutDiagram, parseMermaidFlowchart } from '../lib/memoDiagram';
import type { DiagramShape, DiagramTone } from '../lib/memoDiagram';

function shapeElement(shape: DiagramShape, node: { x: number; y: number; width: number; height: number }, tone: DiagramTone, key: string) {
  const className = 'md-diagram-node is-' + tone;
  if (shape === 'diamond') {
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    const points = [
      `${cx},${node.y}`,
      `${node.x + node.width},${cy}`,
      `${cx},${node.y + node.height}`,
      `${node.x},${cy}`
    ].join(' ');
    return <polygon key={key} className={className} points={points} />;
  }
  if (shape === 'circle') {
    return (
      <ellipse
        key={key}
        className={className}
        cx={node.x + node.width / 2}
        cy={node.y + node.height / 2}
        rx={node.width / 2}
        ry={node.height / 2}
      />
    );
  }
  return (
    <rect
      key={key}
      className={className}
      x={node.x}
      y={node.y}
      width={node.width}
      height={node.height}
      rx={shape === 'round' ? node.height / 2 : 9}
    />
  );
}

/** 预览里的 ```mermaid 流程图：解析不了就退回普通代码块。 */
export function MemoDiagram({ source }: { source: string }) {
  const result = useMemo(() => {
    const graph = parseMermaidFlowchart(source);
    if (!graph) return null;
    return { graph, layout: layoutDiagram(graph) };
  }, [source]);

  if (!result || !result.layout.nodes.length) {
    return (
      <pre className="md-code md-diagram-fallback">
        <code>{source}</code>
      </pre>
    );
  }
  const { graph, layout } = result;
  const labels = new Map(graph.nodes.map((node) => [node.id, node]));
  return (
    <div className="md-diagram" role="img" aria-label={'流程图：' + graph.nodes.map((node) => node.label).join('，')}>
      <svg
        className="md-diagram-svg"
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width={layout.width}
        height={layout.height}
        role="presentation"
      >
        <defs>
          <marker id="md-diagram-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className="md-diagram-arrowhead" />
          </marker>
        </defs>
        {layout.edges.map((edge, index) => (
          <g key={`edge-${index}`} className={'md-diagram-edge is-' + edge.style}>
            <path
              d={`M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} L ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}`}
              markerEnd={edge.arrow ? 'url(#md-diagram-arrow)' : undefined}
            />
            {edge.label ? (
              <g className="md-diagram-edge-label">
                <rect
                  x={edge.cx - Math.max(15, edge.label.length * 6.2 + 8)}
                  y={edge.cy - 9}
                  width={Math.max(30, edge.label.length * 12.4 + 16)}
                  height={18}
                  rx={5}
                />
                <text x={edge.cx} y={edge.cy + 4} textAnchor="middle">
                  {edge.label}
                </text>
              </g>
            ) : null}
          </g>
        ))}
        {layout.nodes.map((box) => {
          const node = labels.get(box.id);
          if (!node) return null;
          return (
            <g key={`node-${box.id}`} className="md-diagram-node-group">
              {shapeElement(node.shape, box, node.tone, `shape-${box.id}`)}
              <text
                className="md-diagram-label"
                x={box.x + box.width / 2}
                y={box.y + box.height / 2 + 4}
                textAnchor="middle"
              >
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
