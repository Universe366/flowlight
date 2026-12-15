import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { layoutDiagram } from '../lib/memoDiagram';
import type { DiagramShape, DiagramTone } from '../lib/memoDiagram';
import { layoutMindmap } from '../lib/memoDiagramModel';
import type { FlowDraft, MindNode } from '../lib/memoDiagramModel';

interface Props {
  mode: 'flowchart' | 'mindmap';
  flow: FlowDraft;
  mind: MindNode;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onLabelChange: (id: string, label: string) => void;
  onCreateEdge?: (from: string, to: string) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

function shapeElement(shape: DiagramShape, node: { x: number; y: number; width: number; height: number }, tone: DiagramTone, key: string) {
  const className = 'md-diagram-node is-' + tone;
  if (shape === 'diamond') {
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    return (
      <polygon
        key={key}
        className={className}
        points={[`${cx},${node.y}`, `${node.x + node.width},${cy}`, `${cx},${node.y + node.height}`, `${node.x},${cy}`].join(' ')}
      />
    );
  }
  if (shape === 'circle') {
    return (
      <ellipse key={key} className={className} cx={node.x + node.width / 2} cy={node.y + node.height / 2} rx={node.width / 2} ry={node.height / 2} />
    );
  }
  return <rect key={key} className={className} x={node.x} y={node.y} width={node.width} height={node.height} rx={shape === 'round' ? node.height / 2 : 9} />;
}

/** 可交互图表画布：节点选中、双击原地改名、流程图拖拽连接线。 */
export function DiagramCanvas({ mode, flow, mind, selectedId, onSelect, onLabelChange, onCreateEdge, onKeyDown }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [editing, setEditing] = useState<{ id: string; value: string; x: number; y: number; width: number; height: number } | null>(null);
  const [connecting, setConnecting] = useState<{ from: string; x: number; y: number } | null>(null);
  const flowLayout = useMemo(() => (mode === 'flowchart' ? layoutDiagram(flow) : null), [mode, flow]);
  const mindLayout = useMemo(() => (mode === 'mindmap' ? layoutMindmap(mind) : null), [mode, mind]);
  const width = flowLayout?.width ?? mindLayout?.width ?? 320;
  const height = flowLayout?.height ?? mindLayout?.height ?? 200;
  const flowLabels = useMemo(() => new Map(flow.nodes.map((node) => [node.id, node])), [flow.nodes]);
  const mindLabels = useMemo(() => {
    const map = new Map<string, string>();
    const walk = (node: MindNode) => {
      map.set(node.id, node.label);
      node.children.forEach(walk);
    };
    walk(mind);
    return map;
  }, [mind]);

  const toSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: rect.width ? ((clientX - rect.left) / rect.width) * width : 0,
      y: rect.height ? ((clientY - rect.top) / rect.height) * height : 0
    };
  };

  const startConnect = (event: ReactMouseEvent, fromId: string) => {
    event.stopPropagation();
    event.preventDefault();
    if (!onCreateEdge) return;
    const origin = toSvgPoint(event.clientX, event.clientY);
    setConnecting({ from: fromId, ...origin });
    const move = (moveEvent: MouseEvent) => setConnecting({ from: fromId, ...toSvgPoint(moveEvent.clientX, moveEvent.clientY) });
    const up = (upEvent: MouseEvent) => {
      const point = toSvgPoint(upEvent.clientX, upEvent.clientY);
      const target = flowLayout?.nodes.find(
        (box) => box.id !== fromId && point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height
      );
      if (target) onCreateEdge(fromId, target.id);
      setConnecting(null);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const beginEdit = (id: string, x: number, y: number, w: number, h: number) => {
    const label = mode === 'flowchart' ? flowLabels.get(id)?.label || '' : mindLabels.get(id) || '';
    onSelect(id);
    setEditing({ id, value: label, x, y, width: w, height: h });
  };

  const commitEdit = () => {
    if (!editing) return;
    const value = editing.value.trim() || '未命名';
    onLabelChange(editing.id, value);
    setEditing(null);
  };

  const connectFromBox = connecting ? flowLayout?.nodes.find((box) => box.id === connecting.from) : null;

  return (
    <div
      className="diagram-canvas"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) onSelect(null);
        (event.currentTarget as HTMLDivElement).focus({ preventScroll: true });
      }}
    >
      <div className="diagram-canvas-stage" style={{ width, height }}>
        <svg
          ref={svgRef}
          className="md-diagram-svg diagram-canvas-svg"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          role="presentation"
          onClick={() => { onSelect(null); rootRef.current?.focus({ preventScroll: true }); }}
        >
          {mode === 'flowchart' && flowLayout ? (
            <>
              <defs>
                <marker id="diagram-canvas-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" className="md-diagram-arrowhead" />
                </marker>
              </defs>
              {flowLayout.edges.map((edge, index) => (
                <g key={`edge-${index}`} className={'md-diagram-edge is-' + edge.style}>
                  <path
                    d={`M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} L ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}`}
                    markerEnd={edge.arrow ? 'url(#diagram-canvas-arrow)' : undefined}
                  />
                  {edge.label ? (
                    <g className="md-diagram-edge-label">
                      <rect x={edge.cx - Math.max(15, edge.label.length * 6.2 + 8)} y={edge.cy - 9} width={Math.max(30, edge.label.length * 12.4 + 16)} height={18} rx={5} />
                      <text x={edge.cx} y={edge.cy + 4} textAnchor="middle">{edge.label}</text>
                    </g>
                  ) : null}
                </g>
              ))}
              {flowLayout.nodes.map((box) => {
                const node = flowLabels.get(box.id);
                if (!node) return null;
                return (
                  <g
                    key={`node-${box.id}`}
                    className={'md-diagram-node-group diagram-canvas-node' + (selectedId === box.id ? ' is-selected' : '')}
                    onClick={(event) => { event.stopPropagation(); onSelect(box.id); rootRef.current?.focus({ preventScroll: true }); }}
                    onDoubleClick={(event) => { event.stopPropagation(); beginEdit(box.id, box.x, box.y, box.width, box.height); }}
                  >
                    {shapeElement(node.shape, box, node.tone, `shape-${box.id}`)}
                    <text className="md-diagram-label" x={box.x + box.width / 2} y={box.y + box.height / 2 + 4} textAnchor="middle">{node.label}</text>
                    {onCreateEdge ? (
                      <circle
                        className="diagram-connect-handle"
                        cx={box.x + box.width + 7}
                        cy={box.y + box.height / 2}
                        r={5.5}
                        onMouseDown={(event) => startConnect(event, box.id)}
                      />
                    ) : null}
                  </g>
                );
              })}
              {connecting && connectFromBox ? (
                <line
                  className="diagram-connect-preview"
                  x1={connectFromBox.x + connectFromBox.width}
                  y1={connectFromBox.y + connectFromBox.height / 2}
                  x2={connecting.x}
                  y2={connecting.y}
                />
              ) : null}
            </>
          ) : null}
          {mode === 'mindmap' && mindLayout ? (
            <>
              {mindLayout.edges.map((edge, index) => {
                const bend = Math.max(24, (edge.x2 - edge.x1) * 0.48);
                return (
                  <path
                    key={`me-${index}`}
                    className="md-mindmap-edge"
                    d={`M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} C ${(edge.x1 + bend).toFixed(1)} ${edge.y1.toFixed(1)}, ${(edge.x2 - bend).toFixed(1)} ${edge.y2.toFixed(1)}, ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}`}
                  />
                );
              })}
              {mindLayout.nodes.map((node) => (
                <g
                  key={node.id}
                  className={'md-mindmap-node-group diagram-canvas-node' + (selectedId === node.id ? ' is-selected' : '')}
                  onClick={(event) => { event.stopPropagation(); onSelect(node.id); rootRef.current?.focus({ preventScroll: true }); }}
                  onDoubleClick={(event) => { event.stopPropagation(); beginEdit(node.id, node.x, node.y, node.width, node.height); }}
                >
                  <rect
                    className={'md-mindmap-node' + (node.depth === 0 ? ' is-root' : node.depth === 1 ? ' is-branch' : ' is-leaf')}
                    x={node.x}
                    y={node.y}
                    width={node.width}
                    height={node.height}
                    rx={node.depth === 0 ? 16 : 10}
                  />
                  <text className="md-mindmap-label" x={node.x + node.width / 2} y={node.y + node.height / 2 + 4} textAnchor="middle">{node.label}</text>
                </g>
              ))}
            </>
          ) : null}
        </svg>
        {editing ? (
          <input
            className="diagram-canvas-editor"
            style={{
              left: editing.x,
              top: editing.y,
              width: Math.max(72, editing.width),
              height: Math.max(28, editing.height),
              borderRadius: editing.height > 40 ? 16 : 10
            }}
            autoFocus
            value={editing.value}
            aria-label="编辑节点文字"
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setEditing((current) => (current ? { ...current, value: event.target.value } : current))}
            onBlur={commitEdit}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') {
                event.preventDefault();
                commitEdit();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setEditing(null);
              }
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
