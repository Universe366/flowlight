import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import {
  addLocalDays, buildMonthGrid, friendlyDateTime, minuteChoices, nextMonday,
  setDateKeepTime, setTimeKeepDate, startOfLocalDay
} from '../lib/agendaPicker';

interface Props {
  title: string;
  value: number;
  onChange: (ts: number) => void;
  onClose: () => void;
}

const WEEK_HEADERS = ['一', '二', '三', '四', '五', '六', '日'];

/** 任务/倒计时共用的日期时间面板：月历 + 快捷日期 + 小时/分钟下拉，不再用拥挤的原生 datetime-local。 */
export function AgendaDateTimePicker({ title, value, onChange, onClose }: Props) {
  const now = Date.now();
  const [draft, setDraft] = useState(value);
  const initial = new Date(value);
  const [cursor, setCursor] = useState({ year: initial.getFullYear(), month: initial.getMonth() });
  const cells = useMemo(() => buildMonthGrid(cursor.year, cursor.month), [cursor.year, cursor.month]);
  const draftDate = new Date(draft);
  const today = startOfLocalDay(now);
  const minutes = minuteChoices(draftDate.getMinutes());

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const shiftMonth = (delta: number) => {
    setCursor((current) => {
      const date = new Date(current.year, current.month + delta, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  };

  const pickDay = (year: number, month: number, day: number) => {
    setDraft(setDateKeepTime(draft, year, month, day));
    setCursor({ year, month });
  };

  const pickDateTs = (ts: number) => {
    const date = new Date(ts);
    pickDay(date.getFullYear(), date.getMonth(), date.getDate());
  };

  return (
    <div className="agenda-picker-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="agenda-picker" role="dialog" aria-modal="true" aria-label={title}>
        <header className="agenda-picker-head">
          <div>
            <span className="agenda-picker-eyebrow"><CalendarDays size={12} /> {title}</span>
            <strong className="agenda-picker-preview">{friendlyDateTime(draft, now)}</strong>
          </div>
          <button type="button" className="agenda-picker-close" onClick={onClose} aria-label="关闭日期选择">完成</button>
        </header>

        <div className="agenda-picker-quick">
          <button type="button" onClick={() => pickDateTs(today)}>今天</button>
          <button type="button" onClick={() => pickDateTs(addLocalDays(today, 1))}>明天</button>
          <button type="button" onClick={() => pickDateTs(addLocalDays(today, 2))}>后天</button>
          <button type="button" onClick={() => pickDateTs(nextMonday(now))}>下周一</button>
          <button type="button" onClick={() => pickDateTs(addLocalDays(today, 7))}>7 天后</button>
        </div>

        <div className="agenda-picker-calendar">
          <div className="agenda-picker-month">
            <button type="button" title="上个月" aria-label="上个月" onClick={() => shiftMonth(-1)}><ChevronLeft size={14} /></button>
            <strong>{cursor.year}年{cursor.month + 1}月</strong>
            <button type="button" title="下个月" aria-label="下个月" onClick={() => shiftMonth(1)}><ChevronRight size={14} /></button>
          </div>
          <div className="agenda-picker-weekdays" aria-hidden>
            {WEEK_HEADERS.map((label) => <span key={label}>{label}</span>)}
          </div>
          <div className="agenda-picker-grid">
            {cells.map((cell) => {
              const date = new Date(cell.ts);
              const selected = cell.ts === startOfLocalDay(draft);
              return (
                <button
                  key={cell.ts}
                  type="button"
                  className={
                    'agenda-picker-day' +
                    (cell.inMonth ? '' : ' is-outside') +
                    (cell.ts === today ? ' is-today' : '') +
                    (selected ? ' is-selected' : '')
                  }
                  aria-pressed={selected}
                  onClick={() => pickDay(date.getFullYear(), date.getMonth(), date.getDate())}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </div>

        <div className="agenda-picker-time">
          <span className="agenda-picker-time-label"><Clock size={12} /> 时间</span>
          <label>
            <span>时</span>
            <select
              aria-label="小时"
              value={draftDate.getHours()}
              onChange={(event) => setDraft(setTimeKeepDate(draft, Number(event.target.value), draftDate.getMinutes()))}
            >
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={hour}>{String(hour).padStart(2, '0')}</option>
              ))}
            </select>
          </label>
          <span className="agenda-picker-colon">:</span>
          <label>
            <span>分</span>
            <select
              aria-label="分钟"
              value={draftDate.getMinutes()}
              onChange={(event) => setDraft(setTimeKeepDate(draft, draftDate.getHours(), Number(event.target.value)))}
            >
              {minutes.map((minute) => (
                <option key={minute} value={minute}>{String(minute).padStart(2, '0')}</option>
              ))}
            </select>
          </label>
        </div>

        <footer className="agenda-picker-actions">
          <button type="button" onClick={onClose}>取消</button>
          <button type="button" className="is-primary" onClick={() => { onChange(draft); onClose(); }}>使用这个时间</button>
        </footer>
      </div>
    </div>
  );
}
