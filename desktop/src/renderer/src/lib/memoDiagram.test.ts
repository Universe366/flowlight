import { describe, expect, it } from 'vitest';
import { layoutDiagram, parseMermaidFlowchart } from './memoDiagram';

describe('Mermaid 流程图解析与布局', () => {
  it('解析方向、节点形状、边标签与样式', () => {
    const graph = parseMermaidFlowchart([
      'flowchart LR',
      '  A[开始] --> B{要做吗?}',
      '  B -->|是| C(行动)',
      '  B -.-> D((结束))',
      '  classDef accent fill:#4c9ad6',
      '  class C accent'
    ].join('\n'));
    expect(graph?.direction).toBe('LR');
    expect(graph?.nodes.map((node) => [node.id, node.shape, node.label])).toEqual([
      ['A', 'rect', '开始'],
      ['B', 'diamond', '要做吗?'],
      ['C', 'round', '行动'],
      ['D', 'circle', '结束']
    ]);
    expect(graph?.nodes.find((node) => node.id === 'C')?.tone).toBe('accent');
    expect(graph?.edges).toHaveLength(3);
    expect(graph?.edges[1]).toMatchObject({ from: 'B', to: 'C', label: '是', style: 'solid', arrow: true });
    expect(graph?.edges[2]).toMatchObject({ from: 'B', to: 'D', style: 'dashed', arrow: true });
  });

  it('支持 -- 标签 -->、链式边与 RL 反向布局', () => {
    const graph = parseMermaidFlowchart([
      'graph RL',
      '  A[甲] -- 说明 --> B[乙] --> C[丙]',
      '  A --- D[丁]'
    ].join('\n'));
    expect(graph?.edges[0]).toMatchObject({ from: 'A', to: 'B', label: '说明' });
    expect(graph?.edges[1]).toMatchObject({ from: 'B', to: 'C' });
    expect(graph?.edges[2]).toMatchObject({ from: 'A', to: 'D', arrow: false });
    const layout = layoutDiagram(graph!);
    expect(layout.nodes).toHaveLength(4);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    expect(byId.get('A')!.x).toBeGreaterThan(byId.get('B')!.x);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.edges.every((edge) => Number.isFinite(edge.x1) && Number.isFinite(edge.y2))).toBe(true);
  });

  it('TB 方向上下分层；空或非法输入返回 null', () => {
    const graph = parseMermaidFlowchart('flowchart TD\nA[上] --> B[下]');
    const layout = layoutDiagram(graph!);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    expect(byId.get('B')!.y).toBeGreaterThan(byId.get('A')!.y);
    expect(parseMermaidFlowchart('')).toBeNull();
    expect(parseMermaidFlowchart('sequenceDiagram\nA->>B: hi')).toBeNull();
  });

  it('环不会让布局死循环或丢节点', () => {
    const graph = parseMermaidFlowchart('flowchart LR\nA --> B\nB --> A');
    const layout = layoutDiagram(graph!);
    expect(layout.nodes).toHaveLength(2);
    expect(Number.isFinite(layout.width)).toBe(true);
  });
});
