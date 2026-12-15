import { describe, expect, it } from 'vitest';
import { createBlankDoc, docFromSource, docToSource, layoutDoc, treeFromDoc } from './diagramDoc';

describe('diagramDoc', () => {
  it('同一份图数据可在流程图与思维导图布局之间切换', () => {
    const source = ['flowchart LR', '  A[开始] --> B{要处理吗}', '  B -->|是| C[处理]', '  B -->|否| D[结束]'].join('\n');
    const doc = docFromSource(source);
    expect(doc.layout).toBe('flowchart');
    expect(doc.nodes).toHaveLength(4);
    expect(doc.edges).toHaveLength(3);
    expect(layoutDoc(doc).nodes).toHaveLength(4);
    const mind = { ...doc, layout: 'mindmap' as const };
    expect(layoutDoc(mind).nodes).toHaveLength(4);
    expect(docToSource(mind)).toContain('mindmap');
    expect(treeFromDoc(mind).label).toBe('开始');
  });

  it('思维导图源码往返后仍保持树结构', () => {
    const source = ['mindmap', '  ((中心主题))', '    分支一', '      要点 A', '    分支二'].join('\n');
    const doc = docFromSource(source);
    expect(doc.layout).toBe('mindmap');
    expect(doc.nodes).toHaveLength(4);
    expect(doc.edges).toHaveLength(3);
    const tree = treeFromDoc(doc);
    expect(tree.label).toBe('中心主题');
    expect(tree.children).toHaveLength(2);
    expect(tree.children[0].children[0].label).toBe('要点 A');
    expect(docToSource(doc)).toContain('mindmap');
    expect(layoutDoc(doc).nodes).toHaveLength(4);
  });

  it('空白文档至少有一个中心节点', () => {
    const doc = createBlankDoc();
    expect(doc.nodes).toHaveLength(1);
    expect(layoutDoc(doc).nodes).toHaveLength(1);
  });
});
