import { describe, expect, it } from 'vitest';
import { diagramToSvg, flowchartToMarkdown, mindmapToMarkdown, mindmapToOpml } from './diagramExport';
import { parseDiagramDraft } from './memoDiagramModel';

describe('diagramExport', () => {
  it('思维导图可导出 SVG / Markdown / OPML', () => {
    const source = 'mindmap\n  ((中心))\n    分支一\n      要点 A\n    分支二';
    const svg = diagramToSvg(source);
    expect(svg?.svg).toContain('<svg');
    expect(svg?.svg).toContain('中心');
    const draft = parseDiagramDraft(source);
    expect(draft.kind).toBe('mindmap');
    if (draft.kind !== 'mindmap') return;
    expect(mindmapToMarkdown(draft.mind)).toContain('# 中心');
    expect(mindmapToOpml(draft.mind)).toContain('<outline text="分支一">');
  });

  it('流程图可导出 SVG 与 Markdown 代码块', () => {
    const source = 'flowchart LR\n  A[开始] --> B{判断}\n  B -->|是| C[结束]';
    const svg = diagramToSvg(source);
    expect(svg?.svg).toContain('marker');
    expect(svg?.svg).toContain('判断');
    expect(flowchartToMarkdown(source)).toContain('\x60\x60\x60mermaid');
  });
});
