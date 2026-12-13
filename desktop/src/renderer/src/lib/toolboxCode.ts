/** 用户自己编写的小工具：HTML/CSS/JS 存在 localStorage，运行在 sandbox iframe。 */
export interface CodeTool {
  id: string;
  name: string;
  description: string;
  html: string;
  createdAt: number;
}

export const CODE_TOOL_KEY = 'toolbox-code-tools';
export const MAX_CODE_TOOLS = 20;
export const MAX_CODE_BYTES = 200 * 1024;

export function loadCodeTools(): CodeTool[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(CODE_TOOL_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CodeTool => {
        const tool = item as Partial<CodeTool> | null;
        return Boolean(
          tool &&
            typeof tool.id === 'string' &&
            typeof tool.name === 'string' &&
            typeof tool.html === 'string' &&
            tool.html.length > 0
        );
      })
      .map((tool) => ({
        id: tool.id,
        name: tool.name.slice(0, 40),
        description: String(tool.description || '').slice(0, 120),
        html: tool.html.slice(0, MAX_CODE_BYTES),
        createdAt: Number(tool.createdAt) || Date.now()
      }))
      .slice(0, MAX_CODE_TOOLS);
  } catch {
    return [];
  }
}

export function saveCodeTools(tools: CodeTool[]): void {
  try {
    localStorage.setItem(CODE_TOOL_KEY, JSON.stringify(tools.slice(0, MAX_CODE_TOOLS)));
  } catch {
    // localStorage 满了也不影响当前会话
  }
}

export function validateCodeTool(name: string, html: string): string | null {
  if (!name.trim()) return '请填写工具名称';
  if (!html.trim()) return '请填写 HTML';
  if (html.length > MAX_CODE_BYTES) return 'HTML 超过 200KB，无法保存';
  return null;
}

/** 新建时的最小示例，包含样式、按钮和脚本，方便直接改。 */
export const CODE_TOOL_STARTER = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 24px; font: 14px system-ui, sans-serif; }
  button { padding: 10px 16px; border: 1px solid #8888; border-radius: 8px; cursor: pointer; }
  strong { font-size: 24px; }
</style>
</head>
<body>
  <p>我的第一个工具</p>
  <strong id="count">0</strong>
  <p><button id="inc">点我 +1</button></p>
  <script>
    let count = 0;
    const output = document.getElementById('count');
    document.getElementById('inc').addEventListener('click', () => {
      count += 1;
      output.textContent = String(count);
    });
  </script>
</body>
</html>`;
