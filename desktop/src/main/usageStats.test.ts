import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({ dir: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => state.dir, isPackaged: false }
}));

async function loadModule() {
  vi.resetModules();
  return import('./usageStats');
}

describe('usageStats', () => {
  afterEach(() => {
    try {
      fs.rmSync(state.dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  it('初始化记录一次启动，并累计事件到当天', async () => {
    state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));
    const usage = await loadModule();
    usage.initUsageStats({ startSurface: 'companion' });
    usage.recordUsage('companion.dock');
    usage.recordUsage('companion.dock');
    usage.recordUsage('icon.click');
    const snapshot = usage.usageStatsSnapshot();
    expect(snapshot.totals['app.launch']).toBe(1);
    expect(snapshot.totals['companion.dock']).toBe(2);
    expect(snapshot.totals['icon.click']).toBe(1);
    expect(snapshot.meta.startSurface).toBe('companion');
    expect(snapshot.days[0].totals['companion.dock']).toBe(2);
  });

  it('flush 后写入 usage-counters.json，重启可读回', async () => {
    state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));
    const usage = await loadModule();
    usage.initUsageStats({ startSurface: 'main' });
    usage.recordUsage('main.open');
    usage.flushUsageStats();
    const file = path.join(state.dir, 'usage-counters.json');
    expect(fs.existsSync(file)).toBe(true);
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(stored.totals['main.open']).toBe(1);

    const reloaded = await loadModule();
    reloaded.initUsageStats({ startSurface: 'main' });
    const snapshot = reloaded.usageStatsSnapshot();
    expect(snapshot.totals['main.open']).toBe(1);
    expect(snapshot.totals['app.launch']).toBe(2);
  });

  it('损坏文件不会抛错，按新文件继续', async () => {
    state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-test-'));
    fs.writeFileSync(path.join(state.dir, 'usage-counters.json'), '{bad json', 'utf8');
    const usage = await loadModule();
    usage.initUsageStats({ startSurface: 'main' });
    expect(usage.usageStatsSnapshot().totals['app.launch']).toBe(1);
  });
});
