import { ipcMain } from 'electron';
import type {
  AgendaInput,
  AgendaItem,
  AgendaKind,
  AgendaPatch,
  AgendaStats,
  AgendaSubtask,
  Result
} from '../../shared/types';
import {
  addAgendaSubtask,
  agendaStats,
  clearCompletedAgenda,
  createAgendaItem,
  listAgendaItems,
  removeAgendaItem,
  removeAgendaSubtask,
  updateAgendaSubtask,
  updateAgendaItem
} from '../library/agenda';
import { parseAgendaWithAi } from '../agendaAi';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = <T,>(error: unknown): Result<T> => ({
  ok: false,
  error: (error as Error)?.message || String(error)
});

/** 随身窗口「任务 / 倒计时」的增删改查。 */
export function registerAgendaIpc(): void {
  ipcMain.handle('agenda:list', () => {
    try {
      return ok(listAgendaItems());
    } catch (error) {
      return fail<AgendaItem[]>(error);
    }
  });

  ipcMain.handle('agenda:create', (_event, input: AgendaInput) => {
    try {
      return ok(createAgendaItem(input));
    } catch (error) {
      return fail<AgendaItem>(error);
    }
  });

  ipcMain.handle('agenda:update', (_event, id: number, patch: AgendaPatch) => {
    try {
      const item = updateAgendaItem(Number(id), patch || {});
      return item ? ok(item) : fail<AgendaItem>('条目不存在');
    } catch (error) {
      return fail<AgendaItem>(error);
    }
  });

  ipcMain.handle('agenda:remove', (_event, id: number) => {
    try {
      return ok(removeAgendaItem(Number(id)));
    } catch (error) {
      return fail<boolean>(error);
    }
  });

  ipcMain.handle('agenda:clear-completed', (_event, kind: AgendaKind) => {
    try {
      return ok(clearCompletedAgenda(kind));
    } catch (error) {
      return fail<number>(error);
    }
  });

  ipcMain.handle('agenda:ai-parse', async (_event, text: string) => {
    try {
      return ok(await parseAgendaWithAi(String(text || '')));
    } catch (error) {
      return fail<AgendaInput>(error);
    }
  });

  ipcMain.handle('agenda:stats', () => {
    try {
      return ok(agendaStats());
    } catch (error) {
      return fail<AgendaStats>(error);
    }
  });

  ipcMain.handle('agenda:subtask-add', (_event, taskId: number, title: string, parentId?: number | null) => {
    try {
      return ok(addAgendaSubtask(Number(taskId), title, parentId === undefined ? null : parentId));
    } catch (error) {
      return fail<AgendaSubtask>(error);
    }
  });

  ipcMain.handle(
    'agenda:subtask-update',
    (_event, id: number, patch: { title?: string; done?: boolean }) => {
      try {
        const item = updateAgendaSubtask(Number(id), patch || {});
        return item ? ok(item) : fail<AgendaSubtask>('子任务不存在');
      } catch (error) {
        return fail<AgendaSubtask>(error);
      }
    }
  );

  ipcMain.handle('agenda:subtask-remove', (_event, id: number) => {
    try {
      return ok(removeAgendaSubtask(Number(id)));
    } catch (error) {
      return fail<boolean>(error);
    }
  });
}
