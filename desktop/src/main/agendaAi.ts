/** 自然语言快速添加的 AI 兜底：只在本地规则解析不出时间时调用。 */
import { chatOnce } from './aiClient';
import { loadSettings, platformForTask } from './settings';
import { needsApiKey } from './platformKey';
import type { AgendaInput } from '../shared/types';
import { parseAgendaAiJson } from '../shared/agendaAiParse';

const SYSTEM_PROMPT = [
  '你是一个任务解析器。把用户的一句话解析成 JSON，只输出 JSON，不要 Markdown、不要解释。',
  '当前时间会随输入给出，时区按用户本机。输出字段：',
  '{',
  '  "kind": "task" | "countdown",',
  '  "title": "去掉时间/标签/分组后的任务名",',
  '  "startAt": "YYYY-MM-DDTHH:mm" | null,',
  '  "endAt": "YYYY-MM-DDTHH:mm",',
  '  "leadMinutes": 0 | 5 | 10 | 15 | 30 | 60,',
  '  "repeat": null | "daily" | "weekdays" | "weekly" | "monthly" | "interval",',
  '  "repeatInterval": 1-365,',
  '  "repeatUnit": "day" | "week" | "month",',
  '  "repeatMode": "complete" | "schedule",',
  '  "group": "@分组名（去掉@）",',
  '  "tags": ["标签（去掉#）"]',
  '}',
  '规则：',
  '- 有明确时间段（如 9:00-10:00）→ task，startAt 和 endAt 都要有；',
  '- 只有一个时间点且是提醒/倒计时/“N 分钟后” → countdown，startAt=null，endAt 为目标时间；',
  '- “明天 9 点开会”这种只有开始时间的安排 → task，默认 endAt = startAt + 30 分钟；',
  '- 重复词：每天→daily，工作日→weekdays，每周→weekly，每月→monthly，每 N 天/周/月→interval；',
  '- 没有明确重复方式时 repeat=null；习惯型（每天/工作日）默认 repeatMode="schedule"，其他默认 "complete"；',
  '- 没有任何时间信息时输出 {"kind":"task","title":"","endAt":null}；',
  '- 时间必须是未来时间，格式严格为本地时间 YYYY-MM-DDTHH:mm。'
].join('\n');

function localNow(now: number): string {
  const date = new Date(now);
  const pad = (value: number) => String(value).padStart(2, '0');
  const week = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][date.getDay()];
  return String(date.getFullYear()) + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
    'T' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ' ' + week;
}

export async function parseAgendaWithAi(text: string, now = Date.now()): Promise<AgendaInput> {
  const source = String(text || '').trim();
  if (!source) throw new Error('请先输入一句话');
  const settings = loadSettings();
  const platform = platformForTask('quick', settings);
  if (!platform || !platform.model) throw new Error('还没有配置 AI 模型，先在设置里选一个');
  if (needsApiKey(platform) && !String(platform.apiKey || '').trim()) {
    throw new Error('还没有可用的 AI Key，先在设置里配置，或手动新建');
  }
  const result = await chatOnce(
    platform,
    [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: '现在：' + localNow(now) + '\n用户：' + source }
    ],
    { temperature: 0.1, maxTokens: 600, task: 'quick' }
  );
  const parsed = parseAgendaAiJson(result.text, now);
  if (!parsed) throw new Error('AI 没解析出可用时间，请手动新建或换个说法');
  return parsed;
}
