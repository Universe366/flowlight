import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Copy, Download, GitBranch, ListTree, Plus, Trash2, X } from 'lucide-react';
import { MemoDiagram } from './MemoDiagram';
import type { DiagramDirection, DiagramShape, DiagramArrow } from '../lib/memoDiagram';
import {
  addMindChild, addMindSibling, createFlowNode, defaultFlowDraft, defaultMindDraft,
  flattenMind, flowDraftToSource, mindmapToSource, newMindId, parseDiagramDraft, removeMindNode, updateMindLabel
} from '../lib/memoDiagramModel';
import type { FlowDraft, MindNode } from '../lib/memoDiagramModel';
import {
  diagramToSvg, flowchartToMarkdown, mindmapToMarkdown, mindmapToOpml, svgToPngBase64
} from '../lib/diagramExport';
import type { DiagramExportFormat } from '../lib/diagramExport';

interface Props {
  source?: string;
  isNew?: boolean;
  onSave: (source: string) => void;
  onClose: () => void;
}

const DIRECTIONS: Array<{ value: DiagramDirection; label: string }> = [
  { value: 'LR', label: '从左到右' },
  { value: 'RL', label: '从右到左' },
  { value: 'TB', label: '从上到下' },
  { value: 'BT', label: '从下到上' }
];

const SHAPES: Array<{ value: DiagramShape; label: string }> = [
  { value: 'rect', label: '矩形' },
  { value: 'round', label: '圆角' },
  { value: 'diamond', label: '菱形（判断）' },
  { value: 'circle', label: '圆形' }
];

const EDGE_STYLES: Array<{ value: DiagramArrow; label: string }> = [
  { value: 'solid', label: '实线' },
  { value: 'dashed', label: '虚线' },
  { value: 'thick', label: '粗线' }
];

function safeFileName(value: string): string {
  return (value.trim() || '图表').replace(/[\\/:*?"<>|]/g, '_').slice(0, 48);
}

/** 可视化图表编辑器：键盘快捷编辑（Tab/Enter/方向键/Backspace）+ 实时预览 + 多格式导出。 */
export function MemoDiagramStudio({ source, isNew, onSave, onClose }: Props) {
  const initial = useMemo(() => parseDiagramDraft(source || ''), [source]);
  const [mode, setMode] = useState<'flowchart' | 'mindmap'>(initial.kind);
  const [flow, setFlow] = useState<FlowDraft>(() => (initial.kind === 'flowchart' ? initial.flow : defaultFlowDraft()));
  const [mind, setMind] = useState<MindNode>(() => (initial.kind === 'mindmap' ? initial.mind : defaultMindDraft()));
  const [exportOpen, setExportOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const sourceText = mode === 'flowchart' ? flowDraftToSource(flow) : mindmapToSource(mind);
  const mindRows = useMemo(() => flattenMind(mind), [mind]);

  const focusInput = (id: string) => {
    window.setTimeout(() => {
      const input = inputRefs.current.get(id);
      if (!input) return;
      input.focus();
      input.select();
    }, 0);
  };
  const flash = (message: string) => {
    setExportStatus(message);
    window.setTimeout(() => setExportStatus((current) => (current === message ? '' : current)), 2200);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        onSave(mode === 'flowchart' ? flowDraftToSource(flow) : mindmapToSource(mind));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flow, mind, mode, onClose, onSave]);

  const patchFlow = (updater: (draft: FlowDraft) => FlowDraft) => setFlow((current) => updater(current));

  const addFlowNode = () => {
    const node = createFlowNode(flow.nodes, `步骤 ${flow.nodes.length + 1}`, 'round');
    const previous = flow.nodes[flow.nodes.length - 1];
    setFlow((current) => ({
      ...current,
      nodes: [...current.nodes, node],
      edges: previous
        ? [...current.edges, { from: previous.id, to: node.id, label: '', style: 'solid', arrow: true }]
        : current.edges
    }));
    focusInput(node.id);
  };

  const addFlowBranch = (fromId?: string) => {
    const node = createFlowNode(flow.nodes, '分支', 'rect');
    setFlow((current) => ({
      ...current,
      nodes: [...current.nodes, node],
      edges: fromId
        ? [...current.edges, { from: fromId, to: node.id, label: '', style: 'solid', arrow: true }]
        : current.edges
    }));
    focusInput(node.id);
  };

  const addFlowEdge = () => {
    setFlow((current) => {
      if (current.nodes.length < 2) return current;
      const from = current.nodes[current.nodes.length - 2];
      const to = current.nodes[current.nodes.length - 1];
      return { ...current, edges: [...current.edges, { from: from.id, to: to.id, label: '', style: 'solid', arrow: true }] };
    });
  };

  const removeFlowNode = (id: string) => {
    const index = flow.nodes.findIndex((node) => node.id === id);
    const fallback = flow.nodes[index - 1] || flow.nodes[index + 1];
    setFlow((current) => {
      if (current.nodes.length <= 1) return current;
      return {
        ...current,
        nodes: current.nodes.filter((node) => node.id !== id),
        edges: current.edges.filter((edge) => edge.from !== id && edge.to !== id)
      };
    });
    if (fallback) focusInput(fallback.id);
  };

  const patchFlowEdge = (index: number, patch: Partial<FlowDraft['edges'][number]>) => {
    patchFlow((current) => ({ ...current, edges: current.edges.map((edge, i) => (i === index ? { ...edge, ...patch } : edge)) }));
  };

  const removeFlowEdge = (index: number) => {
    patchFlow((current) => ({ ...current, edges: current.edges.filter((_, i) => i !== index) }));
  };

  const focusMindRow = (index: number) => {
    const row = mindRows[index];
    if (row) focusInput(row.node.id);
  };

  const onMindKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>, item: (typeof mindRows)[number], index: number) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Tab') {
      event.preventDefault();
      const id = newMindId();
      setMind((current) => addMindChild(current, item.node.id, '新分支', id));
      focusInput(id);
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const id = newMindId();
      setMind((current) => addMindSibling(current, item.node.id, '新分支', id));
      focusInput(id);
      return;
    }
    if (event.key === 'Backspace' && !item.node.label.trim() && item.depth > 0) {
      event.preventDefault();
      const fallback = mindRows[index - 1]?.node.id || item.parentId;
      setMind((current) => removeMindNode(current, item.node.id));
      if (fallback) focusInput(fallback);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      focusMindRow(index + (event.key === 'ArrowUp' ? -1 : 1));
    }
  };

  const onFlowKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>, nodeId: string, index: number) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const node = createFlowNode(flow.nodes, '新步骤', 'round');
      setFlow((current) => ({
        ...current,
        nodes: [...current.nodes, node],
        edges: [...current.edges, { from: nodeId, to: node.id, label: '', style: 'solid', arrow: true }]
      }));
      focusInput(node.id);
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      addFlowBranch(nodeId);
      return;
    }
    if (event.key === 'Backspace' && !(flow.nodes[index]?.label || '').trim() && flow.nodes.length > 1) {
      event.preventDefault();
      removeFlowNode(nodeId);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const target = flow.nodes[index + (event.key === 'ArrowUp' ? -1 : 1)];
      if (target) focusInput(target.id);
    }
  };

  const saveExport = async (content: string, filename: string, filters: Array<{ name: string; extensions: string[] }>, encoding?: 'base64') => {
    const res = await window.bsub.saveTextFile?.({
      content,
      filename,
      filters,
      ...(encoding ? { encoding } : {})
    });
    if (res?.ok && !('canceled' in res.data)) flash('已导出 ' + filename);
    else if (res && !res.ok) flash('导出失败：' + res.error);
    else setExportStatus('');
  };

  const runExport = async (format: DiagramExportFormat | 'copy') => {
    setExportOpen(false);
    try {
      const svg = diagramToSvg(sourceText);
      const base = safeFileName(mode === 'mindmap' ? mind.label : '流程图');
      if (format === 'copy') {
        await navigator.clipboard?.writeText(sourceText);
        flash('已复制 Mermaid 源码');
        return;
      }
      if (format === 'png') {
        if (!svg) throw new Error('当前图表无法渲染');
        const base64 = await svgToPngBase64(svg.svg, 2);
        await saveExport(base64, base + '.png', [{ name: 'PNG 图片', extensions: ['png'] }], 'base64');
        return;
      }
      if (format === 'svg') {
        if (!svg) throw new Error('当前图表无法渲染');
        await saveExport(svg.svg, base + '.svg', [{ name: 'SVG 图像', extensions: ['svg'] }]);
        return;
      }
      if (format === 'mermaid') {
        await saveExport(sourceText, base + '.mmd', [{ name: 'Mermaid 源码', extensions: ['mmd'] }, { name: '所有文件', extensions: ['*'] }]);
        return;
      }
      if (format === 'md') {
        const content = mode === 'mindmap' ? mindmapToMarkdown(mind) : flowchartToMarkdown(sourceText);
        await saveExport(content, base + '.md', [{ name: 'Markdown', extensions: ['md'] }]);
        return;
      }
      if (format === 'opml') {
        if (mode !== 'mindmap') throw new Error('只有思维导图支持导出 OPML');
        await saveExport(mindmapToOpml(mind), base + '.opml', [{ name: 'OPML 大纲', extensions: ['opml'] }]);
        return;
      }
      if (format === 'json') {
        const payload = mode === 'mindmap'
          ? { type: 'mindmap', version: 1, root: mind }
          : { type: 'flowchart', version: 1, ...flow };
        await saveExport(JSON.stringify(payload, null, 2), base + '.json', [{ name: 'JSON 数据', extensions: ['json'] }]);
      }
    } catch (error) {
      flash('导出失败：' + ((error as Error)?.message || '未知错误'));
    }
  };

  return (
    <div className="diagram-studio-backdrop" role="presentation">
      <div className="diagram-studio" role="dialog" aria-modal="true" aria-label={isNew ? '新建图表' : '编辑图表'}>
        <header className="diagram-studio-head">
          <div className="diagram-studio-title">
            <span>{isNew ? '新建图表' : '编辑图表'}</span>
            <strong>流程图 / 思维导图</strong>
          </div>
          <div className="diagram-studio-modes" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'flowchart'} className={mode === 'flowchart' ? 'is-active' : ''} onClick={() => setMode('flowchart')}><GitBranch size={13} /> 流程图</button>
            <button type="button" role="tab" aria-selected={mode === 'mindmap'} className={mode === 'mindmap' ? 'is-active' : ''} onClick={() => setMode('mindmap')}><ListTree size={13} /> 思维导图</button>
          </div>
          <div className="diagram-export-wrap">
            <button type="button" className="diagram-export-btn" aria-expanded={exportOpen} title="导出图表" onClick={() => setExportOpen((value) => !value)}>
              <Download size={13} /> 导出
            </button>
            {exportOpen ? (
              <div className="diagram-export-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => void runExport('png')}>PNG 图片</button>
                <button type="button" role="menuitem" onClick={() => void runExport('svg')}>SVG 矢量图</button>
                <button type="button" role="menuitem" onClick={() => void runExport('mermaid')}>Mermaid 源码</button>
                <button type="button" role="menuitem" onClick={() => void runExport('md')}>Markdown</button>
                {mode === 'mindmap' ? <button type="button" role="menuitem" onClick={() => void runExport('opml')}>OPML 大纲</button> : null}
                <button type="button" role="menuitem" onClick={() => void runExport('json')}>JSON 数据</button>
                <button type="button" role="menuitem" onClick={() => void runExport('copy')}><Copy size={11} /> 复制 Mermaid 源码</button>
              </div>
            ) : null}
          </div>
          <button type="button" className="diagram-studio-close" title="关闭" aria-label="关闭" onClick={onClose}><X size={15} /></button>
        </header>

        <div className="diagram-studio-body">
          <div className="diagram-studio-preview" aria-label="图表预览">
            <MemoDiagram source={sourceText} />
          </div>

          <div className="diagram-studio-panel">
            {mode === 'flowchart' ? (
              <>
                <div className="diagram-studio-toolbar">
                  <label>
                    <span>方向</span>
                    <select value={flow.direction} onChange={(event) => patchFlow((current) => ({ ...current, direction: event.target.value as DiagramDirection }))}>
                      {DIRECTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  <span className="diagram-studio-grow" />
                  <button type="button" className="diagram-studio-add" onClick={addFlowNode}><Plus size={12} /> 添加步骤</button>
                  <button type="button" className="diagram-studio-add" onClick={addFlowEdge} disabled={flow.nodes.length < 2}><Plus size={12} /> 添加连线</button>
                </div>
                <p className="diagram-studio-tip">键盘快捷：在节点文字里按 <kbd>Enter</kbd> 直接连出下一步，<kbd>Tab</kbd> 添加分支，<kbd>↑</kbd><kbd>↓</kbd> 切换节点，清空文字后 <kbd>Backspace</kbd> 删除节点。</p>

                <section className="diagram-studio-section">
                  <h4>节点</h4>
                  <div className="diagram-node-list">
                    {flow.nodes.map((node, nodeIndex) => (
                      <div key={node.id} className="diagram-node-row">
                        <span className="diagram-id">{node.id}</span>
                        <input
                          ref={(el) => {
                            if (el) inputRefs.current.set(node.id, el);
                            else inputRefs.current.delete(node.id);
                          }}
                          value={node.label}
                          aria-label={'节点 ' + node.id + ' 文本'}
                          placeholder="节点文字"
                          onChange={(event) => patchFlow((current) => ({
                            ...current,
                            nodes: current.nodes.map((item) => (item.id === node.id ? { ...item, label: event.target.value } : item))
                          }))}
                          onKeyDown={(event) => onFlowKeyDown(event, node.id, nodeIndex)}
                        />
                        <select
                          value={node.shape}
                          aria-label={'节点 ' + node.id + ' 形状'}
                          onChange={(event) => patchFlow((current) => ({
                            ...current,
                            nodes: current.nodes.map((item) => (item.id === node.id ? { ...item, shape: event.target.value as DiagramShape } : item))
                          }))}
                        >
                          {SHAPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                        <button type="button" className="diagram-row-remove" title="删除节点" aria-label={'删除节点 ' + node.id} disabled={flow.nodes.length <= 1} onClick={() => removeFlowNode(node.id)}><Trash2 size={12} /></button>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="diagram-studio-section">
                  <h4>连线</h4>
                  {flow.edges.length ? (
                    <div className="diagram-edge-list">
                      {flow.edges.map((edge, index) => (
                        <div key={index} className="diagram-edge-row">
                          <select aria-label={'连线 ' + (index + 1) + ' 起点'} value={edge.from} onChange={(event) => patchFlowEdge(index, { from: event.target.value })}>
                            {flow.nodes.map((node) => <option key={node.id} value={node.id}>{node.id} · {node.label || '未命名'}</option>)}
                          </select>
                          <span className="diagram-edge-arrow" aria-hidden>→</span>
                          <select aria-label={'连线 ' + (index + 1) + ' 终点'} value={edge.to} onChange={(event) => patchFlowEdge(index, { to: event.target.value })}>
                            {flow.nodes.map((node) => <option key={node.id} value={node.id}>{node.id} · {node.label || '未命名'}</option>)}
                          </select>
                          <input aria-label={'连线 ' + (index + 1) + ' 标签'} value={edge.label} placeholder="标签（可选）" onChange={(event) => patchFlowEdge(index, { label: event.target.value })} />
                          <select aria-label={'连线 ' + (index + 1) + ' 线型'} value={edge.style} onChange={(event) => patchFlowEdge(index, { style: event.target.value as DiagramArrow })}>
                            {EDGE_STYLES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                          </select>
                          <label className="diagram-edge-arrow-toggle">
                            <input type="checkbox" checked={edge.arrow} onChange={(event) => patchFlowEdge(index, { arrow: event.target.checked })} />
                            箭头
                          </label>
                          <button type="button" className="diagram-row-remove" title="删除连线" aria-label={'删除连线 ' + (index + 1)} onClick={() => removeFlowEdge(index)}><Trash2 size={12} /></button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="diagram-studio-tip">还没有连线；在节点的文字框里按 Enter 就会自动添加下一个节点并连好箭头。</p>
                  )}
                </section>
              </>
            ) : (
              <>
                <div className="diagram-studio-toolbar">
                  <label className="diagram-mind-root">
                    <span>中心主题</span>
                    <input
                      ref={(el) => {
                        if (el) inputRefs.current.set(mind.id, el);
                        else inputRefs.current.delete(mind.id);
                      }}
                      value={mind.label}
                      onChange={(event) => setMind((current) => updateMindLabel(current, current.id, event.target.value))}
                      onKeyDown={(event) => onMindKeyDown(event, mindRows[0], 0)}
                    />
                  </label>
                  <span className="diagram-studio-grow" />
                  <button type="button" className="diagram-studio-add" onClick={() => {
                    const id = newMindId();
                    setMind((current) => addMindChild(current, current.id, '新分支', id));
                    focusInput(id);
                  }}><Plus size={12} /> 添加分支</button>
                </div>
                <p className="diagram-studio-tip">键盘快捷：<kbd>Tab</kbd> 给当前节点加子项，<kbd>Enter</kbd> 加同级，<kbd>↑</kbd><kbd>↓</kbd> 切换节点，清空文字后 <kbd>Backspace</kbd> 删除；输入时直接打字即可。</p>
                <div className="diagram-mind-list">
                  {mindRows.filter((item) => item.depth > 0).map((item, rowIndex) => {
                    const index = rowIndex + 1;
                    return (
                      <div key={item.node.id} className="diagram-mind-row" style={{ paddingLeft: Math.min(84, (item.depth - 1) * 16) }}>
                        <span className="diagram-mind-bullet" aria-hidden />
                        <input
                          ref={(el) => {
                            if (el) inputRefs.current.set(item.node.id, el);
                            else inputRefs.current.delete(item.node.id);
                          }}
                          value={item.node.label}
                          aria-label={'导图节点 ' + item.node.label}
                          placeholder="主题"
                          onChange={(event) => setMind((current) => updateMindLabel(current, item.node.id, event.target.value))}
                          onKeyDown={(event) => onMindKeyDown(event, item, index)}
                        />
                        <button type="button" className="diagram-row-action" title="添加子项（Tab）" onClick={() => {
                          const id = newMindId();
                          setMind((current) => addMindChild(current, item.node.id, '新分支', id));
                          focusInput(id);
                        }}><Plus size={11} /> 子项</button>
                        <button type="button" className="diagram-row-action" title="添加同级（Enter）" onClick={() => {
                          const id = newMindId();
                          setMind((current) => addMindSibling(current, item.node.id, '新分支', id));
                          focusInput(id);
                        }}><Plus size={11} /> 同级</button>
                        <button type="button" className="diagram-row-remove" title="删除这个分支" aria-label={'删除导图节点 ' + item.node.label} onClick={() => setMind((current) => removeMindNode(current, item.node.id))}><Trash2 size={12} /></button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="diagram-studio-foot">
          <span>{exportStatus || 'Tab 子项 · Enter 同级/下一步 · Ctrl+Enter 保存 · 保存后仍可点「编辑图表」继续修改'}</span>
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" className="is-primary" onClick={() => onSave(sourceText)}>{isNew ? '插入到笔记' : '保存图表'}</button>
        </footer>
      </div>
    </div>
  );
}
