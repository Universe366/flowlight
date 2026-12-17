import { BrowserWindow } from 'electron';

import type { TabManager } from './tabs';

import { registerBrowserIpc } from './ipc/browser';
import { registerRecordsIpc } from './ipc/records';
import { registerSettingsIpc } from './ipc/settings';
import { registerToolsIpc } from './ipc/tools';
import { registerPageIpc } from './ipc/page';
import { registerJobsIpc } from './ipc/jobs';
import { registerLibraryIpc } from './ipc/library';
import { registerMediaIpc } from './ipc/media';
import { registerShotIpc } from './ipc/shot';
import { registerStartIpc } from './ipc/start';
import { registerSyncIpc } from './ipc/sync';
import { registerPetToolsIpc } from './ipc/petTools';
import { registerAsrSetupIpc } from './ipc/asrSetup';
import { registerLocalModelsIpc } from './ipc/localModels';
import { registerVideoIpc } from './ipc/video';
import { registerUsageIpc } from './ipc/usage';
import { registerOcrIpc } from './ipc/ocr';
import { registerTtsIpc } from './ipc/tts';
import { registerImageIpc } from './ipc/image';
import { registerChatHistoryIpc } from './ipc/chatHistory';
import { registerDictationIpc } from './ipc/dictation';
import { registerKnowledgeIpc } from './ipc/knowledge';
import { registerWebIpc } from './ipc/web';
import { registerSidebarWebIpc } from './ipc/sidebarWeb';
import { registerLocalVideoIpc } from './ipc/localVideo';
import { SidebarWebManager } from './sidebarWeb';
import { PageControl } from './pageControl';
import { registerConvertIpc } from './ipc/convert';
import { registerExtensionsIpc } from './ipc/extensions';
import { registerPluginsIpc } from './ipc/plugins';
import { registerAgentIpc } from './ipc/agent';
import { registerWindowIpc } from './ipc/window';
import { registerCompanionIpc } from './ipc/companion';
import { registerAgendaIpc } from './ipc/agenda';
import { registerFocusIpc } from './ipc/focus';
import { registerTransferIpc } from './ipc/transfer';
import { registerToolboxIpc } from './ipc/toolbox';
import { registerMemoIpc } from './ipc/memos';
import { registerNoteWebIpc } from './ipc/noteWeb';
import { registerIslandHandlers } from './ipc/island';
import { registerWhiteboardIpc } from './ipc/whiteboard';
import { registerDiagramIpc } from './ipc/diagram';
import { registerSettingsWindowIpc } from './ipc/settingsWindow';
import { registerStorageIpc } from './ipc/storage';
import { abortControllers } from './ipc/shared';
import type { IpcContext } from './ipc/shared';

const { ai: aiControllers } = abortControllers;

export function registerIpc(win: BrowserWindow, tabs: TabManager): void {
  const broadcast = (channel: string, payload?: unknown) => {
    for (const target of BrowserWindow.getAllWindows()) {
      if (target.isDestroyed()) continue;
      try {
        target.webContents.send(channel, payload);
      } catch {
        // 窗口正在销毁时忽略
      }
    }
  };
  const send = (channel: string, payload: unknown) => {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
    // 桌宠是独立窗口：设置变化（大小/主题/名字/不透明度…）也要实时同步过去。
    if (channel === 'settings:changed') broadcast(channel, payload);
  };
  const ctx: IpcContext = { win, send, broadcast, tabs, aiControllers };
  const sidebarWeb = new SidebarWebManager(win, (url) => {
    // 侧栏网页的 target=_blank / window.open 回到主窗口标签页，不再弹独立小窗。
    void tabs.create(url);
  });
  ctx.sidebarWeb = sidebarWeb;
  ctx.pageControl = new PageControl(tabs, sidebarWeb);
  win.on('closed', () => sidebarWeb.dispose());
  registerSidebarWebIpc(ctx, sidebarWeb);
  registerCompanionIpc();
  registerAgendaIpc();
  registerFocusIpc();
  registerTransferIpc();
  registerToolboxIpc();
  registerMemoIpc();
  registerNoteWebIpc();
  registerIslandHandlers();
  registerWhiteboardIpc();
  registerDiagramIpc();
  registerSettingsWindowIpc();
  registerStorageIpc();
  registerLocalVideoIpc(ctx);
  registerJobsIpc(ctx);

  registerBrowserIpc(ctx);

  registerPageIpc(ctx);

  registerLibraryIpc(ctx);

  registerSettingsIpc(ctx);

  registerMediaIpc(ctx);

  registerAsrSetupIpc(ctx);
  registerLocalModelsIpc(ctx);

  registerVideoIpc(ctx);

  registerShotIpc();

  registerUsageIpc();

  registerOcrIpc();

  registerTtsIpc();
  registerImageIpc();

  registerChatHistoryIpc();

  registerDictationIpc();

  registerKnowledgeIpc();
  registerWebIpc();

  registerConvertIpc();

  registerExtensionsIpc(ctx);

  registerPluginsIpc(ctx);

  registerAgentIpc(ctx);

  registerWindowIpc(ctx);

  registerStartIpc(ctx);

  registerSyncIpc(ctx);

  registerPetToolsIpc();

  registerToolsIpc(ctx);

  registerRecordsIpc(ctx);

  // 渲染进程加载完成后补发一次当前标签状态
  win.webContents.once('did-finish-load', () => {
    if (!win.isDestroyed()) win.webContents.send('tabs:changed', tabs.list());
  });
}
