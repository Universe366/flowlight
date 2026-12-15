import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Code2, Copy, Download, GitBranch, ListTree, Plus, Redo2, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { DiagramCanvas } from './DiagramCanvas';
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
export function MemoDiagramStudio({ source, isNew, onSave, onClose, embedded, saveLabel, onInsertWhiteboard }: Props) {
  const initial = useMemo(() => parseDiagramDraft(source || ''), [source]);
  const [mode, setMode] = useState<'flowchart' | 'mindmap'>(initial.kind);
  const [flow, setFlow] = useState<FlowDraft>(() => (initial.kind === 'flowchart' ? initial.flow : defaultFlowDraft()));
  const [mind, setMind] = useState<MindNode>(() => (initial.kind === 'mindmap' ? initial.mind : defaultMindDraft()));
  const [exportOpen, setExportOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'visual' | 'source'>('visual');
  const [sourceDraft, setSourceDraft] = useState('');
  const [sourceStatus, setSourceStatus] = useState('');
  const historyRef = useRef<Array<{ mode: 'flowchart' | 'mindmap'; flow: FlowDraft; mind: MindNode }>>([]);
  const futureRef = useRef<Array<{ mode: 'flowchart' | 'mindmap'; flow: FlowDraft; mind: MindNode }>>([]);
  const lastSnapshotRef = useRef({ mode, flow, mind });
  const applyingHistoryRef = useRef(false);
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const sourceText = mode === 'flowchart' ? flowDraftToSource(flow) : mindmapToSource(mind);
  const mindRows = useMemo(() => flattenMind(mind), [mind]);

  // 记录图表编辑历史：任何节点/连线/布局改动都可以 Ctrl+Z 撤销。
  useEffect(() => {
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false;
      lastSnapshotRef.current = { mode, flow, mind };
      return;
    }
    const prev = lastSnapshotRef.current;
    if (prev.mode !== mode) {
      lastSnapshotRef.current = { mode, flow, mind };
      return;
    }
    if (prev.flow === flow && prev.mind === mind) return;
    historyRef.current.push(prev);
    if (historyRef.current.length > 80) historyRef.current.shift();
    futureRef.current = [];
    lastSnapshotRef.current = { mode, flow, mind };
  }, [mode, flow, mind]);

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current.push({ mode, flow, mind });
    applyingHistoryRef.current = true;
    setMode(prev.mode);
    setFlow(prev.flow);
    setMind(prev.mind);
    setSelectedId(null);
  }, [mode, flow, mind]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push({ mode, flow, mind });
    applyingHistoryRef.current = true;
    setMode(next.mode);
    setFlow(next.flow);
    setMind(next.mind);
    setSelectedId(null);
  }, [mode, flow, mind]);

  const focusInput = (id: string) => {
    window.setTimeout(() => {
      const input = inputRefs.current.get(id);
      if (!input) return;
      input.focus();
      input.select();
      input.scrollIntoView?.({ block: 'nearest' });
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
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && key === 'y') {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flow, mind, mode, onClose, onSave, redo, undo]);

  const patchFlow = (updater: (draft: FlowDraft) => FlowDraft) => setFlow((current) => updater(current));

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
        kind: mode,
        prompt,
        action,
        ...(action === 'modify' ? { source: sourceText } : {})
      });
      if (!res.ok) throw new Error(res.error);
      const draft = parseDiagramDraft(res.data.source);
      setMode(res.data.kind);
      if (res.data.kind === 'mindmap') {
        if (draft.kind !== 'mindmap' || !draft.mind.label) throw new Error('AI 返回的思维导图无法解析');
        setMind(draft.mind);
      } else {
        if (draft.kind !== 'flowchart' || !draft.flow.nodes.length) throw new Error('AI 返回的流程图无法解析');
        setFlow(draft.flow);
      }
      setAiPrompt('');
      setAiStatus('已应用 AI 结果，可继续手动调整后保存');
    } catch (error) {
      setAiStatus('AI 失败：' + ((error as Error)?.message || '未知错误'));
    } finally {
      setAiBusy(false);
    }
  };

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
    setSelectedId(node.id);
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
    setSelectedId(node.id);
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
    if (fallback) {
      setSelectedId(fallback.id);
      focusInput(fallback.id);
    }
  };

  const patchFlowEdge = (index: number, patch: Partial<FlowDraft['edges'][number]>) => {
    patchFlow((current) => ({ ...current, edges: current.edges.map((edge, i) => (i === index ? { ...edge, ...patch } : edge)) }));
  };

  const removeFlowEdge = (index: number) => {
    patchFlow((current) => ({ ...current, edges: current.edges.filter((_, i) => i !== index) }));
  };

  const applySource = () => {
    const text = sourceDraft.trim();
    if (!/^(?:flowchart|graph|mindmap)\b/i.test(text)) {
      setSourceStatus('源码需要以 flowchart / graph / mindmap 开头');
      return;
    }
    const draft = parseDiagramDraft(text);
    if (draft.kind === 'mindmap') {
      setMode('mindmap');
      setMind(draft.mind);
    } else {
      if (!draft.flow.nodes.length) {
        setSourceStatus('没有解析到任何节点');
        return;
      }
      setMode('flowchart');
      setFlow(draft.flow);
    }
    setViewMode('visual');
    setSelectedId(null);
    setSourceStatus('');
    flash('已应用 Mermaid 源码');
  };

  const onCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (mode === 'flowchart') {
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        addFlowBranch(selectedId || undefined);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (selectedId && flow.nodes.length > 1) {
          event.preventDefault();
          removeFlowNode(selectedId);
        }
        return;
      }
      if (event.key === 'F2' && selectedId) {
        event.preventDefault();
        focusInput(selectedId);
        return;
      }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        const index = flow.nodes.findIndex((node) => node.id === selectedId);
        const next = flow.nodes[index + (event.key === 'ArrowUp' ? -1 : 1)];
        if (next) {
          event.preventDefault();
          setSelectedId(next.id);
        }
      }
      return;
    }
    if (event.key === 'Tab' || (event.key === 'Enter' && (!selectedId || selectedId === mind.id))) {
      event.preventDefault();
      const id = newMindId();
      const parentId = selectedId || mind.id;
      setMind((current) => addMindChild(current, parentId, '新分支', id));
      setSelectedId(id);
      focusInput(id);
      return;
    }
    if (event.key === 'Enter' && selectedId) {
      event.preventDefault();
      const id = newMindId();
      setMind((current) => addMindSibling(current, selectedId, '新分支', id));
      setSelectedId(id);
      focusInput(id);
      return;
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId && selectedId !== mind.id) {
      event.preventDefault();
      const index = mindRows.findIndex((row) => row.node.id === selectedId);
      const fallback = mindRows[Math.max(0, index - 1)]?.node.id || mind.id;
      setMind((current) => removeMindNode(current, selectedId));
      setSelectedId(fallback);
      focusInput(fallback);
      return;
    }
    if (event.key === 'F2' && selectedId) {
      event.preventDefault();
      focusInput(selectedId);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      const index = mindRows.findIndex((row) => row.node.id === selectedId);
      const next = mindRows[index + (event.key === 'ArrowUp' ? -1 : 1)];
      if (next) {
        event.preventDefault();
        setSelectedId(next.node.id);
      }
    }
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
    <div className={'diagram-studio-backdrop' + (embedded ? ' is-embedded' : '')} role="presentation">
      <div className="diagram-studio" role="dialog" aria-modal="true" aria-label={isNew ? '新建图表' : '编辑图表'}>
        <header className="diagram-studio-head">
          <div className="diagram-studio-title">
            <span>{isNew ? '新建图表' : '编辑图表'}</span>
            <strong>流程图 / 思维导图</strong>
          </div>
          <div className="diagram-studio-modes" role="tablist">
            <button type="button" role="tab" aria-selected={mode === 'flowchart'} className={mode === 'flowchart' ? 'is-active' : ''} onClick={() => { setMode('flowchart'); setSelectedId(null); setViewMode('visual'); }}><GitBranch size={13} /> 流程图</button>
            <button type="button" role="tab" aria-selected={mode === 'mindmap'} className={mode === 'mindmap' ? 'is-active' : ''} onClick={() => { setMode('mindmap'); setSelectedId(null); setViewMode('visual'); }}><ListTree size={13} /> 思维导图</button>
          </div>
          <div className="diagram-view-modes" role="tablist" aria-label="编辑视图">
            <button type="button" className={viewMode === 'visual' ? 'is-active' : ''} onClick={() => { if (viewMode === 'source') applySource(); else setViewMode('visual'); }}>可视化</button>
            <button type="button" className={viewMode === 'source' ? 'is-active' : ''} onClick={() => { setSourceDraft(sourceText); setSourceStatus(''); setViewMode('source'); setSelectedId(null); }}><Code2 size={12} /> 源码</button>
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
                  mode={mode}
                  flow={flow}
                  mind={mind}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onKeyDown={onCanvasKeyDown}
                  onLabelChange={(id, label) => {
                    if (mode === 'flowchart') {
                      setFlow((current) => ({
                        ...current,
                        nodes: current.nodes.map((node) => (node.id === id ? { ...node, label } : node))
                      }));
                    } else {
                      setMind((current) => updateMindLabel(current, id, label));
                    }
                  }}
                  onCreateEdge={(from, to) => {
                    setFlow((current) =>
                      current.edges.some((edge) => edge.from === from && edge.to === to)
                        ? current
                        : { ...current, edges: [...current.edges, { from, to, label: '', style: 'solid', arrow: true }] }
                    );
                  }}
                />
                <p className="diagram-canvas-hint">点击节点选中 · 双击原地改名 · 拖动节点右侧圆点可连线 · Enter/Tab 添加 · Delete 删除</p>
              </>
            )}
          </div>

          <div className="diagram-studio-panel">
            <section className="diagram-studio-section diagram-ai-section">
              <h4><Sparkles size={12} /> AI 生成 / 修改</h4>
              <div className="diagram-ai-box">
                <textarea
                  value={aiPrompt}
                  placeholder={mode === 'mindmap' ? '例如：做一份「周末旅行计划」思维导图，含交通、住宿、行李、预算四个分支' : '例如：用户登录流程，含验证码校验与失败重试'}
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
          <span>{exportStatus || '画布：单击选中 · 双击改名 · Enter/Tab 添加 · Delete 删除 · Ctrl+Z 撤销 · Ctrl+Enter 保存'}</span>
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
