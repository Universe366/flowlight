import { ipcMain } from 'electron';
import type { Result } from '../../shared/types';
import { diagramAi, type DiagramAiInput, type DiagramAiResult } from '../diagramAi';

const ok = <T,>(data: T): Result<T> => ({ ok: true, data });
const fail = <T,>(error: unknown): Result<T> => ({ ok: false, error: (error as Error)?.message || String(error) });

/** 流程图 / 思维导图的 AI 生成与修改。 */
export function registerDiagramIpc(): void {
  ipcMain.handle('diagram:ai', async (_event, input: DiagramAiInput): Promise<Result<DiagramAiResult>> => {
    try {
      return ok(await diagramAi(input || { kind: 'flowchart', prompt: '' }));
    } catch (error) {
      return fail<DiagramAiResult>(error);
    }
  });
}
