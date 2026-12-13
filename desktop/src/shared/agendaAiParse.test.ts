import { describe, expect, it } from 'vitest';
import { parseAgendaAiJson } from './agendaAiParse';

const now = new Date(2026, 11, 13, 20, 0).getTime();

describe('parseAgendaAiJson', () => {
  it('解析带 Markdown 围栏的任务 JSON', () => {
    const parsed = parseAgendaAiJson(
      '```json\n{"kind":"task","title":"写周报","startAt":"2026-12-14T09:00","endAt":"2026-12-14T10:00","repeat":"weekly","repeatMode":"complete","group":"工作","tags":["#重要"]}\n```',
      now
    );
    expect(parsed).toMatchObject({
      kind: 'task',
      title: '写周报',
      startAt: new Date(2026, 11, 14, 9, 0).getTime(),
      endAt: new Date(2026, 11, 14, 10, 0).getTime(),
      repeat: 'weekly',
      group: '工作',
      tags: ['重要']
    });
  });

  it('倒计时与自定义间隔', () => {
    const parsed = parseAgendaAiJson(
      JSON.stringify({
        kind: 'task',
        title: '复盘',
        startAt: '2026-12-14T09:00',
        endAt: '2026-12-14T09:30',
        repeat: 'interval',
        repeatInterval: 2,
        repeatUnit: 'week'
      }),
      now
    );
    expect(parsed).toMatchObject({ repeat: 'interval', repeatInterval: 2, repeatUnit: 'week' });
  });

  it('拒绝没有未来时间的输出', () => {
    expect(parseAgendaAiJson('{"kind":"task","title":"","endAt":null}', now)).toBeNull();
    expect(
      parseAgendaAiJson('{"kind":"countdown","title":"过去","endAt":"2020-01-01T09:00"}', now)
    ).toBeNull();
  });
});
