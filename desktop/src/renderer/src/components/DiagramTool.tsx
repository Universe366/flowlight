import { useState } from 'react';
import { defaultFlowDraft, flowDraftToSource } from '../lib/memoDiagramModel';
import { MemoDiagramStudio } from './MemoDiagramStudio';
import '../memo.css';

const STORAGE_KEY = 'toolbox-diagram-source';

function loadSource(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && saved.trim()) return saved;
  } catch {
    // ignore
  }
  return flowDraftToSource(defaultFlowDraft());
}

/** 小工具里的独立图表工作台：流程图 / 思维导图，支持 AI 生成与修改，内容保存在本机。 */
export function DiagramTool() {
  const [source, setSource] = useState(loadSource);
  const [reload, setReload] = useState(0);
  return (
    <div className="diagram-tool-host">
      <MemoDiagramStudio
        key={reload}
        source={source}
        embedded
        saveLabel="保存图表"
        onClose={() => setReload((value) => value + 1)}
        onSave={(next) => {
          setSource(next);
          try {
            localStorage.setItem(STORAGE_KEY, next);
          } catch {
            // 存不下不影响本次使用
          }
          setReload((value) => value + 1);
        }}
      />
    </div>
  );
}
