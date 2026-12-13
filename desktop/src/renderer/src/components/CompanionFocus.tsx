import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Settings2, SkipForward, Timer, Flame } from 'lucide-react';
import type { FocusMode, FocusState } from '../../../shared/types';
import { FOCUS_PHASE_LABELS, formatFocusClock } from '../../../shared/agenda';

const TIMER_PRESETS = [5, 15, 25, 45, 60];

export function CompanionFocus() {
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [tab, setTab] = useState<FocusMode>('timer');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [workDraft, setWorkDraft] = useState(25);
  const [shortDraft, setShortDraft] = useState(5);
  const [longDraft, setLongDraft] = useState(15);
  const [timerDraft, setTimerDraft] = useState(25);
  const loadedMode = useRef(false);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const response = await window.bsub.focusState();
      if (!alive || !response.ok) return;
      setFocus(response.data);
      if (!loadedMode.current) {
        loadedMode.current = true;
        setTab(response.data.mode);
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
    setTimerDraft(focus.timerMinutes);
  }, [focus?.workMinutes, focus?.shortMinutes, focus?.longMinutes, focus?.timerMinutes]);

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

  const switchTab = async (next: FocusMode) => {
    if (next === tab) return;
    if (focus?.running) {
      setError('先暂停当前计时，再切换模式');
      return;
    }
    setTab(next);
    await act(() => window.bsub.focusSetMode(next));
  };

  const toggle = async () => {
    if (!focus) return;
    if (focus.mode !== tab) await act(() => window.bsub.focusSetMode(tab));
    await act(() => (focus.running ? window.bsub.focusPause() : window.bsub.focusStart()));
  };

  const seconds = Math.ceil((focus?.remainingMs || 0) / 1000);
  const minutesToday = Math.round((focus?.todayFocusSeconds || 0) / 60);
  const minutesWeek = Math.round((focus?.weekFocusSeconds || 0) / 60);

  return (
    <div className="companion-focus">
      <div className="companion-focus-tabs">
        <button type="button" className={tab === 'timer' ? 'is-active' : ''} onClick={() => void switchTab('timer')}>
          <Timer size={12} /> 计时器
        </button>
        <button type="button" className={tab === 'pomodoro' ? 'is-active' : ''} onClick={() => void switchTab('pomodoro')}>
          <Flame size={12} /> 番茄钟
        </button>
      </div>

      <div className="companion-focus-card">
        {tab === 'timer' ? (
          <>
            <div className="companion-focus-presets">
              {TIMER_PRESETS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  className={focus?.mode === 'timer' && focus.timerMinutes === minutes ? 'is-active' : ''}
                  disabled={busy || focus?.running}
                  onClick={() => void act(() => window.bsub.focusSetTimer(minutes))}
                >
                  {minutes} 分钟
                </button>
              ))}
            </div>
            <div className="companion-focus-timer-custom">
              <input
                type="number"
                min={1}
                max={180}
                value={timerDraft}
                onChange={(event) => setTimerDraft(Number(event.target.value))}
                aria-label="自定义计时分钟数"
              />
              <span>分钟</span>
              <button
                type="button"
                disabled={busy || focus?.running}
                onClick={() => void act(() => window.bsub.focusSetTimer(timerDraft))}
              >
                设定
              </button>
            </div>
            <div className="companion-focus-clock">{formatFocusClock(seconds)}</div>
            <div className="companion-focus-hint">
              {focus?.running ? '计时中，先去忙别的' : seconds > 0 ? '准备好后开始计时' : '计时结束'}
            </div>
          </>
        ) : (
          <>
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
          </>
        )}

        {error ? <div className="companion-agenda-error">{error}</div> : null}

        <div className="companion-focus-actions">
          <button type="button" className="is-primary" disabled={busy} onClick={() => void toggle()}>
            {focus?.running ? <Pause size={13} /> : <Play size={13} />}
            {focus?.running ? '暂停' : '开始'}
          </button>
          <button type="button" disabled={busy} onClick={() => void act(() => window.bsub.focusReset())}>
            <RotateCcw size={13} /> 重置
          </button>
          {tab === 'pomodoro' ? (
            <button type="button" disabled={busy} onClick={() => void act(() => window.bsub.focusSkip())}>
              <SkipForward size={13} /> 跳过
            </button>
          ) : null}
        </div>
      </div>

      <div className="companion-focus-stats">
        <span>今日专注 {minutesToday} 分钟</span>
        <span>近 7 天 {minutesWeek} 分钟</span>
      </div>
    </div>
  );
}
