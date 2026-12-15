import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Flame, Timer } from 'lucide-react';
import type { AgendaItem, FocusState } from '../../../shared/types';
import { formatClock, formatRemaining, formatSpan } from '../../../shared/agenda';

interface Props {
  onOpenCountdown: () => void;
  onOpenTask: () => void;
  onOpenFocus: () => void;
}

interface Chip {
  key: string;
  tone: 'countdown' | 'task' | 'focus';
  icon: typeof Timer;
  label: string;
  value: string;
  title: string;
  onClick: () => void;
}

const POLL_MS = 5000;

/**
 * 随身窗口的「现在」状态条：不切到任务页也能看到最近的倒计时、当前/下一项任务和运行中的专注。
 * 有内容时才出现；出现/消失会派发一次 resize，让原生网页视图和笔记侧栏网页重新对齐。
 */
export function CompanionNowBar({ onOpenCountdown, onOpenTask, onOpenFocus }: Props) {
  const [items, setItems] = useState<AgendaItem[]>([]);
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [agenda, focusState] = await Promise.all([window.bsub.agendaList?.(), window.bsub.focusState?.()]);
        if (!alive) return;
        if (agenda?.ok) setItems(agenda.data);
        if (focusState?.ok) setFocus(focusState.data);
      } catch {
        // 取不到时保持上一条状态，不打断当前页面。
      }
    };
    void load();
    const poll = window.setInterval(() => void load(), POLL_MS);
    const refresh = () => void load();
    window.addEventListener('companion-agenda-changed', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      alive = false;
      window.clearInterval(poll);
      window.removeEventListener('companion-agenda-changed', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const chips = useMemo<Chip[]>(() => {
    const list: Chip[] = [];
    const activeCountdowns = items
      .filter((item) => item.kind === 'countdown' && !item.done)
      .sort((left, right) => left.endAt - right.endAt);
    const countdown = activeCountdowns[0];
    if (countdown) {
      const remaining = countdown.endAt - now;
      const reached = remaining <= 0;
      list.push({
        key: 'countdown-' + countdown.id,
        tone: 'countdown',
        icon: Timer,
        label: '倒计时',
        value: reached ? '到点' : formatRemaining(remaining),
        title: `${countdown.title || '倒计时'} · ${reached ? '已到点' : '还有 ' + formatSpan(remaining)}${activeCountdowns.length > 1 ? `（另有 ${activeCountdowns.length - 1} 个）` : ''}`,
        onClick: onOpenCountdown
      });
    }

    if (focus?.running) {
      const remaining = Math.max(0, (focus.startedAt ? focus.remainingMs - (now - focus.startedAt) : focus.remainingMs));
      list.push({
        key: 'focus',
        tone: 'focus',
        icon: Flame,
        label: '专注',
        value: formatRemaining(remaining),
        title: '专注进行中，点击查看',
        onClick: onOpenFocus
      });
    }

    const openTasks = items.filter((item) => item.kind === 'task' && !item.done);
    const active = openTasks
      .filter((item) => item.startAt !== null && item.startAt <= now && item.endAt > now)
      .sort((left, right) => left.endAt - right.endAt)[0];
    if (active) {
      list.push({
        key: 'task-active-' + active.id,
        tone: 'task',
        icon: CalendarClock,
        label: active.title || '任务',
        value: '还剩 ' + formatSpan(active.endAt - now),
        title: `${active.title || '任务'} · 进行中，点击查看任务`,
        onClick: onOpenTask
      });
    } else {
      const next = openTasks
        .filter((item) => item.startAt !== null && item.startAt > now)
        .sort((left, right) => (left.startAt || 0) - (right.startAt || 0))[0];
      if (next && next.startAt) {
        list.push({
          key: 'task-next-' + next.id,
          tone: 'task',
          icon: CalendarClock,
          label: '接下来',
          value: `${next.title || '任务'} · ${formatClock(next.startAt, now)}`,
          title: `${next.title || '任务'} · ${formatSpan(next.startAt - now)}后开始，点击查看任务`,
          onClick: onOpenTask
        });
      }
    }
    return list.slice(0, 3);
  }, [items, focus, now, onOpenCountdown, onOpenFocus, onOpenTask]);

  const present = chips.length > 0;
  const signature = chips.map((chip) => chip.key).join('|');
  const previousSignature = useRef(signature);
  useEffect(() => {
    if (previousSignature.current === signature) return;
    previousSignature.current = signature;
    // 让原生网页视图（随身网页 / 笔记侧栏网页）在布局高度变化后重新上报位置。
    window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }, [signature]);

  if (!present) return null;
  return (
    <div className="companion-nowbar" role="status" aria-label="进行中的事项">
      {chips.map((chip) => {
        const Icon = chip.icon;
        return (
          <button
            key={chip.key}
            type="button"
            className={'companion-now-chip is-' + chip.tone}
            title={chip.title}
            onClick={chip.onClick}
          >
            <Icon size={12} />
            <span className="companion-now-label">{chip.label}</span>
            <strong className="companion-now-value">{chip.value}</strong>
          </button>
        );
      })}
    </div>
  );
}
