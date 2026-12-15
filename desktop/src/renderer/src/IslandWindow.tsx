import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, ChevronDown, ChevronUp, Flame, Timer } from 'lucide-react';
import type { AgendaItem, FocusState } from '../../shared/types';
import { formatClock, formatRemaining, formatSpan } from '../../shared/agenda';
import './island.css';

type OpenKind = 'task' | 'countdown' | 'focus';

function dateLabel(now: number): string {
  const date = new Date(now);
  const week = ['日', '一', '二', '三', '四', '五', '六'][date.getDay()];
  return `${date.getMonth() + 1}月${date.getDate()}日 周${week}`;
}

function clockLabel(now: number): string {
  const date = new Date(now);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function focusRemaining(focus: FocusState | null, now: number): number {
  if (!focus || !focus.running) return 0;
  return Math.max(0, focus.startedAt ? focus.remainingMs - (now - focus.startedAt) : focus.remainingMs);
}

/**
 * 随身「灵动岛」：一个独立的置顶透明小窗，悬在随身窗口上方，不占随身窗口内部布局。
 * 折叠显示时间 / 日期 / 最近倒计时；点击展开显示倒计时列表、专注和当前/接下来任务。
 */
export function IslandWindow() {
  const [now, setNow] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<AgendaItem[]>([]);
  const [focus, setFocus] = useState<FocusState | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [agenda, focusState] = await Promise.all([window.bsub.agendaList?.(), window.bsub.focusState?.()]);
        if (!alive) return;
        if (agenda?.ok) setItems(agenda.data);
        if (focusState?.ok) setFocus(focusState.data);
      } catch {
        // 读取失败时保留上一份快照，不影响时间显示。
      }
    };
    void load();
    const poll = window.setInterval(() => void load(), 2000);
    return () => {
      alive = false;
      window.clearInterval(poll);
    };
  }, []);

  const activeCountdowns = useMemo(
    () => items.filter((item) => item.kind === 'countdown' && !item.done).sort((left, right) => left.endAt - right.endAt),
    [items]
  );
  const openTasks = useMemo(() => items.filter((item) => item.kind === 'task' && !item.done), [items]);
  const activeTask = useMemo(
    () => openTasks.filter((item) => item.startAt !== null && item.startAt <= now && item.endAt > now).sort((left, right) => left.endAt - right.endAt)[0],
    [openTasks, now]
  );
  const nextTask = useMemo(
    () => openTasks.filter((item) => item.startAt !== null && item.startAt > now).sort((left, right) => (left.startAt || 0) - (right.startAt || 0))[0],
    [openTasks, now]
  );
  const runningFocus = Boolean(focus?.running);
  const nearest = activeCountdowns[0];

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    void window.bsub.islandSetExpanded?.(next);
  };
  const open = (kind: OpenKind) => {
    setExpanded(false);
    void window.bsub.islandOpenView?.(kind);
  };

  return (
    <div className="island-root">
      <div className={'island-shell' + (expanded ? ' is-expanded' : '')}>
        <button
          type="button"
          className="island-pill"
          title={expanded ? '收起灵动岛' : '点击展开时间与倒计时'}
          aria-expanded={expanded}
          onClick={toggle}
        >
          <span className="island-dot" aria-hidden />
          <span className="island-time">{clockLabel(now)}</span>
          <span className="island-date">{dateLabel(now)}</span>
          <span className="island-divider" aria-hidden />
          {nearest ? (
            <span className="island-countdown" title={`${nearest.title || '倒计时'} · ${nearest.endAt <= now ? '已到点' : '还有 ' + formatSpan(nearest.endAt - now)}`}>
              <Timer size={12} />
              <span className="island-countdown-title">{nearest.title || '倒计时'}</span>
              <strong>{nearest.endAt <= now ? '到点' : formatRemaining(nearest.endAt - now)}</strong>
            </span>
          ) : (
            <span className="island-idle">暂无倒计时</span>
          )}
          {expanded ? <ChevronUp size={14} className="island-chevron" /> : <ChevronDown size={14} className="island-chevron" />}
        </button>

        {expanded ? (
          <div className="island-panel">
            <div className="island-hero">
              <span className="island-hero-time">{clockLabel(now)}</span>
              <span className="island-hero-date">{dateLabel(now)}</span>
            </div>

            <section className="island-section">
              <div className="island-section-title"><span>倒计时</span><span>{activeCountdowns.length || ''}</span></div>
              {activeCountdowns.length ? activeCountdowns.slice(0, 4).map((item) => {
                const remaining = item.endAt - now;
                return (
                  <button key={item.id} type="button" className="island-item is-countdown" onClick={() => open('countdown')}>
                    <span className="island-item-icon"><Timer size={13} /></span>
                    <span className="island-item-main">
                      <span className="island-item-title">{item.title || '倒计时'}</span>
                      <span className="island-item-sub">目标 {formatClock(item.endAt, now)}</span>
                    </span>
                    <span className="island-item-value">{remaining <= 0 ? '到点' : formatRemaining(remaining)}</span>
                  </button>
                );
              }) : <div className="island-empty">还没有进行中的倒计时</div>}
            </section>

            {runningFocus ? (
              <section className="island-section">
                <div className="island-section-title"><span>专注</span></div>
                <button type="button" className="island-item is-focus" onClick={() => open('focus')}>
                  <span className="island-item-icon"><Flame size={13} /></span>
                  <span className="island-item-main">
                    <span className="island-item-title">专注进行中</span>
                    <span className="island-item-sub">点击查看专注面板</span>
                  </span>
                  <span className="island-item-value">{formatRemaining(focusRemaining(focus, now))}</span>
                </button>
              </section>
            ) : null}

            <section className="island-section">
              <div className="island-section-title"><span>任务</span></div>
              {activeTask ? (
                <button type="button" className="island-item is-task" onClick={() => open('task')}>
                  <span className="island-item-icon"><CalendarClock size={13} /></span>
                  <span className="island-item-main">
                    <span className="island-item-title">{activeTask.title || '任务'}</span>
                    <span className="island-item-sub">进行中 · {formatClock(activeTask.endAt, now)} 结束</span>
                  </span>
                  <span className="island-item-value">还剩 {formatSpan(activeTask.endAt - now)}</span>
                </button>
              ) : null}
              {nextTask && nextTask.startAt ? (
                <button type="button" className="island-item is-task" onClick={() => open('task')}>
                  <span className="island-item-icon"><CalendarClock size={13} /></span>
                  <span className="island-item-main">
                    <span className="island-item-title">{nextTask.title || '任务'}</span>
                    <span className="island-item-sub">接下来 · {formatClock(nextTask.startAt, now)} 开始（{formatSpan(nextTask.startAt - now)}后）</span>
                  </span>
                  <span className="island-item-value">{formatClock(nextTask.startAt, now)}</span>
                </button>
              ) : null}
              {!activeTask && !nextTask ? <div className="island-empty">暂无待办任务</div> : null}
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
