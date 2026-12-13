import { describe, expect, it } from 'vitest';
import { parseAgendaQuickAdd } from './agendaParse';

const now = new Date(2026, 11, 13, 10, 0).getTime();

describe('parseAgendaQuickAdd', () => {
  it('时间段 → 任务，并保留标题', () => {
    const parsed = parseAgendaQuickAdd('明天 9:00-10:00 写周报', now);
    expect(parsed).toMatchObject({
      kind: 'task',
      title: '写周报',
      startAt: new Date(2026, 11, 14, 9, 0).getTime(),
      endAt: new Date(2026, 11, 14, 10, 0).getTime()
    });
  });

  it('支持中文时间写法、标签与分组', () => {
    const parsed = parseAgendaQuickAdd('今天 14:30 到 15:30 开会 #工作 #重要 @项目', now);
    expect(parsed).toMatchObject({
      kind: 'task',
      title: '开会',
      group: '项目',
      tags: ['工作', '重要'],
      startAt: new Date(2026, 11, 13, 14, 30).getTime(),
      endAt: new Date(2026, 11, 13, 15, 30).getTime()
    });
  });

  it('N 分钟后 → 倒计时', () => {
    const parsed = parseAgendaQuickAdd('25分钟后 泡茶', now);
    expect(parsed).toMatchObject({
      kind: 'countdown',
      title: '泡茶',
      endAt: now + 25 * 60_000
    });
  });

  it('只有时间点 → 倒计时；带重复 → 重复任务', () => {
    expect(parseAgendaQuickAdd('明天 9:00 开会', now)).toMatchObject({
      kind: 'countdown',
      title: '开会',
      endAt: new Date(2026, 11, 14, 9, 0).getTime()
    });
    expect(parseAgendaQuickAdd('每天 9:00 喝水', now)).toMatchObject({
      kind: 'task',
      title: '喝水',
      repeat: 'daily',
      startAt: new Date(2026, 11, 14, 9, 0).getTime(),
      endAt: new Date(2026, 11, 14, 9, 30).getTime()
    });
  });

  it('工作日与日期写法', () => {
    const parsed = parseAgendaQuickAdd('工作日 9:00-10:00 站会', now);
    expect(parsed).toMatchObject({ kind: 'task', repeat: 'weekdays', title: '站会' });
    const dated = parseAgendaQuickAdd('12月20日 14:00-16:00 写总结', now);
    expect(dated).toMatchObject({
      kind: 'task',
      startAt: new Date(2026, 11, 20, 14, 0).getTime(),
      endAt: new Date(2026, 11, 20, 16, 0).getTime()
    });
  });

  it('每月与每 N 天 / 周', () => {
    expect(parseAgendaQuickAdd('每月 9:00 对账', now)).toMatchObject({
      kind: 'task',
      repeat: 'monthly',
      title: '对账'
    });
    expect(parseAgendaQuickAdd('每 2 天 9:00 浇花', now)).toMatchObject({
      kind: 'task',
      repeat: 'interval',
      repeatInterval: 2,
      repeatUnit: 'day',
      title: '浇花'
    });
    expect(parseAgendaQuickAdd('每 3 周 周一 9:00-10:00 复盘', now)).toMatchObject({
      repeat: 'interval',
      repeatInterval: 3,
      repeatUnit: 'week'
    });
  });

  it('没有时间时返回 null', () => {
    expect(parseAgendaQuickAdd('整理一下桌面', now)).toBeNull();
  });
});
