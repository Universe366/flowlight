/** 代码块轻量高亮：不引入 Prism/Shiki，按语言给注释、字符串、数字与关键字着色。 */
export type CodeTokenKind = 'plain' | 'comment' | 'string' | 'number' | 'keyword' | 'literal';

export interface CodeToken {
  text: string;
  kind: CodeTokenKind;
}

const KEYWORDS = new Set(
  [
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default',
    'delete', 'do', 'elif', 'else', 'enum', 'export', 'extends', 'false', 'finally', 'for', 'from',
    'function', 'if', 'import', 'in', 'instanceof', 'interface', 'let', 'new', 'none', 'not', 'null',
    'or', 'and', 'pass', 'private', 'protected', 'public', 'raise', 'return', 'static', 'super',
    'switch', 'this', 'throw', 'true', 'try', 'type', 'typeof', 'undefined', 'var', 'void', 'while',
    'with', 'yield', 'fn', 'func', 'struct', 'impl', 'match', 'use', 'pub', 'mut', 'package', 'select',
    'go', 'defer', 'chan', 'range', 'val', 'object', 'when', 'is', 'as', 'lambda', 'print', 'echo',
    'then', 'fi', 'done', 'function', 'end'
  ]
);

export function languageLabel(lang: string): string {
  const value = String(lang || '').trim().toLowerCase();
  const names: Record<string, string> = {
    js: 'JavaScript', jsx: 'JSX', javascript: 'JavaScript', ts: 'TypeScript', tsx: 'TSX', typescript: 'TypeScript',
    py: 'Python', python: 'Python', json: 'JSON', html: 'HTML', css: 'CSS', scss: 'SCSS', sh: 'Shell',
    bash: 'Bash', shell: 'Shell', zsh: 'Shell', sql: 'SQL', md: 'Markdown', markdown: 'Markdown',
    yaml: 'YAML', yml: 'YAML', java: 'Java', kotlin: 'Kotlin', kt: 'Kotlin', c: 'C', cpp: 'C++',
    'c++': 'C++', cs: 'C#', csharp: 'C#', go: 'Go', rust: 'Rust', rs: 'Rust', php: 'PHP', ruby: 'Ruby',
    rb: 'Ruby', text: '纯文本', txt: '纯文本', plaintext: '纯文本', mermaid: 'Mermaid', vue: 'Vue',
    xml: 'XML', dockerfile: 'Dockerfile', ini: 'INI', toml: 'TOML'
  };
  return names[value] || (value ? value.slice(0, 20) : '代码');
}

function commentPrefixes(lang: string): string[] {
  const value = lang.toLowerCase();
  if (['py', 'python', 'sh', 'bash', 'shell', 'zsh', 'yaml', 'yml', 'rb', 'ruby', 'toml', 'ini', 'dockerfile'].includes(value)) {
    return ['#'];
  }
  if (['sql'].includes(value)) return ['--'];
  if (['html', 'xml', 'vue', 'md', 'markdown'].includes(value)) return ['<!--'];
  return ['//'];
}

/** 把代码切成 token；不识别语言时整段按 plain 返回。 */
export function tokenizeCode(code: string, lang: string): CodeToken[] {
  const value = String(lang || '').trim().toLowerCase();
  if (!value || ['text', 'txt', 'plaintext', 'mermaid'].includes(value)) return [{ text: code, kind: 'plain' }];
  const comments = commentPrefixes(value);
  const commentPart = comments
    .map((prefix) => {
      const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (prefix === '<!--') return `<!--[\\s\\S]*?-->`;
      if (prefix === '#') return `#[^\\n]*`;
      return `${escaped}[^\\n]*`;
    })
    .join('|');
  const pattern = new RegExp(
    `(${commentPart})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|(\\b\\d+(?:\\.\\d+)?\\b)|([A-Za-z_$][\\w$]*)`,
    'g'
  );
  const tokens: CodeToken[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    if (match.index > last) tokens.push({ text: code.slice(last, match.index), kind: 'plain' });
    if (match[1]) tokens.push({ text: match[1], kind: 'comment' });
    else if (match[2]) tokens.push({ text: match[2], kind: 'string' });
    else if (match[3]) tokens.push({ text: match[3], kind: 'number' });
    else if (match[4]) {
      const word = match[4].toLowerCase();
      tokens.push({
        text: match[4],
        kind: KEYWORDS.has(word) ? (['true', 'false', 'null', 'none', 'undefined'].includes(word) ? 'literal' : 'keyword') : 'plain'
      });
    } else {
      tokens.push({ text: match[0], kind: 'plain' });
    }
    last = match.index + match[0].length;
  }
  if (last < code.length) tokens.push({ text: code.slice(last), kind: 'plain' });
  return tokens;
}
