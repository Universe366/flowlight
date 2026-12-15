import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Code2, Copy, Download, GitBranch, ListTree, Plus, Redo2, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { DiagramCanvas, type DiagramSelection } from './DiagramCanvas';
import type { DiagramArrow, DiagramDirection, DiagramShape } from '../lib/memoDiagram';
import {
  createBlankDoc, docFromSource, docToSource, layoutDoc, nextDocNodeId, treeFromDoc,
  type DiagramDoc, type DiagramLayoutMode
} from '../lib/diagramDoc';
import {
  diagramToSvg, flowchartToMarkdown, mindmapToMarkdown, mindmapToOpml, svgToPngBase64
} from '../lib/diagramExport';
import type { DiagramExportFormat } from '../lib/diagramExport';

interface Props {
  source?: string;
  isNew?: boolean;
  onSave: (source: string) => void;
  onClose: () => void;
  /** 嵌入小工具等容器：不显示遮罩，占满父容器。 */
  embedded?: boolean;
  /** 底部主按钮文字。 */
  saveLabel?: string;
  /** 传入后额外显示「插入白板」按钮。 */
  onInsertWhiteboard?: (source: string) => void;
}

const DIRECTIONS: Array<{ value: DiagramDirection; label: string }> = [
  { value: 'LR', label: '从左到右' },
  { value: 'RL', label: '从右到左' },
  { value: 'TB', label: '从上到下' },
  { value: 'BT', label: '从下到上' }
];

const SHAPES: Array<{ value: DiagramShape; label: string }> = [
  { value: 'round', label: '圆角' },
  { value: 'rect', label: '矩形' },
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

function templateDoc(kind: 'mindmap' | 'flowchart' | 'meeting' | 'project'): DiagramDoc {
  if (kind === 'flowchart') {
    return {
      layout: 'flowchart', direction: 'LR',
      nodes: [
        { id: 'n1', label: '开始', shape: 'round', tone: 'accent' },
        { id: 'n2', label: '要做吗？', shape: 'diamond', tone: 'warn' },
        { id: 'n3', label: '执行步骤', shape: 'rect', tone: 'default' },
        { id: 'n4', label: '结束', shape: 'round', tone: 'ok' }
      ],
      edges: [
        { from: 'n1', to: 'n2', label: '', style: 'solid', arrow: true },
        { from: 'n2', to: 'n3', label: '是', style: 'solid', arrow: true },
        { from: 'n2', to: 'n4', label: '否', style: 'solid', arrow: true },
        { from: 'n3', to: 'n4', label: '', style: 'solid', arrow: true }
      ]
    };
  }
  const rootLabel = kind === 'meeting' ? '会议纪要' : kind === 'project' ? '项目计划' : '中心主题';
  const branches = kind === 'meeting' ? ['议题', '结论', '待办', '负责人'] : kind === 'project' ? ['目标', '里程碑', '分工', '风险'] : ['分支一', '分支二', '分支三'];
  const nodes: DiagramDoc['nodes'] = [{ id: 'n1', label: rootLabel, shape: 'round', tone: 'accent' }];
  const edges: DiagramDoc['edges'] = [];
  branches.forEach((label, index) => {
    const id = `n${index + 2}`;
    nodes.push({ id, label, shape: 'round', tone: index % 2 === 0 ? 'default' : 'ok' });
    edges.push({ from: 'n1', to: id, label: '', style: 'solid', arrow: false });
    if (index === 0) {
      nodes.push({ id: `n${branches.length + 2}`, label: '要点 A', shape: 'rect', tone: 'default' });
      edges.push({ from: id, to: `n${branches.length + 2}`, label: '', style: 'solid', arrow: false });
      nodes.push({ id: `n${branches.length + 3}`, label: '要点 B', shape: 'rect', tone: 'default' });
      edges.push({ from: id, to: `n${branches.length + 3}`, label: '', style: 'solid', arrow: false });
    }
  });
  return { layout: 'mindmap', direction: 'LR', nodes, edges };
}

const TEMPLATES: Array<{ id: 'mindmap' | 'flowchart' | 'meeting' | 'project'; label: string }> = [
  { id: 'mindmap', label: '思维导图' },
  { id: 'flowchart', label: '流程图' },
  { id: 'meeting', label: '会议纪要' },
  { id: 'project', label: '项目计划' }
];

/** 统一图表工作台：同一份节点/连线数据，可在思维导图与流程图布局之间切换。 */
export function MemoDiagramStudio({ source, isNew, onSave, onClose, embedded, saveLabel, onInsertWhiteboard }: Props) {
  const initial = useMemo(() => docFromSource(source || ''), [source]);
  const [doc, setDoc] = useState<DiagramDoc>(initial);
  const [selected, setSelected] = useState<DiagramSelection | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [viewMode, setViewMode] = useState<'visual' | 'source'>('visual');
  const [sourceDraft, setSourceDraft] = useState('');
  const [sourceStatus, setSourceStatus] = useState('');
  const historyRef = useRef<DiagramDoc[]>([]);
  const futureRef = useRef<DiagramDoc[]>([]);
  const lastDocRef = useRef(doc);
  const applyingHistoryRef = useRef(false);

  const layout = useMemo(() => layoutDoc(doc), [doc]);
  const sourceText = useMemo(() => docToSource(doc), [doc]);

  useEffect(() => {
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false;
      lastDocRef.current = doc;
      return;
    }
    if (lastDocRef.current === doc) return;
    historyRef.current.push(lastDocRef.current);
    if (historyRef.current.length > 80) historyRef.current.shift();
    futureRef.current = [];
    lastDocRef.current = doc;
  }, [doc]);

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current.push(doc);
    applyingHistoryRef.current = true;
    setDoc(prev);
    setSelected(null);
    setEditingId(null);
  }, [doc]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(doc);
    applyingHistoryRef.current = true;
    setDoc(next);
    setSelected(null);
    setEditingId(null);
  }, [doc]);

  const flash = (message: string) => {
    setExportStatus(message);
    window.setTimeout(() => setExportStatus((current) => (current === message ? '' : current)), 2200);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (viewMode === 'source') { setViewMode('visual'); return; }
        event.preventDefault();
        onClose();
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key === 'Enter') {
        event.preventDefault();
        onSave(docToSource(doc));
        return;
      }
      const key = event.key.toLowerCase();
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo(); else undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose, onSave, redo, undo, viewMode]);

  const selectedNode = selected?.type === 'node' ? doc.nodes.find((node) => node.id === selected.id) || null : null;
  const selectedEdgeIndex = selected?.type === 'edge' ? doc.edges.findIndex((edge) => edge.from === selected.from && edge.to === selected.to) : -1;
  const selectedEdge = selectedEdgeIndex >= 0 ? doc.edges[selectedEdgeIndex] : null;

  const addChildNode = (parentId?: string) => {
    const parent = parentId || doc.nodes[0]?.id;
    if (!parent) {
      const fresh = createBlankDoc(doc.layout);
      setDoc(fresh);
      setSelected({ type: 'node', id: fresh.nodes[0].id });
      setEditingId(fresh.nodes[0].id);
      return;
    }
    const id = nextDocNodeId(doc.nodes);
    const node: DiagramDoc['nodes'][number] = {
      id,
      label: '新节点',
      shape: doc.layout === 'mindmap' ? 'round' : 'rect',
      tone: 'default'
    };
    setDoc((prev) => ({
      ...prev,
      nodes: [...prev.nodes, node],
      edges: [...prev.edges, { from: parent, to: id, label: '', style: 'solid' as const, arrow: prev.layout === 'flowchart' }]
    }));
    setSelected({ type: 'node', id });
    setEditingId(id);
  };

  const addSiblingNode = (nodeId?: string) => {
    if (!nodeId) { addChildNode(); return; }
    const incoming = doc.edges.find((edge) => edge.to === nodeId);
    if (!incoming) { addChildNode(nodeId); return; }
    addChildNode(incoming.from);
  };

  const addConnection = (from: string, to: string) => {
    if (!from || !to || from === to) return;
    setDoc((prev) => {
      if (prev.edges.some((edge) => edge.from === from && edge.to === to)) return prev;
      return { ...prev, edges: [...prev.edges, { from, to, label: '', style: 'solid', arrow: prev.layout === 'flowchart' }] };
    });
  };

  const deleteSelection = () => {
    if (!selected) return;
    if (selected.type === 'node') {
      setDoc((prev) => {
        const nodes = prev.nodes.filter((node) => node.id !== selected.id);
        const edges = prev.edges.filter((edge) => edge.from !== selected.id && edge.to !== selected.id);
        if (!nodes.length) return prev;
        return { ...prev, nodes, edges };
      });
      setSelected(null);
      setEditingId(null);
      return;
    }
    setDoc((prev) => ({ ...prev, edges: prev.edges.filter((edge) => !(edge.from === selected.from && edge.to === selected.to)) }));
    setSelected(null);
  };

  const changeLabel = (id: string, label: string) => {
    setDoc((prev) => ({ ...prev, nodes: prev.nodes.map((node) => (node.id === id ? { ...node, label: label.trim() || '未命名' } : node)) }));
  };

  const changeShape = (id: string, shape: DiagramShape) => {
    setDoc((prev) => ({ ...prev, nodes: prev.nodes.map((node) => (node.id === id ? { ...node, shape } : node)) }));
  };

  const changeEdge = (patch: Partial<DiagramDoc['edges'][number]>) => {
    if (selectedEdgeIndex < 0) return;
    setDoc((prev) => ({ ...prev, edges: prev.edges.map((edge, index) => (index === selectedEdgeIndex ? { ...edge, ...patch } : edge)) }));
  };

  const changeLayout = (layoutMode: DiagramLayoutMode) => {
    setDoc((prev) => (prev.layout === layoutMode ? prev : { ...prev, layout: layoutMode }));
    setSelected(null);
    setEditingId(null);
  };

  const applyTemplate = (kind: 'mindmap' | 'flowchart' | 'meeting' | 'project') => {
    setDoc(templateDoc(kind));
    setSelected(null);
    setEditingId(null);
    setViewMode('visual');
  };

  const applySource = () => {
    const text = sourceDraft.trim();
    if (!/^(?:flowchart|graph|mindmap)\b/i.test(text)) {
      setSourceStatus('源码需要以 flowchart / graph / mindmap 开头');
      return;
    }
    const next = docFromSource(text);
    if (!next.nodes.length) {
      setSourceStatus('没有解析到任何节点');
      return;
    }
    setDoc(next);
    setViewMode('visual');
    setSelected(null);
    setEditingId(null);
    setSourceStatus('');
    flash('已应用 Mermaid 源码');
  };

  const onCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (selected?.type === 'node') {
      if (event.key === 'Tab') { event.preventDefault(); addChildNode(selected.id); return; }
      if (event.key === 'Enter') { event.preventDefault(); addSiblingNode(selected.id); return; }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelection(); return; }
      if (event.key === 'F2') { event.preventDefault(); setEditingId(selected.id); return; }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const index = doc.nodes.findIndex((node) => node.id === selected.id);
        const next = doc.nodes[index + (event.key === 'ArrowUp' ? -1 : 1)];
        if (next) { event.preventDefault(); setSelected({ type: 'node', id: next.id }); }
        return;
      }
    }
    if (selected?.type === 'edge' && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (!selected && (event.key === 'Tab' || event.key === 'Enter')) {
      event.preventDefault();
      addChildNode();
    }
  };

  const runAi = async (action: 'generate' | 'modify') => {
    const prompt = aiPrompt.trim();
    if (!prompt || aiBusy) return;
    if (!window.bsub.diagramAi) {
      setAiStatus('当前版本不支持 AI 图表生成');
      return;
    }
    setAiBusy(true);
    setAiStatus(action === 'modify' ? 'AI 正在修改当前图表…' : 'AI 正在生成图表…');
    try {
      const res = await window.bsub.diagramAi({
        kind: doc.layout,
        prompt,
        action,
        ...(action === 'modify' ? { source: sourceText } : {})
      });
      if (!res.ok) throw new Error(res.error);
      const next = docFromSource(res.data.source);
      if (!next.nodes.length) throw new Error('AI 返回的图表无法解析');
      setDoc(next);
      setSelected(null);
      setEditingId(null);
      setAiPrompt('');
      setAiStatus('已应用 AI 结果，可继续在画布上调整');
    } catch (error) {
      setAiStatus('AI 失败：' + ((error as Error)?.message || '未知错误'));
    } finally {
      setAiBusy(false);
    }
  };

  const saveExport = async (content: string, filename: string, filters: Array<{ name: string; extensions: string[] }>, encoding?: 'base64') => {
    const res = await window.bsub.saveTextFile?.({ content, filename, filters, ...(encoding ? { encoding } : {}) });
    if (res?.ok && !('canceled' in res.data)) flash('已导出 ' + filename);
    else if (res && !res.ok) flash('导出失败：' + res.error);
    else setExportStatus('');
  };

  const runExport = async (format: DiagramExportFormat | 'copy') => {
    setExportOpen(false);
    try {
      const svg = diagramToSvg(sourceText);
      const base = safeFileName(doc.layout === 'mindmap' ? doc.nodes[0]?.label || '思维导图' : doc.nodes[0]?.label || '流程图');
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
        const content = doc.layout === 'mindmap' ? mindmapToMarkdown(treeFromDoc(doc)) : flowchartToMarkdown(sourceText);
        await saveExport(content, base + '.md', [{ name: 'Markdown', extensions: ['md'] }]);
        return;
      }
      if (format === 'opml') {
        if (doc.layout !== 'mindmap') throw new Error('只有思维导图布局支持导出 OPML');
        await saveExport(mindmapToOpml(treeFromDoc(doc)), base + '.opml', [{ name: 'OPML 大纲', extensions: ['opml'] }]);
        return;
      }
      if (format === 'json') {
        await saveExport(JSON.stringify({ type: doc.layout, version: 1, doc }, null, 2), base + '.json', [{ name: 'JSON 数据', extensions: ['json'] }]);
      }
    } catch (error) {
      flash('导出失败：' + ((error as Error)?.message || '未知错误'));
    }
  };

  return (
    <div className={'diagram-studio-backdrop' + (embedded ? ' is-embedded' : '')} role="presentation">
      <div className="diagram-studio" role="dialog" aria-modal="true" aria-label={isNew ? '新建图表' : '编辑图表'}>
        <header className="diagram-studio-head">
          <div className="diagram-studio-title">
            <span>{isNew ? '新建图表' : '编辑图表'}</span>
            <strong>图表工作台</strong>
          </div>
          <div className="diagram-studio-modes" role="tablist" aria-label="布局方式">
            <button type="button" role="tab" aria-selected={doc.layout === 'mindmap'} className={doc.layout === 'mindmap' ? 'is-active' : ''} onClick={() => changeLayout('mindmap')}><ListTree size={13} /> 思维导图</button>
            <button type="button" role="tab" aria-selected={doc.layout === 'flowchart'} className={doc.layout === 'flowchart' ? 'is-active' : ''} onClick={() => changeLayout('flowchart')}><GitBranch size={13} /> 流程图</button>
          </div>
          <div className="diagram-view-modes" role="tablist" aria-label="编辑视图">
            <button type="button" className={viewMode === 'visual' ? 'is-active' : ''} onClick={() => { if (viewMode === 'source') applySource(); else setViewMode('visual'); }}>可视化</button>
            <button type="button" className={viewMode === 'source' ? 'is-active' : ''} onClick={() => { setSourceDraft(sourceText); setSourceStatus(''); setViewMode('source'); setSelected(null); setEditingId(null); }}><Code2 size={12} /> 源码</button>
          </div>
          <button type="button" className="diagram-studio-iconbtn" title="撤销（Ctrl+Z）" aria-label="撤销" onClick={undo}><Undo2 size={14} /></button>
          <button type="button" className="diagram-studio-iconbtn" title="重做（Ctrl+Shift+Z）" aria-label="重做" onClick={redo}><Redo2 size={14} /></button>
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
                {doc.layout === 'mindmap' ? <button type="button" role="menuitem" onClick={() => void runExport('opml')}>OPML 大纲</button> : null}
                <button type="button" role="menuitem" onClick={() => void runExport('json')}>JSON 数据</button>
                <button type="button" role="menuitem" onClick={() => void runExport('copy')}><Copy size={11} /> 复制 Mermaid 源码</button>
              </div>
            ) : null}
          </div>
          <button type="button" className="diagram-studio-close" title="关闭" aria-label="关闭" onClick={onClose}><X size={15} /></button>
        </header>

        <div className="diagram-studio-body">
          <div className="diagram-studio-preview" aria-label="图表画布">
            {viewMode === 'source' ? (
              <div className="diagram-source-editor">
                <textarea
                  value={sourceDraft}
                  spellCheck={false}
                  aria-label="Mermaid 源码"
                  placeholder={'flowchart LR\n  A[开始] --> B[结束]'}
                  onChange={(event) => setSourceDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                      event.preventDefault();
                      applySource();
                    }
                  }}
                />
                <div className="diagram-source-actions">
                  <span>{sourceStatus || '直接编辑 Mermaid 源码，Ctrl+Enter 应用'}</span>
                  <button type="button" onClick={() => setViewMode('visual')}>返回可视化</button>
                  <button type="button" className="is-primary" onClick={applySource}>应用源码</button>
                </div>
              </div>
            ) : (
              <>
                <DiagramCanvas
                  doc={doc}
                  layout={layout}
                  selected={selected}
                  onSelect={setSelected}
                  editingId={editingId}
                  onEditingChange={setEditingId}
                  onLabelChange={changeLabel}
                  onCreateEdge={addConnection}
                  onAddNode={() => addChildNode()}
                  onKeyDown={onCanvasKeyDown}
                />
                <p className="diagram-canvas-hint">双击空白处新建节点 · 双击节点改名 · 拖右侧圆点连线 · 选中后 Tab 子节点 / Enter 同级 / Delete 删除 / F2 改名</p>
              </>
            )}
          </div>

          <div className="diagram-studio-panel">
            <section className="diagram-studio-section diagram-ai-section">
              <h4><Sparkles size={12} /> AI 生成 / 修改</h4>
              <div className="diagram-ai-box">
                <textarea
                  value={aiPrompt}
                  placeholder={doc.layout === 'mindmap' ? '例如：做一份「周末旅行计划」思维导图，含交通、住宿、行李、预算四个分支' : '例如：用户登录流程，含验证码校验与失败重试'}
                  aria-label="AI 图表描述或修改要求"
                  rows={2}
                  onChange={(event) => setAiPrompt(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                      event.preventDefault();
                      void runAi('generate');
                    }
                  }}
                />
                <div className="diagram-ai-actions">
                  <button type="button" className="diagram-studio-add" disabled={aiBusy || !aiPrompt.trim()} onClick={() => void runAi('generate')}>
                    <Sparkles size={12} /> {aiBusy ? '处理中…' : 'AI 生成'}
                  </button>
                  <button type="button" className="diagram-ai-modify" disabled={aiBusy || !aiPrompt.trim()} title="在当前图表基础上按描述修改" onClick={() => void runAi('modify')}>
                    AI 修改当前图表
                  </button>
                </div>
              </div>
              {aiStatus ? <p className="diagram-studio-tip diagram-ai-status">{aiStatus}</p> : null}
            </section>

            <div className="diagram-studio-toolbar">
              <label>
                <span>布局</span>
                <select value={doc.layout} onChange={(event) => changeLayout(event.target.value as DiagramLayoutMode)}>
                  <option value="mindmap">思维导图（树形）</option>
                  <option value="flowchart">流程图</option>
                </select>
              </label>
              {doc.layout === 'flowchart' ? (
                <label>
                  <span>方向</span>
                  <select value={doc.direction} onChange={(event) => setDoc((prev) => ({ ...prev, direction: event.target.value as DiagramDirection }))}>
                    {DIRECTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              ) : null}
              <span className="diagram-studio-grow" />
              <button type="button" className="diagram-studio-add" onClick={() => addChildNode(selectedNode?.id)}><Plus size={12} /> 添加节点</button>
              <button type="button" className="diagram-ai-modify" onClick={() => addSiblingNode(selectedNode?.id)} disabled={!selectedNode}>添加同级</button>
            </div>

            <div className="diagram-templates" aria-label="模板">
              <span>模板</span>
              {TEMPLATES.map((item) => (
                <button key={item.id} type="button" onClick={() => applyTemplate(item.id)}>{item.label}</button>
              ))}
            </div>

            {selectedNode ? (
              <section className="diagram-studio-section">
                <h4>选中的节点</h4>
                <div className="diagram-inspector">
                  <label className="diagram-inspector-field">
                    <span>文字</span>
                    <input value={selectedNode.label} aria-label="节点文字" onChange={(event) => changeLabel(selectedNode.id, event.target.value)} />
                  </label>
                  <label className="diagram-inspector-field">
                    <span>形状</span>
                    <select value={selectedNode.shape} aria-label="节点形状" onChange={(event) => changeShape(selectedNode.id, event.target.value as DiagramShape)}>
                      {SHAPES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </label>
                  <div className="diagram-inspector-actions">
                    <button type="button" className="diagram-studio-add" onClick={() => addChildNode(selectedNode.id)}><Plus size={12} /> 子节点（Tab）</button>
                    <button type="button" className="diagram-ai-modify" onClick={() => addSiblingNode(selectedNode.id)}><Plus size={12} /> 同级（Enter）</button>
                    <button type="button" className="diagram-ai-modify" onClick={() => setEditingId(selectedNode.id)}>改名（F2）</button>
                    <button type="button" className="diagram-ai-modify danger" onClick={deleteSelection}><Trash2 size={12} /> 删除</button>
                  </div>
                </div>
              </section>
            ) : selectedEdge ? (
              <section className="diagram-studio-section">
                <h4>选中的连线</h4>
                <div className="diagram-inspector">
                  <div className="diagram-inspector-row">
                    <label className="diagram-inspector-field">
                      <span>起点</span>
                      <select value={selectedEdge.from} onChange={(event) => changeEdge({ from: event.target.value })}>
                        {doc.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
                      </select>
                    </label>
                    <label className="diagram-inspector-field">
                      <span>终点</span>
                      <select value={selectedEdge.to} onChange={(event) => changeEdge({ to: event.target.value })}>
                        {doc.nodes.map((node) => <option key={node.id} value={node.id}>{node.label}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="diagram-inspector-field">
                    <span>标签（可选）</span>
                    <input value={selectedEdge.label} placeholder="例如：是 / 否" onChange={(event) => changeEdge({ label: event.target.value })} />
                  </label>
                  <div className="diagram-inspector-row">
                    <label className="diagram-inspector-field">
                      <span>线型</span>
                      <select value={selectedEdge.style} onChange={(event) => changeEdge({ style: event.target.value as DiagramArrow })}>
                        {EDGE_STYLES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    <label className="diagram-inspector-check">
                      <input type="checkbox" checked={selectedEdge.arrow} onChange={(event) => changeEdge({ arrow: event.target.checked })} />
                      箭头
                    </label>
                  </div>
                  <div className="diagram-inspector-actions">
                    <button type="button" className="diagram-ai-modify danger" onClick={deleteSelection}><Trash2 size={12} /> 删除连线</button>
                  </div>
                </div>
              </section>
            ) : (
              <section className="diagram-studio-section">
                <h4>怎么用</h4>
                <p className="diagram-studio-tip">在画布上双击空白处新建节点，双击节点直接改名；选中节点后按 <kbd>Tab</kbd> 加子节点、<kbd>Enter</kbd> 加同级、<kbd>F2</kbd> 改名、<kbd>Delete</kbd> 删除。拖动节点右侧圆点到另一个节点即可连线；选中连线可修改标签、线型和箭头。</p>
                <p className="diagram-studio-tip">同一份数据可以随时在「思维导图」和「流程图」布局之间切换，不需要重新录入。</p>
              </section>
            )}
          </div>
        </div>

        <footer className="diagram-studio-foot">
          <span>{exportStatus || '画布：双击新建/改名 · Tab 子节点 · Enter 同级 · Delete 删除 · 拖圆点连线 · Ctrl+Z 撤销 · Ctrl+Enter 保存'}</span>
          {onInsertWhiteboard ? (
            <button type="button" onClick={() => onInsertWhiteboard(sourceText)}>插入白板</button>
          ) : null}
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" className="is-primary" onClick={() => onSave(sourceText)}>{saveLabel || (isNew ? '插入到笔记' : '保存图表')}</button>
        </footer>
      </div>
    </div>
  );
}
