import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, ChevronDown, ChevronUp, Flame, Pause, Play, Plus, Timer } from 'lucide-react';
import type { AgendaItem, FocusState } from '../../shared/types';
import { formatClock, formatRemaining, formatSpan } from '../../shared/agenda';
import './island.css';

type OpenKind = 'task' | 'countdown' | 'focus';

const AUTO_COLLAPSE_MS = 20000;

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
 * 随身「灵动岛」：一个独立的置顶透明小窗，悬在随身窗口附近，不占随身窗口内部布局。
 * 折叠显示时间 / 日期 / 最近倒计时；点击展开显示倒计时列表、专注和当前/接下来任务，
 * 并可直接 +5 分钟、暂停专注、勾选完成任务；展开 20 秒无操作自动收起，避免一直挡着桌面。
 */
export function IslandWindow() {
  const [now, setNow] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const [items, setItems] = useState<AgendaItem[]>([]);
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [busyId, setBusyId] = useState<string>('');
  const collapseTimer = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const reload = useCallback(async () => {
    try {
      const [agenda, focusState] = await Promise.all([window.bsub.agendaList?.(), window.bsub.focusState?.()]);
      if (agenda?.ok) setItems(agenda.data);
      if (focusState?.ok) setFocus(focusState.data);
    } catch {
      // 读取失败时保留上一份快照，不影响时间显示。
    }
  }, []);

  useEffect(() => {
    void reload();
    const poll = window.setInterval(() => void reload(), 2000);
    return () => window.clearInterval(poll);
  }, [reload]);

  const collapse = useCallback(() => {
    setExpanded(false);
    void window.bsub.islandSetExpanded?.(false);
  }, []);

  const resetAutoCollapse = useCallback(() => {
    if (collapseTimer.current !== null) window.clearTimeout(collapseTimer.current);
    collapseTimer.current = null;
    if (!expanded) return;
    collapseTimer.current = window.setTimeout(() => {
      collapseTimer.current = null;
      collapse();
    }, AUTO_COLLAPSE_MS);
  }, [expanded, collapse]);

  useEffect(() => {
    resetAutoCollapse();
    return () => {
      if (collapseTimer.current !== null) {
        window.clearTimeout(collapseTimer.current);
        collapseTimer.current = null;
      }
    };
  }, [expanded, resetAutoCollapse]);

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

  const snoozeCountdown = async (item: AgendaItem) => {
    if (busyId) return;
    setBusyId('snooze-' + item.id);
    await window.bsub.agendaUpdate?.(item.id, { endAt: item.endAt + 5 * 60 * 1000 });
    await reload();
    setBusyId('');
  };

  const completeItem = async (item: AgendaItem) => {
    if (busyId) return;
    setBusyId('done-' + item.id);
    await window.bsub.agendaUpdate?.(item.id, { done: true });
    await reload();
    setBusyId('');
  };

  const toggleFocus = async () => {
    if (busyId) return;
    setBusyId('focus');
    const result = focus?.running ? await window.bsub.focusPause?.() : await window.bsub.focusStart?.();
    if (result?.ok) setFocus(result.data);
    else await reload();
    setBusyId('');
  };

  return (
    <div className="island-root" onMouseEnter={resetAutoCollapse} onMouseMove={resetAutoCollapse}>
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
                  <div key={item.id} className="island-item-row">
                    <button type="button" className="island-item is-countdown" onClick={() => open('countdown')}>
                      <span className="island-item-icon"><Timer size={13} /></span>
                      <span className="island-item-main">
                        <span className="island-item-title">{item.title || '倒计时'}</span>
                        <span className="island-item-sub">目标 {formatClock(item.endAt, now)}</span>
                      </span>
                      <span className="island-item-value">{remaining <= 0 ? '到点' : formatRemaining(remaining)}</span>
                    </button>
                    <div className="island-item-actions">
                      <button
                        type="button"
                        title="延长 5 分钟"
                        aria-label="延长 5 分钟"
                        disabled={busyId === 'snooze-' + item.id}
                        onClick={() => void snoozeCountdown(item)}
                      >
                        <Plus size={11} />
                      </button>
                      <button
                        type="button"
                        title="标记完成"
                        aria-label="标记完成"
                        disabled={busyId === 'done-' + item.id}
                        onClick={() => void completeItem(item)}
                      >
                        <Check size={11} />
                      </button>
                    </div>
                  </div>
                );
              }) : <div className="island-empty">还没有进行中的倒计时</div>}
            </section>

            <section className="island-section">
              <div className="island-section-title"><span>专注</span></div>
              <div className="island-item-row">
                <button type="button" className="island-item is-focus" onClick={() => open('focus')}>
                  <span className="island-item-icon"><Flame size={13} /></span>
                  <span className="island-item-main">
                    <span className="island-item-title">{runningFocus ? '专注进行中' : '专注已暂停'}</span>
                    <span className="island-item-sub">{focus ? (runningFocus ? '点击查看专注面板' : '点击继续或查看专注面板') : '还没有开始专注'}</span>
                  </span>
                  <span className="island-item-value">{formatRemaining(focusRemaining(focus, now) || focus?.remainingMs || 0)}</span>
                </button>
                <div className="island-item-actions">
                  <button
                    type="button"
                    title={runningFocus ? '暂停专注' : '继续专注'}
                    aria-label={runningFocus ? '暂停专注' : '继续专注'}
                    disabled={busyId === 'focus'}
                    onClick={() => void toggleFocus()}
                  >
                    {runningFocus ? <Pause size={11} /> : <Play size={11} />}
                  </button>
                </div>
              </div>
            </section>

            <section className="island-section">
              <div className="island-section-title"><span>任务</span></div>
              {activeTask ? (
                <div className="island-item-row">
                  <button type="button" className="island-item is-task" onClick={() => open('task')}>
                    <span className="island-item-icon"><CalendarClock size={13} /></span>
                    <span className="island-item-main">
                      <span className="island-item-title">{activeTask.title || '任务'}</span>
                      <span className="island-item-sub">进行中 · {formatClock(activeTask.endAt, now)} 结束</span>
                    </span>
                    <span className="island-item-value">还剩 {formatSpan(activeTask.endAt - now)}</span>
                  </button>
                  <div className="island-item-actions">
                    <button
                      type="button"
                      title="标记完成"
                      aria-label="完成当前任务"
                      disabled={busyId === 'done-' + activeTask.id}
                      onClick={() => void completeItem(activeTask)}
                    >
                      <Check size={11} />
                    </button>
                  </div>
                </div>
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
