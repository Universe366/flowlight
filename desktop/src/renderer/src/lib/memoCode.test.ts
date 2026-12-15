import { describe, expect, it } from 'vitest';
import { languageLabel, tokenizeCode } from './memoCode';

describe('代码块轻量高亮', () => {
  it('识别 JS 的关键字、字符串、数字与注释', () => {
    const tokens = tokenizeCode('const answer = 42; // 注释\nconst name = "流光";', 'js');
    expect(tokens.find((token) => token.text === 'const')?.kind).toBe('keyword');
    expect(tokens.find((token) => token.text === '42')?.kind).toBe('number');
    expect(tokens.find((token) => token.kind === 'string')?.text).toBe('"流光"');
    expect(tokens.find((token) => token.kind === 'comment')?.text).toContain('注释');
  });

  it('Python 使用 # 注释，未知/纯文本语言保持 plain', () => {
    const python = tokenizeCode('def add(a):\n    return a + 1  # 加一', 'python');
    expect(python.find((token) => token.kind === 'comment')?.text).toContain('加一');
    expect(python.find((token) => token.text === 'def')?.kind).toBe('keyword');
    expect(tokenizeCode('const x = 1', 'text')).toEqual([{ text: 'const x = 1', kind: 'plain' }]);
    expect(tokenizeCode('x', '')).toEqual([{ text: 'x', kind: 'plain' }]);
  });

  it('语言名称便于阅读', () => {
    expect(languageLabel('ts')).toBe('TypeScript');
    expect(languageLabel('')).toBe('代码');
    expect(languageLabel('brainfuck')).toBe('brainfuck');
  });
});
