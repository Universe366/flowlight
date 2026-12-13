import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Settings2, SkipForward, Flame, Timer } from 'lucide-react';
import type { FocusState } from '../../../shared/types';
import { FOCUS_PHASE_LABELS, formatFocusClock } from '../../../shared/agenda';

/**
 * 专注只保留番茄钟。
 *
 * 单次「N 分钟后提醒我」已经由倒计时承担（倒计时视图里有一键快速计时），
 * 不再维护第二套计时器状态，避免同一件事有两个入口、两份剩余时间和两套提醒。
 */
export function CompanionFocus({ onOpenCountdown }: { onOpenCountdown?: () => void }) {
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [workDraft, setWorkDraft] = useState(25);
  const [shortDraft, setShortDraft] = useState(5);
  const [longDraft, setLongDraft] = useState(15);
  const loadedOnce = useRef(false);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const response = await window.bsub.focusState();
      if (!alive || !response.ok) return;
      setFocus(response.data);
      if (!loadedOnce.current) {
        loadedOnce.current = true;
        // 兼容 0.225.0 留下的「计时器」状态：没在跑就切回番茄钟；
        // 正在跑的旧计时器保持运行，结束后下一次「开始」会落到番茄钟。
        if (response.data.mode === 'timer' && !response.data.running) {
          const migrated = await window.bsub.focusSetMode('pomodoro');
          if (alive && migrated.ok) setFocus(migrated.data);
        }
      }
    };
    void poll();
    const timer = window.setInterval(poll, 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!focus) return;
    setWorkDraft(focus.workMinutes);
    setShortDraft(focus.shortMinutes);
    setLongDraft(focus.longMinutes);
  }, [focus?.workMinutes, focus?.shortMinutes, focus?.longMinutes]);

  const apply = (response: Awaited<ReturnType<typeof window.bsub.focusState>>) => {
    if (response.ok) setFocus(response.data);
    else setError(response.error);
  };

  const act = async (action: () => Promise<Awaited<ReturnType<typeof window.bsub.focusStart>>>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const response = await action();
    setBusy(false);
    apply(response);
  };

  const toggle = async () => {
    if (!focus) return;
    if (focus.mode !== 'pomodoro' && !focus.running) {
      const switched = await window.bsub.focusSetMode('pomodoro');
      if (!switched.ok) {
        setError(switched.error);
        return;
      }
      setFocus(switched.data);
      await act(() => window.bsub.focusStart());
      return;
    }
    await act(() => (focus.running ? window.bsub.focusPause() : window.bsub.focusStart()));
  };

  const seconds = Math.ceil((focus?.remainingMs || 0) / 1000);
  const minutesToday = Math.round((focus?.todayFocusSeconds || 0) / 60);
  const minutesWeek = Math.round((focus?.weekFocusSeconds || 0) / 60);

  return (
    <div className="companion-focus">
      <div className="companion-focus-tabs">
        <span className="companion-focus-tab is-active">
          <Flame size={12} /> 番茄钟
        </span>
      </div>

      <div className="companion-focus-card">
        <div className="companion-focus-phase">
          <span className={`companion-focus-pill is-${focus?.phase || 'work'}`}>
            {FOCUS_PHASE_LABELS[focus?.phase || 'work']}
          </span>
          <span>第 {focus?.rounds || 0} 轮</span>
          <button
            type="button"
            className="companion-focus-config"
            title="自定义番茄钟时长"
            onClick={() => setCustomOpen((value) => !value)}
          >
            <Settings2 size={12} /> 时长
          </button>
        </div>
        {customOpen ? (
          <div className="companion-focus-custom">
            <label>
              工作
              <input type="number" min={1} max={180} value={workDraft} onChange={(event) => setWorkDraft(Number(event.target.value))} />
            </label>
            <label>
              短休
              <input type="number" min={1} max={180} value={shortDraft} onChange={(event) => setShortDraft(Number(event.target.value))} />
            </label>
            <label>
              长休
              <input type="number" min={1} max={180} value={longDraft} onChange={(event) => setLongDraft(Number(event.target.value))} />
            </label>
            <div className="companion-focus-custom-actions">
              <button type="button" onClick={() => setCustomOpen(false)}>取消</button>
              <button
                type="button"
                className="is-primary"
                disabled={busy}
                onClick={() => {
                  void act(() => window.bsub.focusSetPhases(workDraft, shortDraft, longDraft));
                  setCustomOpen(false);
                }}
              >
                保存
              </button>
            </div>
          </div>
        ) : null}
        <div className="companion-focus-clock">{formatFocusClock(seconds)}</div>
        <div className="companion-focus-hint">
          工作 {focus?.workMinutes || 25} 分钟，短休 {focus?.shortMinutes || 5} 分钟；每 4 轮长休 {focus?.longMinutes || 15} 分钟
        </div>

        {error ? <div className="companion-agenda-error">{error}</div> : null}

        <div className="companion-focus-actions">
          <button type="button" className="is-primary" disabled={busy} onClick={() => void toggle()}>
            {focus?.running ? <Pause size={13} /> : <Play size={13} />}
            {focus?.running ? '暂停' : '开始'}
          </button>
          <button type="button" disabled={busy} onClick={() => void act(() => window.bsub.focusReset())}>
            <RotateCcw size={13} /> 重置
          </button>
          <button type="button" disabled={busy} onClick={() => void act(() => window.bsub.focusSkip())}>
            <SkipForward size={13} /> 跳过
          </button>
        </div>
      </div>

      <div className="companion-focus-stats">
        <span>今日专注 {minutesToday} 分钟</span>
        <span>近 7 天 {minutesWeek} 分钟</span>
      </div>

      {onOpenCountdown ? (
        <button type="button" className="companion-focus-link" onClick={onOpenCountdown}>
          <Timer size={12} /> 只想计时 N 分钟？用「倒计时」的快速计时，到点会提醒你
        </button>
      ) : null}
    </div>
  );
}
