import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 桌面端冒烟 / E2E：启动真实 Electron、连 CDP，验证壳、设置、库、笔记与回收站。
 *
 * 用法：npm run smoke
 * 依赖：本机 Electron 二进制、图形会话（Windows 直接跑；Linux 需要 xvfb）。
 * 隔离：临时 BSUB_USER_DATA，不会碰真实库。
 */
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bsub-smoke-'));
// 冒烟脚本验证主窗口壳、资料库与设置，固定从主窗口启动，避免默认随身优先改变断言目标。
fs.writeFileSync(
  path.join(userData, 'settings.json'),
  JSON.stringify({ general: { startSurface: 'main' } }),
  'utf8'
);
const port = 9300 + Math.floor(Math.random() * 200);

function electronBin() {
  try {
    return require('electron');
  } catch {
    return path.join(desktop, 'node_modules', 'electron', 'dist', 'electron.exe');
  }
}

const env = { ...process.env, BSUB_USER_DATA: userData };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBin(), ['.', `--remote-debugging-port=${port}`], {
  cwd: desktop,
  env,
  stdio: 'ignore',
  windowsHide: true
});

function stop() {
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
  try {
    fs.rmSync(userData, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  } catch {
    // ignore
  }
}

async function waitForTarget(timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      const targets = await response.json();
      const page = targets.find(
        (target) => target.type === 'page' && String(target.url).includes('renderer/index.html')
      );
      if (page) return page;
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('等待 Electron CDP 超时');
}

function evaluate(ws, expression) {
  return new Promise((resolve, reject) => {
    const id = Math.floor(Math.random() * 1e9);
    const timer = setTimeout(() => reject(new Error('CDP evaluate 超时')), 20000);
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener('message', onMessage);
      if (message.result?.exceptionDetails) {
        const detail = message.result.exceptionDetails;
        const text = detail.exception?.description || detail.text || JSON.stringify(detail);
        reject(new Error(text));
      } else {
        resolve(message.result?.result?.value);
      }
    };
    ws.addEventListener('message', onMessage);
    ws.send(
      JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, returnByValue: true, awaitPromise: true }
      })
    );
  });
}

/** 在渲染进程里执行一段 async 函数体，返回其 JSON 结果。 */
async function run(ws, body) {
  const value = await evaluate(ws, `(async () => { ${body} })()`);
  return value === undefined ? undefined : JSON.parse(value);
}

async function waitForWindowTarget(kind, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json`);
      const targets = await response.json();
      const found = targets.find(
        (target) => target.type === 'page' && String(target.url).includes(`window=${kind}`)
      );
      if (found) return found;
    } catch {
      // not ready
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`等待 window=${kind} 窗口超时`);
}


async function connectTarget(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  return socket;
}

const passed = [];

const state = { tabCount: 0, videoId: 0 };
let current = '';

async function step(name, fn) {
  current = name;
  const started = Date.now();
  const detail = await fn();
  passed.push(name);
  console.log(`PASS  ${name}${detail ? `  -> ${detail}` : ''}  (${Date.now() - started}ms)`);
}

const SMOKE_TITLE = '冒烟自检 · 流光';
const ingestPayload = {
  info: {
    kind: 'video',
    bvid: 'BVSMOKE00001',
    aid: 1,
    cid: 1,
    epId: null,
    seasonId: null,
    page: 1,
    partTitle: '',
    parts: [],
    title: SMOKE_TITLE,
    owner: 'self-test',
    desc: '',
    duration: 120,
    url: 'https://www.bilibili.com/video/BVSMOKE00001',
    signature: 'smoke'
  },
  track: {
    lan: 'zh-CN',
    lanDoc: '中文（自动生成）',
    url: 'https://example.invalid/smoke.json',
    isAi: true,
    aiStatus: 2,
    source: 'smoke'
  },
  lines: [
    { start: 0, end: 1.5, text: '流光自检第一句' },
    { start: 1.5, end: 3, text: '第二句包含关键词' },
    { start: 3, end: 4, text: '第三句结束' }
  ]
};

try {
  const target = await waitForTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  // 1. 窗口 + preload
  await step('窗口与 preload', async () => {
    // 连续启动时 CDP 可能先抓到正在销毁的旧页面，等壳真正加载完再断言。
    const deadline = Date.now() + 15000;
    let title = '';
    let api = '';
    while (Date.now() < deadline) {
      title = String(await evaluate(ws, 'document.title'));
      api = String(await evaluate(ws, 'typeof window.bsub'));
      const ready = String(await evaluate(ws, 'document.readyState'));
      if (title === '流光' && api === 'object' && ready === 'complete') break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (title !== '流光') throw new Error(`窗口标题异常：${title}`);
    if (api !== 'object') throw new Error('preload API 未注入');
    // 首启向导是 renderer 全屏浮层；后续步骤按真实使用完成它，
    // 否则网页视图会被（正确地）隐藏，悬停预览拿不到截图。
    await evaluate(ws, 'window.bsub.finishWizard().then(() => null)');
    await new Promise((resolve) => setTimeout(resolve, 400));
    return `title=${title}`;
  });

  // 2. 标签页
  await step('标签页列表', async () => {
    const tabs = JSON.parse(
      await evaluate(ws, 'window.bsub.listTabs().then((list) => JSON.stringify(list))')
    );
    if (!Array.isArray(tabs) || tabs.length === 0) throw new Error('没有打开的标签页');
    state.tabCount = tabs.length;
    return tabs.length;
  });

  // 3. 设置读写（改一个无副作用的开关再还原）
  await step('设置读写与持久化', async () => {
    const result = await run(
      ws,
      `
      const first = await window.bsub.getSettings();
      if (!first.ok) throw new Error('getSettings: ' + first.error);
      if (first.data.version !== ${JSON.stringify(pkg.version)}) {
        throw new Error('版本不一致: ' + first.data.version);
      }
      const next = JSON.parse(JSON.stringify(first.data.settings));
      const before = next.general.autoFollow;
      next.general.autoFollow = !before;
      const saved = await window.bsub.saveSettings(next);
      if (!saved.ok) throw new Error('saveSettings: ' + saved.error);
      const second = await window.bsub.getSettings();
      if (!second.ok) throw new Error('getSettings(2): ' + second.error);
      if (second.data.settings.general.autoFollow !== !before) {
        throw new Error('设置未持久化');
      }
      const restored = JSON.parse(JSON.stringify(second.data.settings));
      restored.general.autoFollow = before;
      const back = await window.bsub.saveSettings(restored);
      if (!back.ok) throw new Error('restore: ' + back.error);
      return JSON.stringify({ version: first.data.version, toggled: !before, restored: before });
      `
    );
    return `version=${result.version}`;
  });

  // 4. 入库 + 列表 + 详情 + 搜索
  await step('字幕入库与检索', async () => {
    const result = await run(
      ws,
      `
      const payload = ${JSON.stringify(ingestPayload)};
      const ingested = await window.bsub.ingestLibrary(payload);
      if (!ingested.ok) throw new Error('ingest: ' + ingested.error);
      if (ingested.data.lineCount !== payload.lines.length) {
        throw new Error('入库行数不符: ' + ingested.data.lineCount);
      }
      const list = await window.bsub.listLibrary();
      if (!list.ok) throw new Error('list: ' + list.error);
      const hit = list.data.videos.find((v) => v.id === ingested.data.videoId);
      if (!hit) throw new Error('列表里找不到刚入库的条目');
      if (hit.title !== payload.info.title) throw new Error('标题不符: ' + hit.title);
      const detail = await window.bsub.getLibraryItem(ingested.data.videoId);
      if (!detail.ok) throw new Error('detail: ' + detail.error);
      if (!detail.data.bundle || detail.data.bundle.lines.length !== payload.lines.length) {
        throw new Error('详情字幕行数不符');
      }
      const search = await window.bsub.searchLibrary('冒烟自检');
      if (!search.ok) throw new Error('search: ' + search.error);
      if (search.data.total + search.data.videos.length === 0) {
        throw new Error('搜索结果为空');
      }
      return JSON.stringify({ videoId: ingested.data.videoId });
      `
    );
    state.videoId = result.videoId;
    return `videoId=${result.videoId}`;
  });

  // 5. 笔记保存
  await step('笔记保存与读取', async () => {
    const note = '# 冒烟笔记\n这是 E2E 写入的内容。';
    await run(
      ws,
      `
      const saved = await window.bsub.saveNote(${state.videoId}, ${JSON.stringify(note)});
      if (!saved.ok) throw new Error('saveNote: ' + saved.error);
      const read = await window.bsub.getNote(${state.videoId});
      if (!read.ok) throw new Error('getNote: ' + read.error);
      if (!read.data || read.data.content !== ${JSON.stringify(note)}) {
        throw new Error('笔记内容不一致');
      }
      const versions = await window.bsub.getNoteVersions(${state.videoId});
      if (!versions.ok) throw new Error('note-versions: ' + versions.error);
      return JSON.stringify({ versions: versions.data.length });
      `
    );
    return 'saved';
  });

  // 6. 回收站：删除 → 恢复 → 再删 → 清空
  await step('回收站删除与恢复', async () => {
    const result = await run(
      ws,
      `
      const id = ${state.videoId};
      const removed = await window.bsub.removeLibrary(id);
      if (!removed.ok || !removed.data.removed) throw new Error('remove: ' + removed.error);
      const trash = await window.bsub.listTrash();
      if (!trash.ok) throw new Error('trash list: ' + trash.error);
      const entry = trash.data.find((item) => item.videoId === id);
      if (!entry) throw new Error('回收站里找不到条目');
      const restored = await window.bsub.restoreTrash(entry.id);
      if (!restored.ok) throw new Error('restore: ' + restored.error);
      const list = await window.bsub.listLibrary();
      if (!list.ok) throw new Error('list(2): ' + list.error);
      const revived = list.data.videos.find((v) => v.title === ${JSON.stringify(SMOKE_TITLE)});
      if (!revived) throw new Error('恢复后列表里没有该条目');
      const removedAgain = await window.bsub.removeLibrary(revived.id);
      if (!removedAgain.ok) throw new Error('remove(2): ' + removedAgain.error);
      const cleared = await window.bsub.clearTrash();
      if (!cleared.ok) throw new Error('clear trash: ' + cleared.error);
      return JSON.stringify({ trashId: entry.id, revivedId: revived.id, cleared: cleared.data.removed });
      `
    );
    return `trashId=${result.trashId} cleared=${result.cleared}`;
  });

  // 7. 任务中心（jobs 域）
  await step('任务中心通道', async () => {
    const result = await run(
      ws,
      `
      const list = await window.bsub.listJobs();
      if (!list.ok || !Array.isArray(list.data)) throw new Error('jobs:list 异常');
      const retry = await window.bsub.retryJob('smoke-not-a-job');
      if (retry.ok || !retry.error) throw new Error('jobs:retry 应返回错误');
      await window.bsub.cancelJob('smoke-not-a-job');
      return JSON.stringify({ jobs: list.data.length });
      `
    );
    return `jobs=${result.jobs}`;
  });

  // 8. AI 参数校验（不发网络请求）
  await step('AI 参数校验', async () => {
    const result = await run(
      ws,
      `
      const bad = await window.bsub.summarize({});
      if (bad.ok) throw new Error('空载荷不应通过校验');
      return JSON.stringify({ error: bad.error });
      `
    );
    return result.error;
  });

  // 8b. 侧栏网页通道（只验证 IPC 与视图生命周期，不依赖页面内容）
  await step('侧栏网页通道', async () => {
    const result = await run(
      ws,
      `
      const saved = await window.bsub.saveSidebarPages([
        { id: 'smoke', title: 'Smoke', url: 'https://example.com/' }
      ]);
      if (!saved.ok) throw new Error('sidebar-pages:save ' + saved.error);
      if (saved.data.length !== 1) throw new Error('sidebar pages 未保存');
      const activated = await window.bsub.sidebarWebActivate(saved.data[0]);
      if (!activated.ok) throw new Error('sidebar-web:activate ' + activated.error);
      window.bsub.sidebarWebBounds({ x: 40, y: 120, width: 260, height: 400 });
      window.bsub.sidebarWebVisible(false);
      window.bsub.sidebarWebVisible(true);
      window.bsub.sidebarWebDeactivate();
      const cleared = await window.bsub.clearSidebarWebData();
      if (!cleared.ok) throw new Error('sidebar-web:clear ' + cleared.error);
      return JSON.stringify({ pages: saved.data.length });
      `
    );
    return `pages=${result.pages}`;
  });

  // 8c. 本地视频：打开 → 本地 PageInfo → 读取播放进度
  await step('本地视频通道', async () => {
    const sample = path.join(userData, 'smoke-local.mp4');
    const ffmpeg = require('ffmpeg-static');
    const made = spawnSync(
      ffmpeg,
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=320x240:d=6',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        sample
      ],
      { stdio: 'ignore' }
    );
    if (made.status !== 0 || !fs.existsSync(sample)) throw new Error('无法生成测试视频');
    const result = await run(
      ws,
      `
      const opened = await window.bsub.openLocalVideo(${JSON.stringify(sample)});
      if (!opened.ok) throw new Error('local:open ' + opened.error);
      if (!opened.data?.tabId) throw new Error('没有创建本地标签');
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const info = await window.bsub.getPageInfo();
      if (!info.ok) throw new Error('page:info ' + info.error);
      if (info.data.kind !== 'local') throw new Error('不是本地视频: ' + info.data.kind);
      const time = await window.bsub.getTime();
      if (!time.ok) throw new Error('getTime ' + time.error);
      const subs = await window.bsub.getSubtitles(info.data.signature);
      if (!subs.ok) throw new Error('getSubtitles ' + subs.error);
      if (subs.data.needLogin) throw new Error('本地视频不应要求登录');
      const saved = await window.bsub.savedSubtitles(info.data);
      if (!saved.ok) throw new Error('savedSubtitles ' + saved.error);
      if (saved.data.length) throw new Error('未转写时不应有本地轨');
      const lib = await window.bsub.listLibrary();
      if (!lib.ok) throw new Error('listLibrary ' + lib.error);
      if (!lib.data.videos.some((item) => item.url.startsWith('file:'))) throw new Error('本地视频没有入库');
      const tabs = await window.bsub.listTabs();
      const local = tabs.find((tab) => tab.url.startsWith('file:') && tab.active);
      if (!local) throw new Error('没有激活的本地标签');
      await window.bsub.closeTab(local.id);
      return JSON.stringify({ title: info.data.title, duration: info.data.duration, current: time.data.currentTime });
      `
    );
    return `title=${result.title} duration=${result.duration}`;
  });

  // 8d. 通用网页视频：本地 HTML + <video>，验证探测与 PageInfo
  await step('通用网页视频通道', async () => {
    const sample = path.join(userData, 'smoke-local.mp4');
    const server = http.createServer((req, res) => {
      if (req.url === '/' || req.url === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><title>通用视频页面</title><style>video{width:640px;height:360px;display:block}</style>' +
            '<video src="/sample.mp4" preload="metadata" controls></video>'
        );
        return;
      }
      if (req.url === '/sample.mp4') {
        const stat = fs.statSync(sample);
        const range = req.headers.range;
        if (range) {
          const match = /bytes=(\d+)-(\d*)/.exec(String(range));
          const start = Number(match?.[1] || 0);
          const end = match?.[2] ? Number(match[2]) : stat.size - 1;
          res.writeHead(206, {
            'Content-Type': 'video/mp4',
            'Accept-Ranges': 'bytes',
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Content-Length': end - start + 1
          });
          fs.createReadStream(sample, { start, end }).pipe(res);
        } else {
          res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': stat.size });
          fs.createReadStream(sample).pipe(res);
        }
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      const result = await run(
        ws,
        `
        const tabId = await window.bsub.newTab('http://127.0.0.1:${port}/');
        if (!tabId) throw new Error('newTab 没有返回标签 id');
        await new Promise((resolve) => setTimeout(resolve, 3200));
        const tabs = await window.bsub.listTabs();
        const tab = tabs.find((item) => item.active);
        if (!tab) throw new Error('没有活动标签');
        if (!tab.hasVideo) throw new Error('没有探测到视频');
        const info = await window.bsub.getPageInfo();
        if (!info.ok) throw new Error('page:info ' + info.error);
        if (info.data.kind !== 'web') throw new Error('kind=' + info.data.kind);
        if (!String(info.data.mediaUrl || '').includes('/sample.mp4')) {
          throw new Error('没有提取到媒体直链: ' + info.data.mediaUrl);
        }
        const time = await window.bsub.getTime();
        if (!time.ok) throw new Error('getTime ' + time.error);
        await window.bsub.closeTab(tab.id);
        return JSON.stringify({ title: info.data.title, kind: info.data.kind, duration: info.data.duration });
        `
      );
      return `kind=${result.kind} duration=${result.duration}`;
    } finally {
      server.close();
    }
  });

  // 9. 历史与导出记录
  await step('历史与导出记录', async () => {
    const result = await run(
      ws,
      `
      const history = await window.bsub.getHistory();
      if (!history.ok || !Array.isArray(history.data)) throw new Error('history:list 异常');
      const exports = await window.bsub.listExports();
      if (!exports.ok || !Array.isArray(exports.data)) throw new Error('exports:list 异常');
      return JSON.stringify({ history: history.data.length, exports: exports.data.length });
      `
    );
    return `history=${result.history} exports=${result.exports}`;
  });

  // 10. 诊断 / 权限 / 更新 / 桥状态（启动路径的只读 IPC）
  await step('启动路径只读通道', async () => {
    const result = await run(
      ws,
      `
      const diagnostics = await window.bsub.getDiagnostics();
      if (!diagnostics.ok) throw new Error('diagnostics:get ' + diagnostics.error);
      if (!diagnostics.data.version) throw new Error('诊断缺少版本');
      if (diagnostics.data.version !== ${JSON.stringify(pkg.version)}) {
        throw new Error('诊断版本不一致: ' + diagnostics.data.version);
      }
      const permissions = await window.bsub.listSitePermissions();
      if (!permissions.ok || !Array.isArray(permissions.data)) {
        throw new Error('permissions:list 异常');
      }
      const update = await window.bsub.getUpdateStatus();
      if (!update.ok || !update.data || typeof update.data.state !== 'string') {
        throw new Error('update:status 异常');
      }
      const bridge = await window.bsub.getBridgeStatus();
      if (!bridge.ok || typeof bridge.data.running !== 'boolean') {
        throw new Error('bridge:status 异常');
      }
      return JSON.stringify({
        version: diagnostics.data.version,
        permissions: permissions.data.length,
        update: update.data.state,
        bridge: bridge.data.running ? 'running' : 'stopped'
      });
      `
    );
    return `diag=${result.version} perms=${result.permissions} update=${result.update} bridge=${result.bridge}`;
  });

  // 11. 启动落盘：临时 userData 下应生成 libraries / settings
  await step('启动落盘', async () => {
    const files = ['library.db', 'settings.json'];
    const missing = files.filter((name) => !fs.existsSync(path.join(userData, name)));
    if (missing.length) throw new Error(`缺少 ${missing.join(', ')}`);
    return files.join(' + ');
  });

  // 12. 标签增强：休眠/唤醒、静音、最近关闭
  await step('标签增强', async () => {
    const result = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          const original = (await window.bsub.listTabs()).find((tab) => tab.active);
          const id = await window.bsub.newTab('https://example.com');
          await new Promise((r) => setTimeout(r, 600));
          if (original) await window.bsub.activateTab(original.id);
          await new Promise((r) => setTimeout(r, 400));
          const slept = await window.bsub.sleepTab(id);
          await new Promise((r) => setTimeout(r, 250));
          const asleep = (await window.bsub.listTabs()).find((tab) => tab.id === id);
          const woke = await window.bsub.wakeTab(id);
          await new Promise((r) => setTimeout(r, 400));
          await window.bsub.setTabMuted(id, true);
          await new Promise((r) => setTimeout(r, 300));
          const mutedIcon = Boolean(
            document.querySelector('.tab-audio.is-muted, .tab-audio[title="取消静音"]')
          );
          const muteButton = document.querySelector('.tab-audio[title="取消静音"]');
          muteButton?.click();
          await new Promise((r) => setTimeout(r, 300));
          const unmuted = !document.querySelector('.tab-audio.is-muted');
          await window.bsub.closeTab(id);
          await new Promise((r) => setTimeout(r, 600));
          const closedList = await window.bsub.listClosedTabs();
          document.querySelector('.tab-actions-wrap > button')?.click();
          await new Promise((r) => setTimeout(r, 300));
          const recent = document.querySelector('.tab-actions-menu button[title*="example.com"]');
          const hasRecent = Boolean(recent);
          recent?.click();
          await new Promise((r) => setTimeout(r, 700));
          const reopened = (await window.bsub.listTabs()).find(
            (tab) => tab.url.includes('example.com')
          );
          if (reopened) await window.bsub.closeTab(reopened.id);
          if (original) await window.bsub.activateTab(original.id);
          return JSON.stringify({
            slept,
            suspended: asleep?.suspended === true,
            woke,
            mutedIcon,
            unmuted,
            hasRecent,
            closedCount: closedList.length
          });
        })()`
      )
    );
    if (!result.slept || !result.suspended || !result.woke) {
      throw new Error(`休眠/唤醒异常：${JSON.stringify(result)}`);
    }
    if (!result.mutedIcon || !result.unmuted) throw new Error('静音状态没有反映到 UI');
    if (!result.hasRecent) throw new Error(`最近关闭里没有刚关掉的标签：${JSON.stringify(result)}`);
    return `sleep/wake mute recent ${JSON.stringify(result)}`;
  });

  // 13. 分组 / 悬停展开 / 悬停预览
  await step('垂直栏交互', async () => {
    const result = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          const active = (await window.bsub.listTabs()).find((tab) => tab.active);
          const group = await window.bsub.createTabGroup('冒烟分组', 'green');
          await window.bsub.assignTabGroup(active.id, group.id);
          await new Promise((r) => setTimeout(r, 350));
          const head = document.querySelector('.tab-group-head');
          const headText = head?.textContent || '';
          await window.bsub.toggleTabGroupCollapsed(group.id);
          await new Promise((r) => setTimeout(r, 250));
          const collapsed = Boolean(document.querySelector('.tab-group.is-green'));
          await window.bsub.renameTabGroup(group.id, '冒烟分组2');
          await new Promise((r) => setTimeout(r, 250));
          const renamed = document.querySelector('.tab-group-head')?.textContent || '';
          await window.bsub.assignTabGroup(active.id, null);
          await window.bsub.closeTabGroup(group.id);
          await new Promise((r) => setTimeout(r, 250));
          return JSON.stringify({
            headText,
            collapsed,
            renamed,
            gone: !document.querySelector('.tab-group-head')
          });
        })()`
      )
    );
    if (!result.headText.includes('冒烟分组')) throw new Error(`分组头没有渲染：${result.headText}`);
    if (!result.collapsed) throw new Error('分组折叠没有生效');
    if (!result.renamed.includes('冒烟分组2')) throw new Error(`分组重命名没有生效：${result.renamed}`);
    if (!result.gone) throw new Error('关闭分组后分组头仍在');

    const hover = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          const strip = document.querySelector('.tab-strip');
          document.querySelector('.tab-collapse')?.click();
          await new Promise((r) => setTimeout(r, 260));
          const collapsed = strip.className.includes('is-collapsed');
          strip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
          // 机器忙时 React 状态更新会晚于 320ms，改成轮询。
          let peeking = false;
          for (let index = 0; index < 10; index += 1) {
            await new Promise((r) => setTimeout(r, 100));
            if (strip.className.includes('is-peeking')) {
              peeking = true;
              break;
            }
          }
          const peekWidth = Math.round(strip.getBoundingClientRect().width);
          strip.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 320));
          const restored = !strip.className.includes('is-peeking');
          document.querySelector('.tab-collapse')?.click();
          // 等 React 把折叠状态真正切回来，再重新取节点（旧节点会被重渲染替换）。
          for (let index = 0; index < 20; index += 1) {
            await new Promise((r) => setTimeout(r, 100));
            if (!strip.className.includes('is-collapsed')) break;
          }
          const tab = document.querySelector('.tab.is-active') || document.querySelector('.tab');
          tab?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
          // 预览要等悬停延迟 + 截图回传；固定 1100ms 在机器忙时会偶发失败，改成轮询。
          let preview = false;
          for (let index = 0; index < 30; index += 1) {
            await new Promise((r) => setTimeout(r, 100));
            if (document.querySelector('.tab-preview')) {
              preview = true;
              break;
            }
          }
          tab?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
          return JSON.stringify({ collapsed, peeking, peekWidth, restored, preview });
        })()`
      )
    );
    if (!hover.collapsed || !hover.peeking || !hover.restored) {
      throw new Error(`悬停展开异常：${JSON.stringify(hover)}`);
    }
    if (!hover.preview) throw new Error('悬停没有出现标签预览');
    return `group peek(${hover.peekWidth}) preview ${JSON.stringify(result)}`;
  });

  // 14. 设置页全宽 / 起始页结构
  await step('设置页与起始页', async () => {
    await evaluate(
      ws,
      `(async () => {
        document.querySelector('.settings-entry')?.click();
        return 'ok';
      })()`
    );
    const settingsTarget = await waitForWindowTarget('settings');
    const settingsWs = await connectTarget(settingsTarget);
    const settingsInfo = JSON.parse(
      await evaluate(
        settingsWs,
        `(async () => {
          // 机器忙时设置页正文会晚于 450ms 挂载，轮询到搜索框出现。
          for (let index = 0; index < 25; index += 1) {
            await new Promise((r) => setTimeout(r, 100));
            if (document.querySelector('.settings-search-input')) break;
          }
          const page = document.querySelector('.settings-page');
          return JSON.stringify({
            settings: Boolean(page),
            standalone: Boolean(document.querySelector('.settings-page.is-standalone')),
            width: page ? Math.round(page.getBoundingClientRect().width) : 0,
            win: innerWidth
          });
        })()`
      )
    );
    if (!settingsInfo.settings) throw new Error('设置页没有打开');
    if (!settingsInfo.standalone) throw new Error('设置页没有在独立窗口中打开');
    if (settingsInfo.width < settingsInfo.win - 4) {
      throw new Error(`设置页没有占满宽度：${settingsInfo.width}/${settingsInfo.win}`);
    }

    // 搜索过滤：输入「导出」应只剩少量分组
    const search = JSON.parse(
      await evaluate(
        settingsWs,
        `(async () => {
          const input = document.querySelector('.settings-search-input');
          if (!(input instanceof HTMLInputElement)) {
            throw new Error(
              'settings-search-input 不是 input: ' +
                JSON.stringify({
                  found: Boolean(input),
                  tag: input?.tagName,
                  cls: input?.className,
                  sections: document.querySelectorAll('.settings-section').length,
                  text: (document.body.innerText || '').slice(0, 160)
                })
            );
          }
          const setValue = (el, value) => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(el, value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
          };
          const total = document.querySelectorAll('.settings-section').length;
          setValue(input, '导出');
          await new Promise((r) => setTimeout(r, 400));
          const all = document.querySelectorAll('.settings-section').length;
          const visible = [...document.querySelectorAll('.settings-section')].filter(
            (el) => el.style.display !== 'none'
          ).length;
          setValue(input, '');
          await new Promise((r) => setTimeout(r, 300));
          return JSON.stringify({ total, all, visible });
        })()`
      )
    );
    if (!(search.visible > 0 && search.visible < search.all)) {
      throw new Error(`设置搜索过滤没有生效：${search.visible}/${search.all}`);
    }

    // 改一个字段 → 自动保存（不再需要 Ctrl+S）
    const saved = JSON.parse(
      await evaluate(
        settingsWs,
        `(async () => {
          // 切到「启动与窗口」，改主页地址；起始页城市设置已经不存在了。
          [...document.querySelectorAll('.settings-nav-item')]
            .find((el) => el.textContent?.includes('启动与窗口'))
            ?.click();
          await new Promise((r) => setTimeout(r, 300));
          const input = [...document.querySelectorAll('.settings-input')].find(
            (el) => el.placeholder === '留空 = 起始页'
          );
          if (!(input instanceof HTMLInputElement)) throw new Error('没有找到主页地址输入框');
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, 'https://example.com');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise((r) => setTimeout(r, 250));
          const dirty = Boolean(document.querySelector('.settings-toolbar-hint.is-dirty'));
          await new Promise((r) => setTimeout(r, 1200));
          const snapshot = await window.bsub.getSettings();
          return JSON.stringify({
            dirty,
            city: snapshot.data.settings.general.homeUrl,
            hint: document.querySelector('.settings-toolbar-hint')?.textContent || ''
          });
        })()`
      )
    );
    if (!saved.dirty) throw new Error('修改后没有出现未保存状态');
    if (saved.city !== 'https://example.com')
      throw new Error(`自动保存没有落盘：${saved.city}`);
    if (!saved.hint.includes('已自动保存')) throw new Error(`保存后状态没更新：${saved.hint}`);

    await evaluate(
      settingsWs,
      `(() => {
        document.querySelector('.settings-page-head .mini-btn')?.click();
        return 'ok';
      })()`
    );
    await new Promise((resolve) => setTimeout(resolve, 450));
    try {
      settingsWs.close();
    } catch {
      // 设置窗口已关闭时忽略
    }
    await evaluate(
      ws,
      `(async () => {
        const snapshot = (await window.bsub.getSettings()).data.settings;
        snapshot.general.homeUrl = '';
        await window.bsub.saveSettings(snapshot);
        await new Promise((r) => setTimeout(r, 300));
        document.querySelector('button[title="主页"]')?.click();
        await new Promise((r) => setTimeout(r, 1000));
        return 'ok';
      })()`
    );
    const startInfo = JSON.parse(
      await evaluate(
        ws,
        `JSON.stringify({
          page: Boolean(document.querySelector('.start-page, .start-clean')),
          vertical: Boolean(document.querySelector('.tab-strip.is-vertical')),
          shortcuts: document.querySelectorAll('.sc-link').length,
          widgets: document.querySelectorAll('.sc-card').length
        })`
      )
    );
    if (!startInfo.page) throw new Error('起始页没有打开');
    if (!startInfo.vertical) throw new Error('垂直标签栏未默认开启');
    if (startInfo.shortcuts < 2) throw new Error(`快捷入口不足：${startInfo.shortcuts}`);

    // 自定义快捷方式：新增一条，再右键删掉
    const added = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          document.querySelector('.sc-add-link')?.click();
          await new Promise((r) => setTimeout(r, 120));
          const inputs = document.querySelectorAll('.sc-modal input');
          const setValue = (el, value) => {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(el, value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
          };
          setValue(inputs[0], '冒烟站点');
          setValue(inputs[1], 'https://example.com/smoke');
          setValue(inputs[2], '冒烟分组');
          await new Promise((r) => setTimeout(r, 80));
          document.querySelector('.sc-modal')?.dispatchEvent(
            new Event('submit', { bubbles: true, cancelable: true })
          );
          await new Promise((r) => setTimeout(r, 500));
          const snapshot = await window.bsub.getSettings();
          return JSON.stringify({
            saved: snapshot.data.settings.general.startShortcuts,
            tiles: document.querySelectorAll('.sc-link').length
          });
        })()`
      )
    );
    if (!added.saved.some((item) => item.label === '冒烟站点' && item.group === '冒烟分组')) {
      throw new Error('新增快捷方式没有写进设置');
    }
    const removed = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          const link = [...document.querySelectorAll('.sc-link')].find((el) =>
            el.title.includes('example.com/smoke')
          );
          const wrap = link?.closest('.sc-link-wrap');
          wrap?.querySelector('button[title="删除"]')?.click();
          await new Promise((r) => setTimeout(r, 150));
          document.querySelector('.confirm-actions .danger')?.click();
          await new Promise((r) => setTimeout(r, 400));
          const snapshot = await window.bsub.getSettings();
          return JSON.stringify(snapshot.data.settings.general.startShortcuts);
        })()`
      )
    );
    if (removed.some((item) => item.label === '冒烟站点')) {
      throw new Error('删除快捷方式没有生效');
    }
    await evaluate(
      ws,
      `(() => {
        const input = document.querySelector('.start-search input');
        input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return 'ok';
      })()`
    );
    return `settings=${settingsInfo.width} vertical shortcuts=${startInfo.shortcuts} widgets=${startInfo.widgets}`;
  });

  // 13. 桌宠窗口：设置里启用后应出现独立窗口，并能按内容伸缩
  // 13. 框选截图：覆盖窗拖出区域后选「对话」，应回传裁剪图
  await step('框选截图', async () => {
    // 不 await：截图会一直挂起，直到覆盖窗回传结果。
    await evaluate(
      ws,
      `(() => {
        window.__shotResult = undefined;
        window.bsub.captureRegion().then((result) => {
          window.__shotResult = result
            ? { action: result.action, prefix: String(result.dataUrl).slice(0, 24), width: result.width, height: result.height }
            : null;
        }).catch((error) => { window.__shotResult = { error: String(error && error.message) }; });
        return 'started';
      })()`
    );

    const shotTarget = await waitForWindowTarget('shot');
    const shot = await connectTarget(shotTarget);
    await new Promise((resolve) => setTimeout(resolve, 500));

    const rootReady = await evaluate(shot, 'Boolean(document.querySelector(".shot-root"))');
    if (!rootReady) throw new Error('覆盖窗未渲染');

    await evaluate(
      shot,
      `(() => {
        const root = document.querySelector('.shot-root');
        root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 120, clientY: 120, button: 0 }));
        return 'down';
      })()`
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    await evaluate(
      shot,
      `(() => {
        const root = document.querySelector('.shot-root');
        root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 420, clientY: 300 }));
        return 'move';
      })()`
    );
    await new Promise((resolve) => setTimeout(resolve, 150));
    await evaluate(
      shot,
      `(() => {
        const root = document.querySelector('.shot-root');
        root.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 420, clientY: 300, button: 0 }));
        return 'up';
      })()`
    );
    await new Promise((resolve) => setTimeout(resolve, 200));

    const toolbar = await evaluate(
      shot,
      `JSON.stringify(Array.from(document.querySelectorAll('.shot-toolbar button')).map((b) => b.textContent))`
    );
    const buttons = JSON.parse(toolbar || '[]');
    if (!buttons.includes('识别图片') || !buttons.includes('对话') || !buttons.includes('提取文字')) {
      throw new Error(`动作条异常：${toolbar}`);
    }

    await evaluate(
      shot,
      `(() => {
        const target = Array.from(document.querySelectorAll('.shot-toolbar button')).find((b) => b.textContent === '对话');
        if (!target) return 'missing';
        target.click();
        return 'clicked';
      })()`
    );

    const deadline = Date.now() + 8000;
    let result = null;
    while (Date.now() < deadline) {
      result = JSON.parse((await evaluate(ws, 'JSON.stringify(window.__shotResult ?? null)')) || 'null');
      if (result) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    shot.close();

    if (!result) throw new Error('框选截图没有回传结果');
    if (result.error) throw new Error(`框选失败：${result.error}`);
    if (result.action !== 'chat') throw new Error(`动作异常：${result.action}`);
    if (!String(result.prefix).startsWith('data:image/jpeg;base64,')) {
      throw new Error(`裁剪图异常：${result.prefix}`);
    }
    return `${result.width}x${result.height} ${result.action}`;
  });

  await step('设置页的起始页按钮', async () => {
    await evaluate(
      ws,
      `(async () => {
        document.querySelector('.settings-entry')?.click();
        return 'ok';
      })()`
    );
    const settingsTarget = await waitForWindowTarget('settings');
    const settingsWs = await connectTarget(settingsTarget);
    const opened = JSON.parse(
      await evaluate(
        settingsWs,
        `(async () => {
          for (let index = 0; index < 25; index += 1) {
            await new Promise((r) => setTimeout(r, 100));
            if (document.querySelector('.settings-page')) break;
          }
          return JSON.stringify({
            standalone: Boolean(document.querySelector('.settings-page.is-standalone'))
          });
        })()`
      )
    );
    if (!opened.standalone) throw new Error('设置页没有在独立窗口中打开');
    const result = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          document.querySelector('button[title="主页"]')?.click();
          await new Promise((r) => setTimeout(r, 450));
          const info = {
            start: Boolean(document.querySelector('.start-page, .start-clean')),
            settings: Boolean(document.querySelector('.settings-page'))
          };
          const input = document.querySelector('.sc-search-input');
          input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return JSON.stringify(info);
        })()`
      )
    );
    if (!result.start || result.settings) {
      throw new Error(`主页按钮没有切到起始页：${JSON.stringify(result)}`);
    }
    await evaluate(settingsWs, `(() => { window.bsub.closeSettingsWindow?.(); return 'ok'; })()`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    try {
      settingsWs.close();
    } catch {
      // 忽略
    }
    return 'standalone settings window + start page in main';
  });

  await step('关闭确认弹窗', async () => {
    const opened = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          await window.bsub.requestClose();
          await new Promise((r) => setTimeout(r, 600));
          return JSON.stringify({
            card: Boolean(document.querySelector('.close-card')),
            tray: Boolean(
              [...document.querySelectorAll('.close-action')].find((el) =>
                el.textContent.includes('最小化到托盘')
              )
            )
          });
        })()`
      )
    );
    if (!opened.card || !opened.tray) throw new Error('没有出现应用内关闭弹窗');
    const repeated = JSON.parse(
      await evaluate(
        ws,
        `(async () => {
          await window.bsub.requestClose();
          await new Promise((r) => setTimeout(r, 400));
          return JSON.stringify({ card: Boolean(document.querySelector('.close-card')), alive: 1 + 1 });
        })()`
      )
    );
    if (!repeated.card || repeated.alive !== 2) {
      throw new Error('重复关闭时窗口/弹窗状态异常');
    }
    await evaluate(
      ws,
      `(async () => {
        const cancel = document.querySelector('.close-card-foot .mini-btn');
        cancel?.click();
        await new Promise((r) => setTimeout(r, 300));
        return 'ok';
      })()`
    );
    if ((await evaluate(ws, '1 + 1')) !== 2) throw new Error('取消后窗口不应关闭');
    return 'custom dialog + cancel';
  });

  ws.close();
  console.log(`SMOKE OK title=流光 version=${pkg.version} tabs=${state.tabCount}`);
  console.log(`E2E OK ${passed.length}/${passed.length} ${passed.join(' / ')}`);
  stop();
  process.exit(0);
} catch (error) {
  console.error(`SMOKE FAIL [${current || '启动'}] ${error?.message || error}`);
  stop();
  process.exit(1);
}
