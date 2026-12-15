import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { DiagramShape, DiagramTone } from '../lib/memoDiagram';
import type { DiagramDoc, DocLayout, DocLayoutEdge } from '../lib/diagramDoc';

export type DiagramSelection = { type: 'node'; id: string } | { type: 'edge'; from: string; to: string };

interface Props {
  doc: DiagramDoc;
  layout: DocLayout;
  selected: DiagramSelection | null;
  onSelect: (selection: DiagramSelection | null) => void;
  editingId: string | null;
  onEditingChange: (id: string | null) => void;
  onLabelChange: (id: string, label: string) => void;
  onCreateEdge?: (from: string, to: string) => void;
  onAddNode?: (point: { x: number; y: number }) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

function shapeElement(shape: DiagramShape, node: { x: number; y: number; width: number; height: number }, tone: DiagramTone, key: string, selected: boolean) {
  const className = 'md-diagram-node is-' + tone + (selected ? ' is-selected' : '');
  if (shape === 'diamond') {
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    return <polygon key={key} className={className} points={[`${cx},${node.y}`, `${node.x + node.width},${cy}`, `${cx},${node.y + node.height}`, `${node.x},${cy}`].join(' ')} />;
  }
  if (shape === 'circle') {
    return <ellipse key={key} className={className} cx={node.x + node.width / 2} cy={node.y + node.height / 2} rx={node.width / 2} ry={node.height / 2} />;
  }
  return <rect key={key} className={className} x={node.x} y={node.y} width={node.width} height={node.height} rx={shape === 'round' ? node.height / 2 : 9} />;
}

/** 统一图表画布：同一份节点/连线数据按当前布局渲染，支持选中、双击改名、拖拽连线。 */
export function DiagramCanvas({ doc, layout, selected, onSelect, editingId, onEditingChange, onLabelChange, onCreateEdge, onAddNode, onKeyDown }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [editValue, setEditValue] = useState('');
  const [connecting, setConnecting] = useState<{ from: string; x: number; y: number } | null>(null);
  const labels = new Map(doc.nodes.map((node) => [node.id, node]));
  const boxes = new Map(layout.nodes.map((box) => [box.id, box]));
  const editingNode = editingId ? labels.get(editingId) : null;
  const editingBox = editingId ? boxes.get(editingId) : null;

  useEffect(() => {
    if (!editingId) return;
    const node = labels.get(editingId);
    setEditValue(node?.label || '');
    // 只在切换编辑节点时重置输入值，避免输入过程中被布局更新覆盖。
  }, [editingId]);

  const toSvgPoint = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: rect.width ? ((clientX - rect.left) / rect.width) * layout.width : 0,
      y: rect.height ? ((clientY - rect.top) / rect.height) * layout.height : 0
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
      const target = layout.nodes.find(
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

  const commitEdit = () => {
    if (!editingId) return;
    onLabelChange(editingId, editValue.trim() || '未命名');
    onEditingChange(null);
  };

  const connectFromBox = connecting ? boxes.get(connecting.from) : undefined;
  const markerId = 'diagram-canvas-arrow';

  const edgeKey = (edge: DocLayoutEdge) => `${edge.from}->${edge.to}`;
  const isEdgeSelected = (edge: DocLayoutEdge) =>
    selected?.type === 'edge' && selected.from === edge.from && selected.to === edge.to;

  return (
    <div
      className="diagram-canvas"
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (event.target === event.currentTarget) onSelect(null);
        rootRef.current?.focus({ preventScroll: true });
      }}
    >
      <div className="diagram-canvas-stage" style={{ width: layout.width, height: layout.height }}>
        <svg
          ref={svgRef}
          className="md-diagram-svg diagram-canvas-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width}
          height={layout.height}
          role="presentation"
          onDoubleClick={(event) => {
            if (event.target !== event.currentTarget) return;
            const point = toSvgPoint(event.clientX, event.clientY);
            onAddNode?.(point);
          }}
          onClick={() => { onSelect(null); rootRef.current?.focus({ preventScroll: true }); }}
        >
          <defs>
            <marker id={markerId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" className="md-diagram-arrowhead" />
            </marker>
          </defs>
          {layout.edges.map((edge, index) => {
            const isMind = doc.layout === 'mindmap';
            const bend = Math.max(24, (edge.x2 - edge.x1) * 0.48);
            const d = isMind
              ? `M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} C ${(edge.x1 + bend).toFixed(1)} ${edge.y1.toFixed(1)}, ${(edge.x2 - bend).toFixed(1)} ${edge.y2.toFixed(1)}, ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}`
              : `M ${edge.x1.toFixed(1)} ${edge.y1.toFixed(1)} L ${edge.x2.toFixed(1)} ${edge.y2.toFixed(1)}`;
            const strokeWidth = edge.style === 'thick' ? 2.6 : 1.6;
            return (
              <g key={`edge-${index}-${edgeKey(edge)}`} className={'md-diagram-edge diagram-canvas-edge is-' + edge.style + (isEdgeSelected(edge) ? ' is-selected' : '')}>
                <path className="diagram-edge-hit" d={d} fill="none" stroke="transparent" strokeWidth={12} onClick={(event) => { event.stopPropagation(); onSelect({ type: 'edge', from: edge.from, to: edge.to }); rootRef.current?.focus({ preventScroll: true }); }} />
                <path d={d} fill="none" stroke={isEdgeSelected(edge) ? 'var(--accent)' : undefined} strokeWidth={strokeWidth} strokeDasharray={edge.style === 'dashed' ? '5 4' : undefined} markerEnd={!isMind && edge.arrow ? `url(#${markerId})` : undefined} pointerEvents="none" />
                {edge.label ? (
                  <g className="md-diagram-edge-label" pointerEvents="none">
                    <rect x={edge.cx - Math.max(15, edge.label.length * 6.2 + 8)} y={edge.cy - 9} width={Math.max(30, edge.label.length * 12.4 + 16)} height={18} rx={5} />
                    <text x={edge.cx} y={edge.cy + 4} textAnchor="middle">{edge.label}</text>
                  </g>
                ) : null}
              </g>
            );
          })}
          {layout.nodes.map((box) => {
            const node = labels.get(box.id);
            if (!node) return null;
            const isSelected = selected?.type === 'node' && selected.id === box.id;
            return (
              <g
                key={box.id}
                className={'md-diagram-node-group diagram-canvas-node' + (isSelected ? ' is-selected-node' : '')}
                onClick={(event) => { event.stopPropagation(); onSelect({ type: 'node', id: box.id }); rootRef.current?.focus({ preventScroll: true }); }}
                onDoubleClick={(event) => { event.stopPropagation(); onSelect({ type: 'node', id: box.id }); onEditingChange(box.id); }}
              >
                {shapeElement(node.shape, box, node.tone, `shape-${box.id}`, isSelected)}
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
        </svg>
        {editingNode && editingBox ? (
          <input
            className="diagram-canvas-editor"
            style={{
              left: editingBox.x,
              top: editingBox.y,
              width: Math.max(76, editingBox.width),
              height: Math.max(28, editingBox.height),
              borderRadius: editingBox.height > 40 ? 16 : 10
            }}
            autoFocus
            value={editValue}
            aria-label="编辑节点文字"
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setEditValue(event.target.value)}
            onBlur={commitEdit}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') {
                event.preventDefault();
                commitEdit();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onEditingChange(null);
              }
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
