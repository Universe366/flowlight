// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CODE_TOOL_STARTER,
  MAX_CODE_BYTES,
  MAX_CODE_TOOLS,
  loadCodeTools,
  saveCodeTools,
  validateCodeTool
} from './toolboxCode';

describe('toolboxCode', () => {
  it('round-trips code tools and caps the list', () => {
    const tools = Array.from({ length: MAX_CODE_TOOLS + 3 }, (_, index) => ({
      id: 't' + index,
      name: '工具' + index,
      description: '',
      html: CODE_TOOL_STARTER,
      createdAt: index
    }));
    saveCodeTools(tools);
    expect(loadCodeTools()).toHaveLength(MAX_CODE_TOOLS);
  });

  it('validates name, html and size', () => {
    expect(validateCodeTool('', '<p>x</p>')).toMatch(/名称/);
    expect(validateCodeTool('x', '')).toMatch(/HTML/);
    expect(validateCodeTool('x', 'a'.repeat(MAX_CODE_BYTES + 1))).toMatch(/200KB/);
    expect(validateCodeTool('x', '<p>x</p>')).toBeNull();
  });
});
