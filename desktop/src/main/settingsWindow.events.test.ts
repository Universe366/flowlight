import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 独立设置窗口也是普通 BrowserWindow：设置页里用 window.bsub.onXxx 订阅的
 * 进度/状态事件，主进程必须发给所有窗口（ctx.broadcast / getAllWindows），
 * 不能再只 ctx.send 给主窗口——0.242 把设置搬到独立窗口后，这样会让设置的
 * 本地模型下载进度、MCP 更新等“看起来没反应”。
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(here, '..', '..');

function read(relative: string): string {
  return fs.readFileSync(path.join(desktopRoot, relative), 'utf8');
}

function settingsSubscriptions(): string[] {
  const files = [
    'src/renderer/src/components/SettingsPanel.tsx',
    ...fs
      .readdirSync(path.join(desktopRoot, 'src/renderer/src/components/settings'))
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => 'src/renderer/src/components/settings/' + name)
  ];
  const names = new Set<string>();
  for (const file of files) {
    for (const match of read(file).matchAll(/bsub\??\.(on[A-Z][A-Za-z0-9_]*)/g)) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}

function channels(): string[] {
  const preload = read('src/preload/index.ts');
  return settingsSubscriptions().map((name) => {
    const start = preload.indexOf(name + ':');
    const match = start >= 0 ? /'([a-z][a-z0-9-]*:[a-z0-9-]+)'/.exec(preload.slice(start, start + 400)) : null;
    if (!match) throw new Error('preload 里找不到 ' + name + ' 对应的 channel');
    return match[1];
  });
}

function mainSources(): string[] {
  const dir = path.join(desktopRoot, 'src/main');
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name === 'ipc') {
        for (const file of fs.readdirSync(path.join(dir, 'ipc'))) {
          if (file.endsWith('.ts') && !file.endsWith('.test.ts')) out.push(read('src/main/ipc/' + file));
        }
      }
      continue;
    }
    if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      out.push(read('src/main/' + entry.name));
    }
  }
  return out;
}

describe('独立设置窗口的事件广播契约', () => {
  it('设置页订阅的事件都能收到（不能只 ctx.send 给主窗口）', () => {
    const sources = mainSources();
    const missing: string[] = [];
    for (const channel of channels()) {
      if (channel === 'update:status') {
        // 更新状态由 updater.send() 遍历 BrowserWindow.getAllWindows() 广播。
        if (!read('src/main/updater.ts').includes('BrowserWindow.getAllWindows()')) {
          missing.push(channel);
        }
        continue;
      }
      const viaSend = sources.some((source) => source.includes(`ctx.send('${channel}'`));
      const viaBroadcast = sources.some((source) => source.includes(`ctx.broadcast('${channel}'`));
      if (viaSend || !viaBroadcast) missing.push(channel);
    }
    expect(missing).toEqual([]);
  });
});
