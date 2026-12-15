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
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: () => Buffer.from(''),
    decryptString: () => ''
  }
}));

import { loadSettings, platformForTask, saveSettings, settingsSnapshot, stripSecrets } from './settings';

describe('任务槽位 / 用量设置', () => {
  beforeAll(() => {
    state.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shizi-settings-tasks-'));
  });

  afterAll(() => {
    fs.rmSync(state.dir, { recursive: true, force: true });
  });

  it('按任务覆盖模型并持久化', () => {
    const settings = loadSettings();
    const active = settings.ai.platforms.find((item) => item.id === settings.ai.activeId)!;
    const other = settings.ai.platforms.find((item) => item.id !== settings.ai.activeId)!;
    settings.ai.taskModels = {
      summary: { platformId: other.id, model: 'custom-model' }
    };
    saveSettings(settings);

    const loaded = loadSettings();
    expect(loaded.ai.taskModels.summary).toEqual({
      platformId: other.id,
      model: 'custom-model'
    });
    const resolved = platformForTask('summary', loaded);
    expect(resolved.id).toBe(other.id);
    expect(resolved.model).toBe('custom-model');
    const chat = platformForTask('chat', loaded);
    expect(chat.id).toBe(active.id);
    expect(chat.model).toBe(active.model);
  });

  it('只覆盖模型名时沿用当前平台的地址与 Key', () => {
    const settings = loadSettings();
    const active = settings.ai.platforms.find((item) => item.id === settings.ai.activeId)!;
    settings.ai.taskModels = { translate: { platformId: '', model: 'cheap-model' } };
    const resolved = platformForTask('translate', settings);
    expect(resolved.id).toBe(active.id);
    expect(resolved.baseUrl).toBe(active.baseUrl);
    expect(resolved.model).toBe('cheap-model');
  });

  it('指向不存在平台的槽位会被丢弃', () => {
    const settings = loadSettings();
    settings.ai.taskModels = {
      chat: { platformId: 'not-exist', model: 'x' },
      verify: { platformId: 'deepseek', model: 'deepseek-chat' }
    };
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.ai.taskModels.chat).toBeUndefined();
    expect(loaded.ai.taskModels.verify?.model).toBe('deepseek-chat');
  });

  it('文字识别任务槽位可单独选视觉模型', () => {
    const settings = loadSettings();
    settings.ai.taskModels = {
      ocr: { platformId: 'deepseek', model: 'vision-model' }
    };
    saveSettings(settings);
    const loaded = loadSettings();
    const resolved = platformForTask('ocr', loaded);
    expect(resolved.id).toBe('deepseek');
    expect(resolved.model).toBe('vision-model');
  });

  it('OCR 引擎接受 ai，图片设置可持久化且导出清空 Key', () => {
    const settings = loadSettings();
    settings.ocr.engine = 'ai';
    settings.image = {
      ...settings.image,
      enabled: true,
      provider: 'a1111',
      baseUrl: 'http://127.0.0.1:7860',
      apiKey: 'image-secret',
      size: '768x768',
      steps: 12
    };
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.ocr.engine).toBe('ai');
    expect(loaded.image.provider).toBe('a1111');
    expect(loaded.image.size).toBe('768x768');
    expect(stripSecrets(loaded).image.apiKey).toBe('');
    expect(settingsSnapshot().settings.image.apiKey).toContain('••••');
  });

  it('多 Key 持久化，导出时清空', () => {
    const settings = loadSettings();
    const platform = settings.ai.platforms.find((item) => item.id === 'deepseek')!;
    platform.apiKey = 'main-key';
    platform.extraKeys = ['k2', 'k3'];
    saveSettings(settings);

    const loaded = loadSettings();
    const saved = loaded.ai.platforms.find((item) => item.id === 'deepseek')!;
    expect(saved.apiKey).toBe('main-key');
    expect(saved.extraKeys).toEqual(['k2', 'k3']);
    expect(stripSecrets(loaded).ai.platforms.find((item) => item.id === 'deepseek')!.extraKeys).toEqual(
      []
    );
  });

  it('用量价格做范围校验', () => {
    const settings = loadSettings();
    settings.usage.prices = {
      'deepseek-chat': { input: 3, output: 12 },
      bad: { input: -5, output: Number.NaN }
    };
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.usage.prices['deepseek-chat']).toEqual({ input: 3, output: 12 });
    expect(loaded.usage.prices.bad).toBeUndefined();
    expect(loaded.usage.enabled).toBe(true);
  });

  it('关闭用量记录会保存', () => {
    const settings = loadSettings();
    settings.usage.enabled = false;
    saveSettings(settings);
    expect(loadSettings().usage.enabled).toBe(false);
    settings.usage.enabled = true;
    saveSettings(settings);
  });

  it('全局听写设置保存', () => {
    const settings = loadSettings();
    settings.general.dictation = {
      enabled: true,
      accelerator: 'Control+Shift+Space',
      autoPaste: false
    };
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.general.dictation).toEqual({
      enabled: true,
      accelerator: 'Control+Shift+Space',
      autoPaste: false
    });
    settings.general.dictation = { enabled: false, accelerator: 'Control+Alt+V', autoPaste: true };
    saveSettings(settings);
  });

  it('外观：主题色 / 密度 / 自定义 CSS', () => {
    const settings = loadSettings();
    settings.general.accentColor = '#123abc';
    settings.general.density = 'compact';
    settings.general.customCss = '.x { color: red; }';
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.general.accentColor).toBe('#123abc');
    expect(loaded.general.density).toBe('compact');
    expect(loaded.general.customCss).toContain('color: red');

    settings.general.accentColor = 'not-a-color';
    settings.general.density = 'comfortable';
    settings.general.customCss = '';
    saveSettings(settings);
    const fallback = loadSettings();
    expect(fallback.general.accentColor).toBe('#4f5bff');
    expect(fallback.general.customCss).toBe('');
  });

  it('外观：旧默认海盐蓝与暖纸青绿迁移到流光默认', () => {
    const settings = loadSettings();
    settings.general.accentColor = '#4f6f8f';
    settings.general.colorScheme = 'custom';
    saveSettings(settings);
    expect(loadSettings().general.accentColor).toBe('#4f5bff');
    settings.general.accentColor = '#22637a';
    saveSettings(settings);
    expect(loadSettings().general.accentColor).toBe('#4f5bff');
  });

  it('删除中间的额外 Key 不会串位', () => {
    const settings = loadSettings();
    const platform = settings.ai.platforms.find((item) => item.id === 'deepseek')!;
    platform.apiKey = 'main-key';
    platform.extraKeys = ['key-one', 'key-two', 'key-three'];
    saveSettings(settings);

    const snapshot = settingsSnapshot();
    const masked = snapshot.settings.ai.platforms.find((item) => item.id === 'deepseek')!;
    expect(masked.extraKeys?.[0]).toContain('•');
    masked.extraKeys = (masked.extraKeys || []).filter((_, index) => index !== 0);
    saveSettings(snapshot.settings);

    const loaded = loadSettings().ai.platforms.find((item) => item.id === 'deepseek')!;
    expect(loaded.extraKeys).toEqual(['key-two', 'key-three']);
    expect(loaded.apiKey).toBe('main-key');
  });

  it('助手档案保存与校验', () => {
    const settings = loadSettings();
    settings.ai.profiles = [
      {
        id: 'p1',
        name: '字幕助教',
        icon: '📚',
        description: '只依据字幕',
        prompt: '先给结论再列依据',
        platformId: 'deepseek',
        model: 'deepseek-reasoner',
        skillIds: ['skill_deep_summary'],
        toolMode: 'custom',
        toolIds: ['srv__search'],
        web: true,
        temperature: 0.2,
        maxTokens: 4000
      }
    ];
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.ai.profiles[0]).toMatchObject({
      name: '字幕助教',
      toolMode: 'custom',
      web: true,
      temperature: 0.2,
      maxTokens: 4000
    });

    settings.ai.profiles = [];
    saveSettings(settings);
  });

  it('轮盘设置保存并补足 8 个扇区', () => {
    const settings = loadSettings();
    settings.general.radial = {
      enabled: true,
      hotkey: 'Control+Alt+R',
      sectors: ['summary', 'chat']
    };
    saveSettings(settings);
    const saved = loadSettings().general.radial;
    expect(saved.enabled).toBe(true);
    expect(saved.sectors).toHaveLength(8);
    expect(saved.sectors[0]).toBe('summary');
    expect(saved.sectors[7]).toBe('none');
    settings.general.radial = {
      enabled: false,
      hotkey: 'Control+Alt+R',
      sectors: ['summary', 'chat', 'newChat', 'library', 'settings', 'start', 'find', 'reader']
    };
    saveSettings(settings);
  });

  it('下载默认选项保存', () => {
    const settings = loadSettings();
    settings.general.download = {
      quality: '1080',
      audioOnly: true,
      audioFormat: 'mp3',
      cover: true,
      subtitles: true,
      metadata: true,
      template: 'uploader-title',
      folderPerList: false,
      dir: ''
    };
    saveSettings(settings);
    expect(loadSettings().general.download).toEqual({
      quality: '1080',
      audioOnly: true,
      audioFormat: 'mp3',
      cover: true,
      subtitles: true,
      metadata: true,
      template: 'uploader-title',
      folderPerList: false,
      dir: ''
    });
    settings.general.download = {
      quality: 'best',
      audioOnly: false,
      audioFormat: 'm4a',
      cover: false,
      subtitles: false,
      metadata: false,
      template: 'title-id',
      folderPerList: true,
      dir: ''
    };
    saveSettings(settings);
  });

  it('URL 获取服务商与模型内置联网保存', () => {
    const settings = loadSettings();
    settings.search.fetchPlatforms = [
      { id: 'direct', name: '内置抓取（免 Key）', kind: 'direct', baseUrl: '', apiKey: '' },
      { id: 'jina', name: 'Jina Reader', kind: 'jina', baseUrl: 'https://r.jina.ai', apiKey: '' }
    ];
    settings.search.fetchActiveId = 'jina';
    settings.search.preferModelWeb = true;
    saveSettings(settings);

    const loaded = loadSettings().search;
    expect(loaded.fetchActiveId).toBe('jina');
    expect(loaded.fetchPlatforms?.map((item) => item.kind)).toEqual(['direct', 'jina']);
    expect(loaded.preferModelWeb).toBe(true);

    settings.search.fetchActiveId = 'direct';
    settings.search.preferModelWeb = false;
    saveSettings(settings);
  });

  it('默认模型可跨服务商保存并用于对话', () => {
    const settings = loadSettings();
    const platform = settings.ai.platforms[0];
    settings.ai.activeId = platform.id;
    settings.ai.defaultModel = { platformId: platform.id, model: 'my-default-model' };
    platform.model = 'my-default-model';
    saveSettings(settings);

    const loaded = loadSettings();
    expect(loaded.ai.defaultModel).toEqual({
      platformId: platform.id,
      model: 'my-default-model'
    });
    expect(platformForTask('chat', loaded).model).toBe('my-default-model');

    platform.model = settings.ai.platforms[0].model;
    loaded.ai.defaultModel = { platformId: platform.id, model: platform.model };
    saveSettings(loaded);
  });

  it('快捷方式缺协议时自动补 https，不再被过滤', () => {
    const settings = loadSettings();
    settings.general.startShortcuts = [
      { id: 'x', label: '示例', url: 'example.com', group: '常用' }
    ];
    saveSettings(settings);
    expect(loadSettings().general.startShortcuts[0]?.url).toBe('https://example.com');
    settings.general.startShortcuts = [];
    saveSettings(settings);
  });

  it('旧版「精简」提示词的 300 字限制会自动升级', () => {
    const settings = loadSettings();
    const brief = settings.prompt.templates.find((template) => template.id === 'brief');
    if (brief) {
      brief.text =
        '用 Markdown 输出简洁总结，最多 5 条要点，总字数控制在 300 字以内。只依据字幕，不要编造；不确定的地方标注「不确定」。';
      saveSettings(settings);
      const reloaded = loadSettings();
      expect(reloaded.prompt.templates.find((item) => item.id === 'brief')?.text).not.toContain(
        '300 字'
      );
    }
  });

  it('模型能力覆盖保存', () => {
    const settings = loadSettings();
    settings.ai.capabilities = { 'p1::gpt-4o': { vision: false, audio: true } };
    saveSettings(settings);
    expect(loadSettings().ai.capabilities['p1::gpt-4o']).toEqual({
      vision: false,
      audio: true
    });
    settings.ai.capabilities = {};
    saveSettings(settings);
  });

  it('知识库设置保存', () => {
    const settings = loadSettings();
    settings.knowledge = {
      enabled: true,
      provider: 'platform',
      platformId: 'deepseek',
      model: 'bge-m3'
    };
    saveSettings(settings);
    expect(loadSettings().knowledge).toEqual({
      enabled: true,
      provider: 'platform',
      platformId: 'deepseek',
      model: 'bge-m3'
    });
    settings.knowledge = {
      enabled: false,
      provider: 'platform',
      platformId: '',
      model: 'text-embedding-3-small'
    };
    saveSettings(settings);
  });

  it('侧栏网页默认预置，保存后按 url 规范化', () => {
    const settings = loadSettings();
    expect(settings.general.sidebarPages.map((page) => page.id)).toEqual([
      'deepseek',
      'doubao',
      'kimi',
      'qwen',
      'zhipu',
      'yuanbao',
      'yiyan',
      'xinghuo',
      'hailuo',
      'chatgpt'
    ]);
    settings.general.sidebarPages = [
      { id: 'custom', title: '', url: 'https://example.com/a' },
      { id: 'bad', title: 'bad', url: 'javascript:alert(1)' }
    ];
    saveSettings(settings);
    const loaded = loadSettings();
    expect(loaded.general.sidebarPages).toEqual([
      { id: 'custom', title: 'example.com', url: 'https://example.com/a' }
    ]);
    settings.general.sidebarPages = [];
    saveSettings(settings);
    expect(loadSettings().general.sidebarPages).toEqual([]);
  });

  it('MCP 审批模式保存', () => {
    const settings = loadSettings();
    settings.mcp.approvalMode = 'all';
    saveSettings(settings);
    expect(loadSettings().mcp.approvalMode).toBe('all');
    settings.mcp.approvalMode = 'write';
    saveSettings(settings);
  });

  it('朗读设置与 TTS Key 持久化，导出时清空', () => {
    const settings = loadSettings();
    settings.tts.engine = 'openai';
    settings.tts.rate = 1.5;
    settings.tts.autoRead.chat = true;
    settings.tts.openai.apiKey = 'tts-key';
    saveSettings(settings);

    const loaded = loadSettings();
    expect(loaded.tts.engine).toBe('openai');
    expect(loaded.tts.rate).toBe(1.5);
    expect(loaded.tts.autoRead.chat).toBe(true);
    expect(loaded.tts.openai.apiKey).toBe('tts-key');
    expect(stripSecrets(loaded).tts.openai.apiKey).toBe('');

    settings.tts.engine = 'edge';
    settings.tts.rate = 1;
    settings.tts.autoRead.chat = false;
    settings.tts.openai.apiKey = '';
    saveSettings(settings);
  });
});