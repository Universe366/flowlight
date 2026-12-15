/** 流程图 / 思维导图的 AI 生成与修改：统一走 quick 任务模型，只输出 Mermaid 源码。 */
import { chatOnce } from './aiClient';
import { loadSettings, platformForTask } from './settings';
import { needsApiKey } from './platformKey';

export interface DiagramAiInput {
  kind: 'flowchart' | 'mindmap';
  prompt: string;
  /** generate = 根据描述新建；modify = 在当前图表上按要求修改。 */
  action?: 'generate' | 'modify';
  source?: string;
}

export interface DiagramAiResult {
  source: string;
  kind: 'flowchart' | 'mindmap';
}

const COMMON_RULES = [
  '你是一个流程图 / 思维导图生成器。只输出 Mermaid 源码，不要 Markdown 代码块，不要解释。',
  '- 流程图必须使用 flowchart 语法：首行 `flowchart LR`（或 TB/RL/BT），节点写成 `A[步骤文字]`、`B{判断}`、`C(开始)`；连线写成 `A --> B` 或 `A -->|标签| B`；节点 id 只用大写字母和数字（A、B、C…）。',
  '- 思维导图必须使用 mindmap 语法：首行 `mindmap`，根节点写 `((中心主题))`，子节点用两个空格缩进，一行一个节点。',
  '- 节点文字简洁（尽量不超过 18 个汉字），不要包含方括号、圆括号、引号、换行或竖线等会破坏语法的字符。',
  '- 不要输出 subgraph、HTML 标签或任何非 Mermaid 内容。'
].join('\n');

function cleanSource(raw: string, kind: 'flowchart' | 'mindmap'): string {
  let text = String(raw || '').trim();
  const fence = /```(?:mermaid)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) text = fence[1].trim();
  text = text.replace(/^```(?:mermaid)?\s*/i, '').replace(/```$/, '').trim();
  if (kind === 'mindmap') {
    const lines = text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/\s+$/, ''));
    const start = lines.findIndex((line) => /^mindmap\b/i.test(line.trim()));
    if (start >= 0) text = ['mindmap', ...lines.slice(start + 1).filter((line) => line.trim())].join('\n');
    if (!/^mindmap\b/i.test(text)) text = 'mindmap\n' + lines.filter((line) => line.trim()).join('\n');
    return text;
  }
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => /^(?:flowchart|graph)\b/i.test(line.trim()));
  if (start > 0) text = lines.slice(start).join('\n');
  if (!/^(?:flowchart|graph)\b/i.test(text)) text = 'flowchart LR\n' + text;
  return text.trim();
}

export async function diagramAi(input: DiagramAiInput): Promise<DiagramAiResult> {
  const prompt = String(input?.prompt || '').trim();
  const action = input?.action === 'modify' ? 'modify' : 'generate';
  const kind: 'flowchart' | 'mindmap' = input?.kind === 'mindmap' ? 'mindmap' : 'flowchart';
  if (!prompt) throw new Error('请先描述想要的图表内容');
  if (action === 'modify' && !String(input?.source || '').trim()) throw new Error('当前没有可修改的图表');
  const settings = loadSettings();
  const platform = platformForTask('quick', settings);
  if (!platform || !platform.model) throw new Error('还没有配置 AI 模型，先在设置里选一个');
  if (needsApiKey(platform) && !String(platform.apiKey || '').trim()) {
    throw new Error('还没有可用的 AI Key，先在设置里配置');
  }
  const user = action === 'modify'
    ? ['请按下面的要求修改当前图表，保留没有提到的节点和结构，输出完整的修改后源码。', '当前源码：', '```mermaid', String(input.source), '```', '修改要求：' + prompt].join('\n')
    : ['请根据下面的描述生成图表：', prompt].join('\n');
  const result = await chatOnce(
    platform,
    [
      { role: 'system', content: COMMON_RULES + '\n本次要输出的图表类型：' + (kind === 'mindmap' ? 'mindmap 思维导图' : 'flowchart 流程图') },
      { role: 'user', content: user }
    ],
    { temperature: 0.2, maxTokens: 1800, task: 'quick' }
  );
  const source = cleanSource(result.text, kind);
  if (kind === 'mindmap') {
    const body = source.split('\n').slice(1).filter((line) => line.trim());
    if (!body.length) throw new Error('AI 返回的思维导图内容为空，请换个说法重试');
  } else {
    if (!/(?:-->|---|-\.->|==>)/.test(source) && !/\w+\s*[[(]/.test(source)) {
      throw new Error('AI 返回的内容无法识别为流程图，请换个说法重试');
    }
  }
  return { source, kind };
}
