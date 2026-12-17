import { BrowserWindow } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import type { Result } from '../../shared/types';
import type { TabManager } from '../tabs';

/** IPC 注册函数共享的宿主上下文。 */
export interface IpcContext {
  win: BrowserWindow;
  tabs: TabManager;
  /** 侧栏网页管理器；缩放/焦点路由用。 */
  sidebarWeb?: import('../sidebarWeb').SidebarWebManager;
  /** 主标签页 / 侧栏网页共用的页面控制入口。 */
  pageControl?: import('../pageControl').PageControl;
  /** 只发给主窗口（窗口已销毁时自动忽略）；settings:changed 等公共事件会自动广播。 */
  send: (channel: string, payload?: unknown) => void;
  /** 发给所有存活窗口：独立设置窗口/随身窗口也要收到进度与状态事件。 */
  broadcast: (channel: string, payload?: unknown) => void;
  /** 长任务取消句柄；ai:cancel 与 collection:summarize 共用。 */
  aiControllers: Map<string, AbortController>;
}

export function failure<T>(error: unknown): Result<T> {
  return { ok: false, error: (error as Error)?.message || String(error) };
}

/**
 * 对话框的父窗口：优先用发起这次调用的窗口。
 * 设置已经搬到独立窗口，继续挂到 ctx.win（主窗口可能没加载/没显示）会让对话框失去焦点甚至看不见。
 */
export function dialogParent(ctx: IpcContext, event?: IpcMainInvokeEvent): BrowserWindow {
  const sender = event ? BrowserWindow.fromWebContents(event.sender) : null;
  return sender && !sender.isDestroyed() ? sender : ctx.win;
}

// 任务记录是旁路能力：写库失败不能把总结/转录本身带崩。
export function trackJob(action: () => void): void {
  try {
    action();
  } catch (error) {
    console.warn('[jobs] 记录失败:', (error as Error).message);
  }
}

/** 把 `t=` 播放位置安全地拼到链接上；非 http(s) 或非法时间原样返回。 */
export function withStartParam(url: string, seconds: number): string {
  if (!url || !(seconds > 0)) return url;
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) return url;
    parsed.searchParams.set('t', String(Math.floor(seconds)));
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * 长任务取消句柄。集中放这里，是因为 jobs:cancel 需要跨域查找句柄，
 * 而各域（ai / asr / 批量…）自己持有注册与清理逻辑。
 */
export const abortControllers = {
  ai: new Map<string, AbortController>(),
  chat: new Map<string, AbortController>(),
  asr: new Map<string, AbortController>(),
  translate: new Map<string, AbortController>(),
  optimize: new Map<string, AbortController>(),
  batch: new Map<string, AbortController>(),
  urlBatch: new Map<string, AbortController>(),
  synthesize: new Map<string, AbortController>(),
  download: new Map<string, AbortController>(),
  dub: new Map<string, AbortController>()
};

/** 按 requestId 找任意域上的取消句柄。 */
export function findAbortController(id: string): AbortController | undefined {
  return (
    abortControllers.ai.get(id) ||
    abortControllers.chat.get(id) ||
    abortControllers.asr.get(id) ||
    abortControllers.translate.get(id) ||
    abortControllers.optimize.get(id) ||
    abortControllers.batch.get(id) ||
    abortControllers.urlBatch.get(id) ||
    abortControllers.synthesize.get(id) ||
    abortControllers.download.get(id) ||
    abortControllers.dub.get(id)
  );
}
