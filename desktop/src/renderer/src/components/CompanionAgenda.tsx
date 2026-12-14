import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  BarChart3,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Flame,
  Pencil,
  Plus,
  Search,
  Timer,
  Trash2,
  X
} from 'lucide-react';
import type {
  AgendaInput,
  AgendaItem,
  AgendaKind,
  AgendaRepeat,
  AgendaRepeatMode,
  AgendaRepeatUnit,
  AgendaSubtask
} from '../../../shared/types';
import {
  AGENDA_LEAD_OPTIONS,
  agendaPhase,
  formatClock,
  formatRange,
  formatRemaining,
  formatSpan,
  leadLabel,
  orderAgenda,
  repeatLabel
} from '../../../shared/agenda';
import { parseAgendaQuickAdd } from '../../../shared/agendaParse';
import { CompanionAgendaStats } from './CompanionAgendaStats';
import { CompanionFocus } from './CompanionFocus';

const MINUTE = 60_000;
const QUICK_MINUTES = [5, 10, 25, 45, 60];

function durationLabel(minutes: number): string {
  if (minutes < 60) return minutes + ' 分钟';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? hours + ' 小时 ' + rest + ' 分钟' : hours + ' 小时';
}
const VIEWS: Array<{ id: AgendaKind | 'focus'; label: string }> = [
  { id: 'task', label: '任务' },
  { id: 'countdown', label: '倒计时' },
  { id: 'focus', label: '专注' }
];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** 把毫秒时间戳转成 <input type="datetime-local"> 需要的本地时间串。 */
function toInputValue(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromInputValue(value: string): number {
  const ts = new Date(value).getTime();
  return Number.isFinite(ts) ? ts : NaN;
}

/** 下一个整刻钟，作为任务默认开始时间。 */
function nextQuarter(now = Date.now()): number {
  const date = new Date(now);
  date.setSeconds(0, 0);
  date.setMinutes(Math.ceil((date.getMinutes() + 1) / 15) * 15);
  return date.getTime();
}

function phaseText(item: AgendaItem, now: number): string {
  const phase = agendaPhase(item, now);
  if (phase === 'done') return '已完成';
  if (item.kind === 'countdown') {
    return phase === 'overdue' ? '时间到' : `${formatSpan(item.endAt - now)}后`;
  }
  if (phase === 'upcoming' && item.startAt !== null) {
    return `${formatSpan(item.startAt - now)}后开始`;
  }
  if (phase === 'active') return `还剩 ${formatSpan(item.endAt - now)}`;
  return `已超时 ${formatSpan(now - item.endAt)}`;
}

function matchesFilters(item: AgendaItem, query: string, group: string, tag: string): boolean {
  if (group && item.group !== group) return false;
  if (tag && !item.tags.includes(tag)) return false;
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = `${item.title} ${item.group} ${item.tags.join(' ')}`.toLowerCase();
  return haystack.includes(needle);
}

function countSubtasks(list: AgendaSubtask[]): number {
  return list.reduce((total, node) => total + 1 + countSubtasks(node.children), 0);
}

function doneSubtasks(list: AgendaSubtask[]): number {
  return list.reduce(
    (total, node) => total + (node.done ? 1 : 0) + doneSubtasks(node.children),
    0
  );
}

function SubtaskNode({
  node,
  depth,
  onToggle,
  onRemove,
  onAdd
}: {
  node: AgendaSubtask;
  depth: number;
  onToggle: (node: AgendaSubtask) => void;
  onRemove: (id: number) => void;
  onAdd: (parentId: number, title: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  return (
    <>
      <div className="companion-agenda-subtask" style={{ paddingLeft: depth * 12 }}>
        <input type="checkbox" checked={node.done} onChange={() => onToggle(node)} />
        <span className={node.done ? 'is-done' : ''}>{node.title}</span>
        <button type="button" title="添加子任务" onClick={() => setAdding((value) => !value)}>
          +
        </button>
        <button type="button" title="删除子任务" onClick={() => onRemove(node.id)}>
          ×
        </button>
      </div>
      {adding ? (
        <input
          className="companion-agenda-subtask-input"
          style={{ marginLeft: (depth + 1) * 12 }}
          value={draft}
          placeholder="子任务的子任务，回车确认"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onAdd(node.id, draft);
              setDraft('');
              setAdding(false);
            }
          }}
        />
      ) : null}
      {node.children.map((child) => (
        <SubtaskNode
          key={child.id}
          node={child}
          depth={depth + 1}
          onToggle={onToggle}
          onRemove={onRemove}
          onAdd={onAdd}
        />
      ))}
    </>
  );
}

export function CompanionAgenda({
  request
}: {
  request?: { mode: 'task' | 'focus'; at: number };
}) {
  const [items, setItems] = useState<AgendaItem[]>([]);
  const [mode, setMode] = useState<AgendaKind | 'focus'>(request?.mode || 'task');
  const [composerOpen, setComposerOpen] = useState(false);
  const [editing, setEditing] = useState<AgendaItem | null>(null);
  const [title, setTitle] = useState('');
  const [taskStart, setTaskStart] = useState(() => toInputValue(nextQuarter()));
  const [taskEnd, setTaskEnd] = useState(() => toInputValue(nextQuarter() + 60 * MINUTE));
  const [countdownTarget, setCountdownTarget] = useState(() =>
    toInputValue(Date.now() + 25 * MINUTE)
  );
  const [lead, setLead] = useState(0);
  const [repeat, setRepeat] = useState<AgendaRepeat | ''>('');
  const [repeatInterval, setRepeatInterval] = useState(1);
  const [repeatUnit, setRepeatUnit] = useState<AgendaRepeatUnit>('day');
  const [repeatMode, setRepeatMode] = useState<AgendaRepeatMode>('complete');
  const [group, setGroup] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [quick, setQuick] = useState('');
  const [quickError, setQuickError] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [customMinutes, setCustomMinutes] = useState('15');
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [statsOpen, setStatsOpen] = useState(false);
  const [subtaskOpen, setSubtaskOpen] = useState<Set<number>>(() => new Set());
  const [subtaskDraft, setSubtaskDraft] = useState<Record<number, string>>({});
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (confirmId === null) return;
    const timer = window.setTimeout(() => setConfirmId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmId]);

  useEffect(() => {
    if (composerOpen) titleRef.current?.focus();
  }, [composerOpen, editing, mode]);

  useEffect(() => {
    if (!request) return;
    setMode(request.mode);
    setComposerOpen(false);
    setEditing(null);
    setStatsOpen(false);
  }, [request?.at, request?.mode]);

  const refresh = async () => {
    const response = await window.bsub.agendaList();
    if (response.ok) setItems(response.data);
    else setError(response.error);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const modeItems = useMemo(
    () => items.filter((item) => item.kind === mode),
    [items, mode]
  );
  const visible = useMemo(
    () =>
      orderAgenda(
        modeItems.filter((item) => matchesFilters(item, query, groupFilter, tagFilter)),
        now
      ),
    [modeItems, query, groupFilter, tagFilter, now]
  );
  const groups = useMemo(
    () => [...new Set(modeItems.map((item) => item.group).filter(Boolean))].sort(),
    [modeItems]
  );
  const doneCount = modeItems.filter((item) => item.done).length;

  const resetForm = () => {
    setTitle('');
    setLead(0);
    setRepeat('');
    setRepeatInterval(1);
    setRepeatUnit('day');
    setRepeatMode('complete');
    setGroup('');
    setTagsText('');
    setError('');
    setBusy(false);
  };

  const openComposer = (kind: AgendaKind) => {
    setMode(kind);
    setEditing(null);
    setComposerOpen(true);
    setError('');
    setLead(0);
    setRepeat('');
    setRepeatInterval(1);
    setRepeatUnit('day');
    setRepeatMode('complete');
    setGroup('');
    setTagsText('');
    if (kind === 'task') {
      const start = nextQuarter();
      setTaskStart(toInputValue(start));
      setTaskEnd(toInputValue(start + 60 * MINUTE));
    } else {
      setCountdownTarget(toInputValue(Date.now() + 25 * MINUTE));
    }
  };

  const openEditor = (item: AgendaItem) => {
    setMode(item.kind);
    setEditing(item);
    setComposerOpen(true);
    setError('');
    setTitle(item.title);
    setLead(item.leadMinutes);
    setRepeat(item.repeat ?? '');
    setRepeatInterval(item.repeatInterval);
    setRepeatUnit(item.repeatUnit);
    setRepeatMode(item.repeatMode);
    setGroup(item.group);
    setTagsText(item.tags.join(', '));
    if (item.kind === 'task') {
      setTaskStart(toInputValue(item.startAt ?? item.endAt));
      setTaskEnd(toInputValue(item.endAt));
    } else {
      setCountdownTarget(toInputValue(item.endAt));
    }
  };

  const closeComposer = () => {
    setComposerOpen(false);
    setEditing(null);
    resetForm();
  };

  const submitTask = async () => {
    const startAt = fromInputValue(taskStart);
    const endAt = fromInputValue(taskEnd);
    if (!title.trim()) {
      setError('请填写任务名称');
      return;
    }
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt)) {
      setError('请选择开始和结束时间');
      return;
    }
    if (endAt <= startAt) {
      setError('结束时间要晚于开始时间');
      return;
    }
    setBusy(true);
    const payload = {
      title,
      startAt,
      endAt,
      leadMinutes: lead,
      repeat: repeat || null,
      repeatInterval,
      repeatUnit,
      repeatMode,
      group,
      tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean)
    };
    const response = editing
      ? await window.bsub.agendaUpdate(editing.id, payload)
      : await window.bsub.agendaCreate({ kind: 'task', ...payload });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setComposerOpen(false);
    setEditing(null);
    resetForm();
    await refresh();
  };

  const submitCountdown = async () => {
    const endAt = fromInputValue(countdownTarget);
    if (!title.trim()) {
      setError('请填写提醒内容');
      return;
    }
    if (!Number.isFinite(endAt)) {
      setError('请选择目标时间');
      return;
    }
    if (!editing && endAt <= Date.now()) {
      setError('目标时间要晚于现在');
      return;
    }
    setBusy(true);
    const payload = {
      title,
      endAt,
      leadMinutes: lead,
      group,
      tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean)
    };
    const response = editing
      ? await window.bsub.agendaUpdate(editing.id, payload)
      : await window.bsub.agendaCreate({ kind: 'countdown', ...payload });
    setBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setComposerOpen(false);
    setEditing(null);
    resetForm();
    await refresh();
  };

  const submitQuick = async () => {
    if (quickBusy) return;
    setQuickBusy(true);
    setQuickError('');
    let parsed: AgendaInput | null = parseAgendaQuickAdd(quick, Date.now());
    if (!parsed) {
      // 本地规则不认识时，交给程序里已经配置好的大模型理解。
      const ai = await window.bsub.agendaAiParse(quick);
      if (!ai.ok) {
        setQuickBusy(false);
        setQuickError(`${ai.error}。也可以点「新建」手填，或试试「明天 9:00-10:00 写周报」`);
        return;
      }
      parsed = ai.data;
    }
    const response = await window.bsub.agendaCreate(parsed);
    setQuickBusy(false);
    if (!response.ok) {
      setQuickError(response.error);
      return;
    }
    setQuick('');
    setMode(parsed.kind);
    await refresh();
  };

  const toggleDone = async (item: AgendaItem) => {
    const response = await window.bsub.agendaUpdate(item.id, { done: !item.done });
    if (!response.ok) {
      setError(response.error);
      return;
    }
    await refresh();
  };

  const snooze = async (item: AgendaItem) => {
    const endAt = Math.max(item.endAt, Date.now()) + 5 * MINUTE;
    const response = await window.bsub.agendaUpdate(item.id, { endAt });
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setItems((current) => current.map((one) => (one.id === item.id ? response.data : one)));
  };

  const remove = async (item: AgendaItem) => {
    setConfirmId(null);
    const response = await window.bsub.agendaRemove(item.id);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setItems((current) => current.filter((one) => one.id !== item.id));
  };

  const clearCompleted = async () => {
    if (mode === 'focus') return;
    const response = await window.bsub.agendaClearCompleted(mode);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setItems((current) => current.filter((one) => !(one.kind === mode && one.done)));
  };

  const toggleSubtaskPanel = (id: number) => {
    setSubtaskOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addSubtask = async (item: AgendaItem, parentId: number | null, title: string) => {
    const text = title.trim();
    if (!text) return;
    const response = await window.bsub.agendaSubtaskAdd(item.id, text, parentId);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    if (parentId === null) setSubtaskDraft((current) => ({ ...current, [item.id]: '' }));
    await refresh();
  };

  const toggleSubtask = async (item: AgendaItem, subtaskId: number, done: boolean) => {
    const response = await window.bsub.agendaSubtaskUpdate(subtaskId, { done: !done });
    if (!response.ok) {
      setError(response.error);
      return;
    }
    await refresh();
  };

  const removeSubtask = async (id: number) => {
    const response = await window.bsub.agendaSubtaskRemove(id);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    await refresh();
  };

  const quickTarget = (minutes: number) => {
    setCountdownTarget(toInputValue(Date.now() + minutes * MINUTE));
    if (!title.trim()) setTitle('专注 ' + durationLabel(minutes));
  };

  /** 倒计时就是计时器：一键创建从现在起 N 分钟的提醒，不再维护第二套计时状态。 */
  const startQuickTimer = async (minutes: number) => {
    if (quickBusy) return;
    setQuickBusy(true);
    setQuickError('');
    const response = await window.bsub.agendaCreate({
      kind: 'countdown',
        title: '计时 ' + durationLabel(minutes),
      endAt: Date.now() + minutes * MINUTE,
      leadMinutes: 0
    });
    setQuickBusy(false);
    if (!response.ok) {
      setQuickError(response.error);
      return;
    }
    setMode('countdown');
    await refresh();
  };

  const startCustomTimer = () => {
    const minutes = Math.round(Number(customMinutes));
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 1440) {
      setQuickError('自定义时长需在 1 到 1440 分钟之间');
      return;
    }
    void startQuickTimer(minutes);
  };

  const shiftTaskDay = (days: number) => {
    const start = fromInputValue(taskStart);
    const end = fromInputValue(taskEnd);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const startDate = new Date(start);
    const today = new Date();
    const startDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate()).getTime();
    const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const delta = days - Math.round((startDay - todayDay) / 86_400_000);
    const shift = (ts: number) => {
      const date = new Date(ts);
      date.setDate(date.getDate() + delta);
      return date.getTime();
    };
    setTaskStart(toInputValue(shift(start)));
    setTaskEnd(toInputValue(shift(end)));
  };

  const setTaskDuration = (minutes: number) => {
    const start = fromInputValue(taskStart);
    if (!Number.isFinite(start)) return;
    setTaskEnd(toInputValue(start + minutes * MINUTE));
  };

  return (
    <div className="companion-agenda">
      <div className="companion-agenda-bar">
        <div className="companion-agenda-modes">
          {VIEWS.map((view) => (
            <button
              key={view.id}
              type="button"
              className={mode === view.id ? 'is-active' : ''}
              onClick={() => {
                setMode(view.id);
                setEditing(null);
                setComposerOpen(false);
                setError('');
                setQuery('');
                setGroupFilter('');
                setTagFilter('');
              }}
            >
              {view.id === 'task' ? <CalendarClock size={12} /> : view.id === 'countdown' ? <Timer size={12} /> : <Flame size={12} />}
              {view.label}
            </button>
          ))}
        </div>
        <div className="companion-agenda-bar-actions">
          <button type="button" className="companion-agenda-icon" title="统计与回顾" onClick={() => setStatsOpen(true)}>
            <BarChart3 size={13} />
          </button>
          {mode !== 'focus' ? (
            <button type="button" className="companion-agenda-new" onClick={() => openComposer(mode)}>
              <Plus size={12} /> 新建
            </button>
          ) : null}
        </div>
      </div>

      {mode === 'focus' ? (
        <CompanionFocus />
      ) : (
        <>
          <div className="companion-agenda-quick-add">
            <input
              value={quick}
              placeholder="快速添加：明天 9:00-10:00 写周报 / 25分钟后 泡茶"
              onChange={(event) => {
                setQuick(event.target.value);
                setQuickError('');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void submitQuick();
                }
              }}
            />
            <button type="button" disabled={quickBusy || !quick.trim()} onClick={() => void submitQuick()}>
              {quickBusy ? '…' : '添加'}
            </button>
          </div>
          {quickError ? <div className="companion-agenda-quick-error">{quickError}</div> : null}

          {mode === 'countdown' ? (
            <div className="companion-agenda-quick-timers">
              <span>快速计时</span>
              {QUICK_MINUTES.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  disabled={quickBusy}
                  onClick={() => void startQuickTimer(minutes)}
                >
                    {durationLabel(minutes)}
                  </button>
                ))}
                <label className="companion-agenda-custom-timer">
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    value={customMinutes}
                    aria-label="自定义倒计时分钟"
                    onChange={(event) => {
                      setCustomMinutes(event.target.value);
                      setQuickError('');
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        startCustomTimer();
                      }
                    }}
                  />
                  <span>分钟</span>
                  <button type="button" disabled={quickBusy} onClick={() => startCustomTimer()}>
                    开始
                  </button>
                </label>
              </div>
          ) : null}

          <div className="companion-agenda-filter">
            <span className="companion-agenda-search">
              <Search size={11} />
              <input
                value={query}
                placeholder="搜索标题 / 标签 / 分组"
                onChange={(event) => setQuery(event.target.value)}
              />
            </span>
            {groups.length > 0 ? (
              <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
                <option value="">全部分组</option>
                {groups.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            ) : null}
            {tagFilter ? (
              <button type="button" className="companion-agenda-tag-filter" onClick={() => setTagFilter('')}>
                #{tagFilter} ×
              </button>
            ) : null}
          </div>

          {composerOpen ? (
            <form
              className="companion-agenda-form"
              onSubmit={(event) => {
                event.preventDefault();
                void (mode === 'task' ? submitTask() : submitCountdown());
              }}
            >
              <div className="companion-agenda-form-head">
                <strong>
                  {editing ? '编辑' : '新'}
                  {mode === 'task' ? '任务' : '倒计时'}
                </strong>
                <button type="button" title="关闭" onClick={closeComposer}>
                  <X size={12} />
                </button>
              </div>
              <input
                ref={titleRef}
                className="companion-agenda-title"
                value={title}
                maxLength={120}
                placeholder={mode === 'task' ? '要做什么？例如：整理会议纪要' : '提醒我做什么？'}
                onChange={(event) => setTitle(event.target.value)}
              />
              {mode === 'task' ? (
                <>
                  <div className="companion-agenda-fields">
                    <label>
                      <span>开始</span>
                      <input
                        type="datetime-local"
                        value={taskStart}
                        onChange={(event) => setTaskStart(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>结束</span>
                      <input
                        type="datetime-local"
                        value={taskEnd}
                        onChange={(event) => setTaskEnd(event.target.value)}
                      />
                    </label>
                  </div>
                  <div className="companion-agenda-quick">
                    <button type="button" onClick={() => shiftTaskDay(0)}>今天</button>
                    <button type="button" onClick={() => shiftTaskDay(1)}>明天</button>
                    <button type="button" onClick={() => shiftTaskDay(7)}>下周</button>
                    <button type="button" onClick={() => setTaskDuration(30)}>30 分钟</button>
                    <button type="button" onClick={() => setTaskDuration(60)}>1 小时</button>
                    <button type="button" onClick={() => setTaskDuration(120)}>2 小时</button>
                  </div>
                </>
              ) : (
                <>
                  <div className="companion-agenda-quick">
                    {QUICK_MINUTES.map((minutes) => (
                      <button key={minutes} type="button" onClick={() => quickTarget(minutes)}>
                        {minutes < 60 ? `${minutes} 分钟` : '1 小时'}
                      </button>
                    ))}
                  </div>
                  <label className="companion-agenda-field">
                    <span>目标时间</span>
                    <input
                      type="datetime-local"
                      value={countdownTarget}
                      onChange={(event) => setCountdownTarget(event.target.value)}
                    />
                  </label>
                </>
              )}
              <div className="companion-agenda-fields">
                <label>
                  <span>分组（@）</span>
                  <input
                    value={group}
                    maxLength={32}
                    placeholder="例如：工作"
                    onChange={(event) => setGroup(event.target.value)}
                  />
                </label>
                <label>
                  <span>标签（逗号分隔）</span>
                  <input
                    value={tagsText}
                    maxLength={200}
                    placeholder="例如：重要, 周报"
                    onChange={(event) => setTagsText(event.target.value)}
                  />
                </label>
              </div>
              <div className="companion-agenda-options">
                <label>
                  <span>{mode === 'task' ? '开始前提醒' : '提前提醒'}</span>
                  <select value={lead} onChange={(event) => setLead(Number(event.target.value))}>
                    {AGENDA_LEAD_OPTIONS.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {leadLabel(minutes)}
                      </option>
                    ))}
                  </select>
                </label>
                {mode === 'task' ? (
                  <label>
                    <span>重复</span>
                    <select
                      value={repeat}
                      onChange={(event) => setRepeat(event.target.value as AgendaRepeat | '')}
                    >
                      <option value="">不重复</option>
                      <option value="daily">每天</option>
                      <option value="weekdays">工作日</option>
                      <option value="weekly">每周</option>
                      <option value="monthly">每月</option>
                      <option value="interval">每 N 天 / 周 / 月</option>
                    </select>
                  </label>
                ) : null}
              </div>
              {mode === 'task' && repeat === 'interval' ? (
                <div className="companion-agenda-interval">
                  <span>每</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={repeatInterval}
                    onChange={(event) => setRepeatInterval(Number(event.target.value))}
                  />
                  <select value={repeatUnit} onChange={(event) => setRepeatUnit(event.target.value as AgendaRepeatUnit)}>
                    <option value="day">天</option>
                    <option value="week">周</option>
                    <option value="month">月</option>
                  </select>
                  <span>重复一次</span>
                </div>
              ) : null}
              {mode === 'task' && repeat ? (
                <label className="companion-agenda-field">
                  <span>重复推进</span>
                  <select
                    value={repeatMode}
                    onChange={(event) => setRepeatMode(event.target.value as AgendaRepeatMode)}
                  >
                    <option value="complete">完成后生成下一段</option>
                    <option value="schedule">到点自动生成下一段</option>
                  </select>
                </label>
              ) : null}
              {error ? <div className="companion-agenda-error">{error}</div> : null}
              <div className="companion-agenda-form-actions">
                <button type="button" onClick={closeComposer}>取消</button>
                <button type="submit" className="is-primary" disabled={busy}>
                  {busy ? '保存中…' : editing ? '保存' : mode === 'task' ? '添加任务' : '开始倒计时'}
                </button>
              </div>
            </form>
          ) : null}

          <div className="companion-agenda-list">
            {visible.length === 0 ? (
              <div className="companion-agenda-empty">
                <AlarmClock size={20} />
                <strong>
                  {query || groupFilter || tagFilter
                    ? '没有匹配的条目'
                    : mode === 'task'
                      ? '还没有任务'
                      : '还没有倒计时'}
                </strong>
                <p>
                  {query || groupFilter || tagFilter
                    ? '换个关键词，或清空筛选。'
                    : mode === 'task'
                      ? '安排一个时间段：可以只填今天几点到几点，也可以跨天、重复或添加子任务。'
                      : '设一个时间点，到点用系统通知提醒你，窗口收起来也不会漏。'}
                </p>
                {query || groupFilter || tagFilter ? (
                  <button type="button" onClick={() => { setQuery(''); setGroupFilter(''); setTagFilter(''); }}>
                    清空筛选
                  </button>
                ) : (
                  <button type="button" onClick={() => openComposer(mode)}>
                    <Plus size={12} /> {mode === 'task' ? '新建任务' : '新建倒计时'}
                  </button>
                )}
              </div>
            ) : (
              visible.map((item) => {
                const phase = agendaPhase(item, now);
                const confirming = confirmId === item.id;
                const subDone = doneSubtasks(item.subtasks);
                const subOpen = subtaskOpen.has(item.id);
                return (
                  <article
                    key={item.id}
                    className={`companion-agenda-item is-${item.kind} is-${phase}${item.done ? ' is-done' : ''}`}
                  >
                    {item.kind === 'task' ? (
                      <button
                        type="button"
                        className={`companion-agenda-check${item.done ? ' is-done' : ''}`}
                        title={item.done ? '标记为未完成' : '标记完成'}
                        onClick={() => void toggleDone(item)}
                      >
                        {item.done ? <Check size={11} /> : null}
                      </button>
                    ) : null}
                    <div className="companion-agenda-copy">
                      {item.kind === 'countdown' ? (
                        <span className="companion-agenda-clock">
                          {phase === 'overdue' ? '时间到' : formatRemaining(item.endAt - now)}
                        </span>
                      ) : null}
                      <strong className={item.done ? 'is-done' : ''}>{item.title}</strong>
                      <small>
                        {item.kind === 'task'
                          ? formatRange(item.startAt, item.endAt, now)
                          : formatClock(item.endAt, now)}
                      </small>
                      <span className="companion-agenda-copy-meta">
                        <span className={`companion-agenda-state is-${phase}`}>{phaseText(item, now)}</span>
                        {item.group ? <span className="companion-agenda-tag is-group">@{item.group}</span> : null}
                        {item.repeat ? (
                          <span className="companion-agenda-tag" title={item.repeatMode === 'schedule' ? '到点自动生成下一段' : '完成后生成下一段'}>
                            {repeatLabel(item.repeat, item.repeatInterval, item.repeatUnit)}
                            {item.repeatMode === 'schedule' ? '·自动' : ''}
                          </span>
                        ) : null}
                        {item.leadMinutes > 0 ? (
                          <span className="companion-agenda-tag is-lead">{leadLabel(item.leadMinutes)}</span>
                        ) : null}
                        {item.tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            className="companion-agenda-tag is-clickable"
                            onClick={() => setTagFilter(tag)}
                          >
                            #{tag}
                          </button>
                        ))}
                        {item.kind === 'task' ? (
                          <button
                            type="button"
                            className="companion-agenda-subtask-toggle"
                            onClick={() => toggleSubtaskPanel(item.id)}
                          >
                            {subOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                            子任务 {subDone}/{countSubtasks(item.subtasks)}
                          </button>
                        ) : null}
                      </span>
                      {item.kind === 'task' && phase === 'active' && item.startAt !== null ? (
                        <span className="companion-agenda-progress" aria-hidden>
                          <i
                            style={{
                              width: `${Math.min(100, Math.max(0, ((now - item.startAt) / (item.endAt - item.startAt)) * 100))}%`
                            }}
                          />
                        </span>
                      ) : null}
                      {item.kind === 'task' && subOpen ? (
                        <div className="companion-agenda-subtasks">
                          {item.subtasks.map((subtask) => (
                            <SubtaskNode
                              key={subtask.id}
                              node={subtask}
                              depth={0}
                              onToggle={(node) => void toggleSubtask(item, node.id, node.done)}
                              onRemove={(id) => void removeSubtask(id)}
                              onAdd={(parentId, title) => void addSubtask(item, parentId, title)}
                            />
                          ))}
                          <input
                            className="companion-agenda-subtask-input"
                            value={subtaskDraft[item.id] || ''}
                            placeholder="加一条子任务，回车确认"
                            onChange={(event) =>
                              setSubtaskDraft((current) => ({ ...current, [item.id]: event.target.value }))
                            }
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                event.preventDefault();
                                void addSubtask(item, null, subtaskDraft[item.id] || '');
                              }
                            }}
                          />
                        </div>
                      ) : null}
                    </div>
                    <div className="companion-agenda-actions">
                      {confirming ? (
                        <>
                          <button type="button" className="is-danger" onClick={() => void remove(item)}>
                            删除
                          </button>
                          <button type="button" onClick={() => setConfirmId(null)}>取消</button>
                        </>
                      ) : (
                        <>
                          {item.kind === 'countdown' && !item.done ? (
                            <button type="button" title="延长 5 分钟" onClick={() => void snooze(item)}>
                              +5
                            </button>
                          ) : null}
                          {item.kind === 'countdown' ? (
                            <button
                              type="button"
                              title={item.done ? '标记为未完成' : '标记完成'}
                              onClick={() => void toggleDone(item)}
                            >
                              <Check size={11} />
                            </button>
                          ) : null}
                          <button type="button" title="编辑" onClick={() => openEditor(item)}>
                            <Pencil size={11} />
                          </button>
                          <button type="button" title="删除" onClick={() => setConfirmId(item.id)}>
                            <Trash2 size={11} />
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
          {doneCount > 0 ? (
            <div className="companion-agenda-foot">
              <span>{doneCount} 条已完成</span>
              <button type="button" onClick={() => void clearCompleted()}>清除已完成</button>
            </div>
          ) : null}
        </>
      )}

      {statsOpen ? <CompanionAgendaStats onClose={() => setStatsOpen(false)} /> : null}
    </div>
  );
}
