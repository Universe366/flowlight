import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { AgendaStats } from '../../../shared/types';

export function CompanionAgendaStats({ onClose }: { onClose: () => void }) {
  const [stats, setStats] = useState<AgendaStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      const response = await window.bsub.agendaStats();
      if (response.ok) setStats(response.data);
      else setError(response.error);
    })();
  }, []);

  const max = Math.max(1, ...(stats?.days.map((day) => day.tasksDone + day.countdownsDone) || [1]));

  return (
    <div className="companion-agenda-stats-backdrop" onClick={onClose}>
      <div className="companion-agenda-stats" onClick={(event) => event.stopPropagation()}>
        <div className="companion-agenda-stats-head">
          <strong>统计与回顾</strong>
          <button type="button" title="关闭" onClick={onClose}>
            <X size={13} />
          </button>
        </div>
        {error ? <div className="companion-agenda-error">{error}</div> : null}
        {stats ? (
          <>
            <div className="companion-agenda-stats-cards">
              <div>
                <b>{stats.days[stats.days.length - 1]?.tasksDone || 0}</b>
                <span>今日任务</span>
              </div>
                <div>
                  <b>{Math.round(stats.todayCountdownSeconds / 60)}</b>
                  <span>今日倒计时分钟</span>
                </div>
                <div>
                  <b>{Math.round(stats.todayFocusSeconds / 60)}</b>
                  <span>今日专注分钟</span>
                </div>
                <div>
                  <b>{stats.openTasks}</b>
                  <span>未完成任务</span>
              </div>
            </div>
            <div className="companion-agenda-chart">
              {stats.days.map((day) => {
                const done = day.tasksDone + day.countdownsDone;
                return (
                  <div key={day.date} className="companion-agenda-chart-col">
                    <span className="companion-agenda-chart-value">{done || ''}</span>
                    <i style={{ height: `${Math.max(3, (done / max) * 100)}%` }} />
                    <small>{day.date.slice(5)}</small>
                  </div>
                );
              })}
            </div>
            <div className="companion-agenda-stats-foot">
                <span>
                  近 7 天专注 {Math.round(stats.weekFocusSeconds / 60)} 分钟 · 倒计时{' '}
                  {Math.round(stats.weekCountdownSeconds / 60)} 分钟
                </span>
                <span>累计完成 {stats.totalTasksDone} · 倒计时共 {Math.round(stats.totalCountdownSeconds / 60)} 分钟</span>
            </div>
          </>
        ) : (
          <div className="companion-agenda-empty">正在汇总…</div>
        )}
      </div>
    </div>
  );
}
