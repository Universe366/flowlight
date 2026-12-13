import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ chatOnce: vi.fn() }));

vi.mock('./aiClient', () => ({ chatOnce: mocks.chatOnce }));
vi.mock('./settings', () => ({
  loadSettings: () => ({}),
  platformForTask: () => ({ id: 'mock', name: 'Mock', kind: 'ollama', model: 'mock-model', baseUrl: 'http://127.0.0.1:11434' })
}));

import { parseAgendaWithAi } from './agendaAi';

describe('parseAgendaWithAi', () => {
  beforeEach(() => mocks.chatOnce.mockReset());

  it('把模型返回的 JSON 校验成任务输入', async () => {
    const now = new Date(2026, 11, 13, 20, 0).getTime();
    mocks.chatOnce.mockResolvedValue({
      text: '```json\n{"kind":"task","title":"写周报","startAt":"2026-12-14T09:00","endAt":"2026-12-14T10:00","repeat":"weekly"}\n```'
    });
    const parsed = await parseAgendaWithAi('下周一 9 点到 10 点写周报', now);
    expect(parsed).toMatchObject({
      kind: 'task',
      title: '写周报',
      repeat: 'weekly',
      startAt: new Date(2026, 11, 14, 9, 0).getTime()
    });
    expect(mocks.chatOnce).toHaveBeenCalledTimes(1);
  });

  it('模型返回不可用时给出可读错误', async () => {
    mocks.chatOnce.mockResolvedValue({ text: '我不明白' });
    await expect(parseAgendaWithAi('随便说点什么', Date.now())).rejects.toThrow('AI 没解析出可用时间');
  });
});
