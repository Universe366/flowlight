import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ dir: '' }));

vi.mock('electron', () => ({
  app: {
    getPath: () => state.dir,
    getName: () => 'shizi',
    getVersion: () => '0.0.0'
  }
}));

import {
  DEFAULT_PROMPT,
  LEGACY_DEFAULT_PROMPT,
  PREVIOUS_DEFAULT_PROMPT,
  isBuiltinSummaryFormatRules,
  loadSettings,
  saveSettings,
  setTabsLayout
} from './settings';

describe('设置的持久化字段', () => {
  beforeAll(() => {
    state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shizi-settings-'));
  });

  afterAll(() => {
    fs.rmSync(state.dir, { recursive: true, force: true });
  });

  it('液态玻璃默认开启，用户手动关闭后保留', () => {
    const initial = loadSettings();
    expect(initial.general.uiGlass).toBe(true);
    initial.general.uiGlass = false;
    saveSettings(initial);
    expect(loadSettings().general.uiGlass).toBe(false);
  });

  it('桌宠 / 搜索引擎保存后不会丢', () => {
    const settings = loadSettings();
    settings.general.petEnabled = true;
    settings.general.petX = 120;
    settings.general.petY = 80;
    settings.general.petSize = 140;
    settings.general.petOpacity = 0.7;
    settings.general.petSound = false;
    settings.general.petIdleTalk = false;
    settings.general.petAlwaysOnTop = false;
    settings.general.searchEngine = 'bing';
    settings.general.searchEngineCustom = 'https://s.example/?q={q}';
    saveSettings(settings);

    const reloaded = loadSettings();
    expect(reloaded.general.petEnabled).toBe(true);
    expect(reloaded.general.petX).toBe(120);
    expect(reloaded.general.petY).toBe(80);
    expect(reloaded.general.petSize).toBe(140);
    expect(reloaded.general.petOpacity).toBe(0.7);
    expect(reloaded.general.petSound).toBe(false);
    expect(reloaded.general.petIdleTalk).toBe(false);
    expect(reloaded.general.petAlwaysOnTop).toBe(false);
    expect(reloaded.general.searchEngine).toBe('bing');
    expect(reloaded.general.searchEngineCustom).toBe('https://s.example/?q={q}');
  });

  it('起始页默认不把 B 站热搜作为主内容，显式开启才保留', () => {
    const settings = loadSettings();
    expect(settings.general.startHotSearch).toBe(false);
    settings.general.startHotSearch = true;
    saveSettings(settings);
    expect(loadSettings().general.startHotSearch).toBe(true);
    settings.general.startHotSearch = false;
    saveSettings(settings);
  });

  it('对话联网读取篇数可配置', () => {
    const settings = loadSettings();
    expect(settings.search.chatReadPages).toBe(3);
    settings.search.chatReadPages = 6;
    saveSettings(settings);
    expect(loadSettings().search.chatReadPages).toBe(6);
    settings.search.chatReadPages = 3;
    saveSettings(settings);
  });

  it('联网默认使用 Exa MCP 搜索与 Jina 读取', () => {
    const settings = loadSettings();
    expect(settings.search.activeId).toBe('exa');
    expect(settings.search.fetchActiveId).toBe('jina');
    expect(
      settings.search.platforms.find((platform) => platform.id === 'exa')?.baseUrl
    ).toBe('https://mcp.exa.ai/mcp');
  });

  it('默认输出上限为 128000', () => {
    expect(loadSettings().ai.maxTokens).toBe(128000);
  });

  it('对话快捷指令有默认值并可持久化', () => {
    const settings = loadSettings();
    expect(settings.ai.chatPrompts.length).toBeGreaterThan(0);
    const original = settings.ai.chatPrompts;
    settings.ai.chatPrompts = [{ id: 'test', name: '测试指令', text: '你好' }];
    saveSettings(settings);
    expect(loadSettings().ai.chatPrompts).toEqual([
      { id: 'test', name: '测试指令', text: '你好' }
    ]);
    settings.ai.chatPrompts = original;
    saveSettings(settings);
  });

  it('非法搜索引擎回退必应，坐标非法归零', () => {
    const settings = loadSettings();
    settings.general.searchEngine = 'nonsense' as unknown as 'bilibili';
    settings.general.petX = Number.NaN;
    settings.general.petY = -1;
    saveSettings(settings);
    const reloaded = loadSettings();
    expect(reloaded.general.searchEngine).toBe('bing');
    expect(reloaded.general.petX).toBe(0);
    expect(reloaded.general.petY).toBe(-1);
  });

  it('垂直标签栏宽度夹在 140–320，折叠状态可单独持久化', () => {
    setTabsLayout({ width: 999, collapsed: true });
    let reloaded = loadSettings();
    expect(reloaded.general.verticalTabsWidth).toBe(320);
    expect(reloaded.general.verticalTabsCollapsed).toBe(true);

    setTabsLayout({ width: 100 });
    reloaded = loadSettings();
    expect(reloaded.general.verticalTabsWidth).toBe(140);
    expect(reloaded.general.verticalTabsCollapsed).toBe(true);
    expect(reloaded.general.verticalTabs).toBe(true);
  });

  it('本地 Whisper 平台的路径、类型和线程数保存后不丢', () => {
    const settings = loadSettings();
    settings.asr.platforms = [
      {
        id: 'local-whisper',
        name: '本地 Whisper',
        kind: 'local-whisper',
        baseUrl: '',
        apiKey: '',
        model: '',
        models: [],
        localExe: 'D:\\whisper\\whisper-cli.exe',
        localModel: 'D:\\whisper\\ggml-base.bin'
      }
    ];
    settings.asr.activeId = 'local-whisper';
    settings.asr.localThreads = 12;
    saveSettings(settings);

    const platform = loadSettings().asr.platforms[0];
    expect(platform.kind).toBe('local-whisper');
    expect(platform.localExe).toBe('D:\\whisper\\whisper-cli.exe');
    expect(platform.localModel).toBe('D:\\whisper\\ggml-base.bin');
    expect(loadSettings().asr.localThreads).toBe(12);
  });

  it('0.162.22 的默认格式规则快照升级到精简默认', () => {
    const legacy = [
      '【输出风格：做成一份信息密度高的图文笔记，不要平铺直叙的流水账】',
      '· 按内容自然分节，不要为了短而合并章节；长视频写长一些是正常的。',
      '· 唯一要避免的是**重复与灌水** —— 不要为了凑长度而复述同一件事。'
    ].join('\n');
    expect(isBuiltinSummaryFormatRules(legacy)).toBe(true);
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({ prompt: { summaryFormatRules: legacy } }),
      'utf8'
    );
    expect(loadSettings().prompt.summaryFormatRules).toBe('');
  });

  it('0.162.23 的默认（按时间线分节）同样视为未自定义', () => {
    const legacy = [
      '【输出风格：做成一份信息密度高的图文笔记，不要平铺直叙的流水账】',
      '· 按时间线自然分节（顺序见下方「顺序」要求），不要为了短而合并章节；长视频写长一些是正常的。',
      '· 唯一要避免的是**重复与灌水** —— 不要为了凑长度而复述同一件事。'
    ].join('\n');
    expect(isBuiltinSummaryFormatRules(legacy)).toBe(true);
  });

  it('旧的默认总结模板升级为新模板，自定义模板不动', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({
        prompt: {
          templates: [
            { id: 'default', name: '默认（视频整理）', text: LEGACY_DEFAULT_PROMPT },
            { id: 'custom', name: '自定义', text: '我的模板' }
          ],
          activeId: 'default'
        }
      }),
      'utf8'
    );
    const loaded = loadSettings();
    expect(loaded.prompt.templates.find((t) => t.id === 'default')?.text).toBe(DEFAULT_PROMPT);
    expect(DEFAULT_PROMPT.startsWith('按顺序完整梳理')).toBe(true);
    expect(loaded.prompt.templates.find((t) => t.id === 'custom')?.text).toBe('我的模板');
  });

  it('0.162.26–0.162.35 的默认模板升级为新默认', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({
        prompt: {
          templates: [{ id: 'default', name: '默认（视频整理）', text: PREVIOUS_DEFAULT_PROMPT }],
          activeId: 'default'
        }
      }),
      'utf8'
    );
    const loaded = loadSettings();
    expect(loaded.prompt.templates.find((t) => t.id === 'default')?.text).toBe(DEFAULT_PROMPT);
  });

  it('对话温度默认 1.0，保存后不丢', () => {
    const settings = loadSettings();
    expect(settings.ai.chatTemperature).toBe(1);
    settings.ai.chatTemperature = 1.2;
    saveSettings(settings);
    expect(loadSettings().ai.chatTemperature).toBe(1.2);
  });

  it('旧默认对话提示词升级为通用助手，自定义提示词保持不动', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({
        prompt: {
          chat:
            '你是一个严谨的中文视频助手。请只依据提供的字幕回答用户的问题。\n- 字幕里没有的信息，明确说「字幕里没有提到」，不要编造。\n- 回答用 Markdown，先给结论，再给依据。\n- 引用字幕时尽量带上 [mm:ss]。'
        }
      }),
      'utf8'
    );
    const upgraded = loadSettings();
    expect(upgraded.prompt.chat).toContain('通用 AI 助手');
    expect(upgraded.prompt.chat).not.toContain('只依据提供的字幕');

    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({ prompt: { chat: '我自己的助手提示词' } }),
      'utf8'
    );
    expect(loadSettings().prompt.chat).toBe('我自己的助手提示词');
  });

  it('旧配置一次性升级为自动联网', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({ search: { autoSearchOnChat: false, autoSearchAi: false } }),
      'utf8'
    );
    const upgraded = loadSettings();
    expect(upgraded.search.autoSearchOnChat).toBe(true);
    expect(upgraded.search.autoSearchAi).toBe(true);
    expect(upgraded.search.chatWebDefaultVersion).toBe(1);

    // 迁移后用户显式关掉，不应再被覆盖。
    const settings = loadSettings();
    settings.search.autoSearchOnChat = false;
    saveSettings(settings);
    expect(loadSettings().search.autoSearchOnChat).toBe(false);
  });

  it('旧默认侧栏/标签宽度一次性收窄，之后尊重用户拖动', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({ general: { sidebarWidth: 320, verticalTabsWidth: 220 } }),
      'utf8'
    );
    const upgraded = loadSettings();
    expect(upgraded.general.sidebarWidth).toBe(300);
    expect(upgraded.general.verticalTabsWidth).toBe(180);
    expect(upgraded.general.compactLayoutVersion).toBe(1);

    upgraded.general.sidebarWidth = 320;
    saveSettings(upgraded);
    expect(loadSettings().general.sidebarWidth).toBe(320);
  });

  it('旧检索证据量一次性升级，之后尊重用户值', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({ search: { maxResults: 5, chatReadPages: 2, snippetChars: 2000 } }),
      'utf8'
    );
    const upgraded = loadSettings();
    expect(upgraded.search.maxResults).toBe(8);
    expect(upgraded.search.chatReadPages).toBe(3);
    expect(upgraded.search.snippetChars).toBe(3000);

    upgraded.search.maxResults = 5;
    saveSettings(upgraded);
    expect(loadSettings().search.maxResults).toBe(5);
  });

  it('站点缩放只保留合法 host 与 0.5–3 的值', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({
        general: {
          siteZoom: {
            'bilibili.com': 1.25,
            'example.com': 9,
            bad: 'x',
            '': 1.1
          }
        }
      }),
      'utf8'
    );
    const settings = loadSettings();
    expect(settings.general.siteZoom).toEqual({ 'bilibili.com': 1.25 });
  });

  it('站点深色例外去重并规范化 host', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({
        general: { siteDarkDisabled: ['WWW.Bilibili.com', 'bilibili.com', '', 'example.com'] }
      }),
      'utf8'
    );
    const settings = loadSettings();
    expect(settings.general.siteDarkDisabled).toEqual(['bilibili.com', 'example.com']);
  });

  it('起始页显式文件夹去重并保留空文件夹', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({
        general: {
          startFolders: [
            { group: '学习', name: '视频' },
            { group: '学习', name: '视频' },
            { group: '', name: '空文件夹' },
            { name: '' }
          ]
        }
      }),
      'utf8'
    );
    const settings = loadSettings();
    expect(settings.general.startFolders).toEqual([
      { group: '学习', name: '视频' },
      { group: '', name: '空文件夹' }
    ]);
  });

  it('主窗口置顶状态保存后不会丢', () => {
    const settings = loadSettings();
    settings.general.alwaysOnTop = true;
    saveSettings(settings);
    expect(loadSettings().general.alwaysOnTop).toBe(true);

    const off = loadSettings();
    off.general.alwaysOnTop = false;
    saveSettings(off);
    expect(loadSettings().general.alwaysOnTop).toBe(false);
  });

  it('自定义的总结格式规则并入总结模板，不再单独保存', () => {
    fs.writeFileSync(
      path.join(state.dir, 'settings.json'),
      JSON.stringify({ prompt: { summaryFormatRules: '我的自定义格式规则' } }),
      'utf8'
    );
    const loaded = loadSettings();
    expect(loaded.prompt.summaryFormatRules).toBe('');
    const active = loaded.prompt.templates.find((t) => t.id === loaded.prompt.activeId)!;
    expect(active.text).toContain('我的自定义格式规则');
    expect(isBuiltinSummaryFormatRules('我的自定义格式规则')).toBe(false);
  });

  it('随身视图顺序与隐藏项会补齐、去重，且至少保留一个视图', () => {
    const settings = loadSettings();
    settings.general.companionViewOrder = ['tasks', 'chat', 'tasks', 'bad' as never];
    settings.general.companionHiddenViews = ['web', 'bad' as never];
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.general.companionViewOrder).toEqual([
      'tasks',
      'chat',
      'web',
      'memo',
      'whiteboard',
      'transfer',
      'toolbox'
    ]);
    expect(loaded.general.companionHiddenViews).toEqual(['web']);

    loaded.general.companionHiddenViews = ['chat', 'web', 'tasks', 'memo', 'whiteboard', 'transfer', 'toolbox'];
    saveSettings(loaded);
    expect(loadSettings().general.companionHiddenViews).toEqual([]);
  });
});
