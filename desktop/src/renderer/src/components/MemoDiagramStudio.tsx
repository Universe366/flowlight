import { useEffect, useMemo, useState } from 'react';
import { GitBranch, ListTree, Plus, Trash2, X } from 'lucide-react';
import { MemoDiagram } from './MemoDiagram';
import type { DiagramDirection, DiagramShape, DiagramArrow } from '../lib/memoDiagram';
import {
  addMindChild, addMindSibling, createFlowNode, defaultFlowDraft, defaultMindDraft,
  flattenMind, flowDraftToSource, mindmapToSource, parseDiagramDraft, removeMindNode, updateMindLabel
} from '../lib/memoDiagramModel';
import type { FlowDraft, MindNode } from '../lib/memoDiagramModel';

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

/** 可视化图表编辑器：流程图按「节点 + 连线」编辑，思维导图按树形层级编辑，实时预览。 */
export function MemoDiagramStudio({ source, isNew, onSave, onClose }: Props) {
  const initial = useMemo(() => parseDiagramDraft(source || ''), [source]);
  const [mode, setMode] = useState<'flowchart' | 'mindmap'>(initial.kind);
  const [flow, setFlow] = useState<FlowDraft>(() => (initial.kind === 'flowchart' ? initial.flow : defaultFlowDraft()));
  const [mind, setMind] = useState<MindNode>(() => (initial.kind === 'mindmap' ? initial.mind : defaultMindDraft()));
  const sourceText = mode === 'flowchart' ? flowDraftToSource(flow) : mindmapToSource(mind);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const patchFlow = (updater: (draft: FlowDraft) => FlowDraft) => setFlow((current) => updater(current));

  const addFlowNode = () => {
    setFlow((current) => {
      const node = createFlowNode(current.nodes, `步骤 ${current.nodes.length + 1}`, 'rect');
      const previous = current.nodes[current.nodes.length - 1];
      return {
        ...current,
        nodes: [...current.nodes, node],
        edges: previous ? [...current.edges, { from: previous.id, to: node.id, label: '', style: 'solid', arrow: true }] : current.edges
      };
    });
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
    setFlow((current) => {
      if (current.nodes.length <= 1) return current;
      return {
        ...current,
        nodes: current.nodes.filter((node) => node.id !== id),
        edges: current.edges.filter((edge) => edge.from !== id && edge.to !== id)
      };
    });
  };

  const patchFlowEdge = (index: number, patch: Partial<FlowDraft['edges'][number]>) => {
    patchFlow((current) => ({ ...current, edges: current.edges.map((edge, i) => (i === index ? { ...edge, ...patch } : edge)) }));
  };

  const removeFlowEdge = (index: number) => {
    patchFlow((current) => ({ ...current, edges: current.edges.filter((_, i) => i !== index) }));
  };

  const mindRows = mode === 'mindmap' ? flattenMind(mind).filter((item) => item.depth > 0) : [];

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
                <p className="diagram-studio-tip">「添加步骤」会自动从上一个节点连一条箭头过来；分支用「添加连线」后再选择起止节点。</p>

                <section className="diagram-studio-section">
                  <h4>节点</h4>
                  <div className="diagram-node-list">
                    {flow.nodes.map((node) => (
                      <div key={node.id} className="diagram-node-row">
                        <span className="diagram-id">{node.id}</span>
                        <input
                          value={node.label}
                          aria-label={'节点 ' + node.id + ' 文本'}
                          placeholder="节点文字"
                          onChange={(event) => patchFlow((current) => ({
                            ...current,
                            nodes: current.nodes.map((item) => (item.id === node.id ? { ...item, label: event.target.value } : item))
                          }))}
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
                    <p className="diagram-studio-tip">还没有连线；先添加节点，再点「添加连线」。</p>
                  )}
                </section>
              </>
            ) : (
              <>
                <div className="diagram-studio-toolbar">
                  <label className="diagram-mind-root">
                    <span>中心主题</span>
                    <input value={mind.label} onChange={(event) => setMind((current) => updateMindLabel(current, current.id, event.target.value))} />
                  </label>
                  <span className="diagram-studio-grow" />
                  <button type="button" className="diagram-studio-add" onClick={() => setMind((current) => addMindChild(current, current.id))}><Plus size={12} /> 添加分支</button>
                </div>
                <p className="diagram-studio-tip">每个节点右侧可以继续加「子项」或「同级」；层级越深，预览里越靠右。</p>
                <div className="diagram-mind-list">
                  {mindRows.map(({ node, depth }) => (
                    <div key={node.id} className="diagram-mind-row" style={{ paddingLeft: Math.min(84, (depth - 1) * 16) }}>
                      <span className="diagram-mind-bullet" aria-hidden />
                      <input
                        value={node.label}
                        aria-label={'导图节点 ' + node.label}
                        placeholder="主题"
                        onChange={(event) => setMind((current) => updateMindLabel(current, node.id, event.target.value))}
                      />
                      <button type="button" className="diagram-row-action" title="添加子项" onClick={() => setMind((current) => addMindChild(current, node.id))}><Plus size={11} /> 子项</button>
                      <button type="button" className="diagram-row-action" title="添加同级" onClick={() => setMind((current) => addMindSibling(current, node.id))}><Plus size={11} /> 同级</button>
                      <button type="button" className="diagram-row-remove" title="删除这个分支" aria-label={'删除导图节点 ' + node.label} onClick={() => setMind((current) => removeMindNode(current, node.id))}><Trash2 size={12} /></button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <footer className="diagram-studio-foot">
          <span>保存后会写入笔记，仍可随时点「编辑图表」继续修改。</span>
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" className="is-primary" onClick={() => onSave(sourceText)}>{isNew ? '插入到笔记' : '保存图表'}</button>
        </footer>
      </div>
    </div>
  );
}
