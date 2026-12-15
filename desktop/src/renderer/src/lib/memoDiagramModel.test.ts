import { describe, expect, it } from 'vitest';
import { parseMermaidFlowchart } from './memoDiagram';
import {
  addMindChild, addMindSibling, defaultFlowDraft, defaultMindDraft, flattenMind, flowDraftToSource,
  layoutMindmap, mindmapToSource, parseDiagramDraft, parseMindmap, removeMindNode, updateMindLabel
} from './memoDiagramModel';

const MIND = [
  'mindmap',
  '  root((中心主题))',
  '    分支一',
  '      要点 A',
  '      要点 B',
  '    分支二',
  '      ((深层节点))'
].join('\n');

describe('思维导图解析与布局', () => {
  it('按缩进解析成树，清理节点包裹符号', () => {
    const root = parseMindmap(MIND);
    expect(root?.label).toBe('中心主题');
    expect(root?.children.map((node) => node.label)).toEqual(['分支一', '分支二']);
    expect(root?.children[0].children.map((node) => node.label)).toEqual(['要点 A', '要点 B']);
    expect(root?.children[1].children[0].label).toBe('深层节点');
  });

  it('树 → Mermaid 文本 → 再解析，结构不变', () => {
    const root = parseMindmap(MIND)!;
    const source = mindmapToSource(root);
    expect(source).toContain('mindmap');
    expect(source).toContain('((中心主题))');
    const again = parseMindmap(source)!;
    const flat = flattenMind(again).map((item) => [item.depth, item.node.label, item.parentId !== null]);
    expect(flat).toEqual([
      [0, '中心主题', false],
      [1, '分支一', true],
      [2, '要点 A', true],
      [2, '要点 B', true],
      [1, '分支二', true],
      [2, '深层节点', true]
    ]);
  });

  it('布局：根在左、子节点在右；父节点居中于子节点；连线数量正确', () => {
    const root = parseMindmap(MIND)!;
    const layout = layoutMindmap(root);
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    const rootBox = layout.nodes.find((node) => node.depth === 0)!;
    expect(rootBox.label).toBe('中心主题');
    for (const node of layout.nodes.filter((item) => item.depth > 0)) {
      expect(node.x).toBeGreaterThan(rootBox.x);
    }
    const branch1 = layout.nodes.find((node) => node.label === '分支一')!;
    const a = layout.nodes.find((node) => node.label === '要点 A')!;
    const b = layout.nodes.find((node) => node.label === '要点 B')!;
    expect(branch1.y + branch1.height / 2).toBeCloseTo(((a.y + a.height / 2) + (b.y + b.height / 2)) / 2, 4);
    expect(layout.edges).toHaveLength(layout.nodes.length - 1);
    expect(layout.width).toBeGreaterThan(0);
    expect(layout.height).toBeGreaterThan(0);
    expect(byId.size).toBe(layout.nodes.length);
  });

  it('空输入与非法源码返回 null / 默认草稿', () => {
    expect(parseMindmap('')).toBeNull();
    expect(parseDiagramDraft('').kind).toBe('flowchart');
    expect(parseDiagramDraft('mindmap\n  根').kind).toBe('mindmap');
    const mind = parseDiagramDraft('mindmap\n  根');
    if (mind.kind === 'mindmap') expect(mind.mind.label).toBe('根');
  });
});

describe('导图树编辑与流程图草稿', () => {
  it('改标签、加子项、加同级、删子树', () => {
    const root = parseMindmap(MIND)!;
    const renamed = updateMindLabel(root, root.children[0].id, '新分支一');
    expect(renamed.children[0].label).toBe('新分支一');
    const child = addMindChild(renamed, renamed.children[0].id);
    expect(child.children[0].children).toHaveLength(3);
    const sibling = addMindSibling(child, child.children[0].id);
    expect(sibling.children).toHaveLength(3);
    const removed = removeMindNode(sibling, sibling.children[0].children[1].id);
    expect(flattenMind(removed)).toHaveLength(flattenMind(sibling).length - 1);
    expect(removeMindNode(removed, removed.id)).toBe(removed);
  });

  it('默认导图两分支；默认流程图可序列化并重新解析', () => {
    const mind = defaultMindDraft();
    expect(mind.children).toHaveLength(2);
    const flow = defaultFlowDraft();
    const source = flowDraftToSource(flow);
    expect(source).toContain('flowchart LR');
    expect(source).toContain('B{要做吗？}');
    const graph = parseMermaidFlowchart(source);
    expect(graph?.nodes.map((node) => node.id)).toEqual(flow.nodes.map((node) => node.id));
    expect(graph?.edges).toHaveLength(flow.edges.length);
    expect(graph?.edges[1]).toMatchObject({ from: 'B', to: 'C', label: '是' });
  });

  it('虚线/粗线/无箭头与形状都能往返', () => {
    const source = [
      'flowchart TB',
      '  A(开始)',
      '  B((结束))',
      '  A -.->|稍后| B',
      '  A ==> B',
      '  B --- A'
    ].join('\n');
    const draft = parseDiagramDraft(source);
    expect(draft.kind).toBe('flowchart');
    if (draft.kind !== 'flowchart') return;
    const rebuilt = flowDraftToSource(draft.flow);
    const graph = parseMermaidFlowchart(rebuilt);
    expect(graph?.edges[0]).toMatchObject({ style: 'dashed', arrow: true, label: '稍后' });
    expect(graph?.edges[1]).toMatchObject({ style: 'thick', arrow: true });
    expect(graph?.edges[2]).toMatchObject({ style: 'solid', arrow: false });
  });
});
