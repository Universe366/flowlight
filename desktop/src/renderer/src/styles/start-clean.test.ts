import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(here, 'start-clean.css'), 'utf8');

describe('随身小窗口起始页 · 侧栏网页', () => {
  it('侧栏网页要换行铺开，不能在窄窗口里被 nowrap 横向裁掉', () => {
    const block =
      /\.start-clean\.sc-compact \.sc-sidebar-pages-list\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    expect(block).toContain('flex-wrap: wrap');
    expect(block).not.toContain('nowrap');
    expect(block).not.toContain('overflow-x: auto');
  });
});
