import type { MemoItem, Result, WhiteboardMeta } from './types';

/**
 * 文件中转站：桌面端专用的本机文件暂存区。
 *
 * 数据模型：
 *   userData/transfer/index.json        条目索引（只存相对信息，不存绝对路径）
 *   userData/transfer/files/<id>/<name> 实际副本
 *
 * 主进程实现见 src/main/transferHub.ts，IPC 见 src/main/ipc/transfer.ts。
 */

export type TransferKind = 'file' | 'folder';

/** 中转站里的一条内容。 */
export interface TransferItem {
  /** crypto.randomUUID() */
  id: string;
  /** 落盘后的文件名（已做非法字符清洗） */
  name: string;
  kind: TransferKind;
  /** 字节数；文件夹为递归合计 */
  size: number;
  /** 加入中转站的时间戳（ms） */
  createdAt: number;
  /** 复制来源的绝对路径；局域网上传的条目为空字符串 */
  originalPath: string;
  /** 中转站内的绝对路径 */
  storedPath: string;
  /** 小写扩展名（含点）；文件夹为空字符串 */
  ext: string;
  /** 是否可以用图片预览（png/jpg/gif/webp/bmp/ico/avif） */
  isImage: boolean;
  /** 列表缩略图（data URL，长边约 96；只有图片有） */
  thumb?: string;
  /** 放大预览图（data URL，长边约 1280；只有图片有） */
  preview?: string;
  /** 原始文件是否还在；局域网上传或站内新建文件夹为 undefined */
  sourceExists?: boolean;
  /** 是否收藏 */
  favorite?: boolean;
  /** 用户标签（最多 8 个） */
  tags?: string[];
  /** 软删除时间；有值表示在回收站 */
  deletedAt?: number;
  /** 最近一次打开/预览时间 */
  lastOpenedAt?: number;
  /** 手动排序权重（越大越靠前）；未设置时按创建时间 */
  order?: number;
}

/** 局域网服务状态。 */
export interface TransferShareState {
  running: boolean;
  /** 手机/另一台电脑能打开的地址（已带 token）；没有局域网地址时为空数组 */
  urls: string[];
  port: number;
  token: string;
  /** 令牌到期时间（ms）；0 表示未运行 */
  expiresAt: number;
}

/** 开启服务后的返回值。 */
export interface TransferStartResult {
  urls: string[];
  port: number;
  token: string;
  expiresAt: number;
}

/** 一批复制里被跳过的项（同名同大小已在站内）。 */
export interface TransferAddSkip {
  name: string;
  reason: string;
}

export interface TransferAddResult {
  added: TransferItem[];
  skipped: TransferAddSkip[];
  failed: TransferAddSkip[];
  cancelled?: boolean;
}

/** 复制进度（主进程广播，独立窗口与随身窗口都能收到）。 */
export interface TransferProgress {
  batchId: string;
  phase: 'copying' | 'done' | 'cancelled' | 'error';
  name: string;
  index: number;
  total: number;
  bytes: number;
  totalBytes: number;
}

/** 容量与回收站统计。 */
export interface TransferUsage {
  activeCount: number;
  activeSize: number;
  trashCount: number;
  trashSize: number;
  autoCleanDays: number;
}

export interface TransferConfig {
  /** 回收站自动清理天数；0 表示不自动清理 */
  autoCleanDays: number;
  /** 中转站文件副本的保存目录；空字符串表示随应用数据目录 */
  storageDir: string;
}

/** 复制哪一种路径。 */
export type TransferCopyTarget = 'stored' | 'original';

/** 本机文件浏览里的一个入口。 */
export interface TransferRoot {
  name: string;
  path: string;
  kind: 'home' | 'desktop' | 'downloads' | 'documents' | 'pictures' | 'drive';
}

/** 本机文件浏览的一行。 */
export interface TransferBrowseEntry {
  name: string;
  path: string;
  kind: TransferKind;
  size: number;
  modifiedAt: number;
  ext: string;
  isImage: boolean;
  /** 图片缩略图（data URL；文件夹里也能直接预览） */
  thumb?: string;
}

export interface TransferBrowseResult {
  path: string;
  parent: string | null;
  entries: TransferBrowseEntry[];
  /** 目录总项数 */
  total: number;
  /** 本次返回的起始下标 */
  offset: number;
  /** 是否还有下一页 */
  hasMore: boolean;
}

/**
 * 渲染层假定 window.bsub 上可用的方法。
 * 主进程侧 IPC channel 与这里一一对应（transfer:*）。
 */
export interface TransferApi {
  transferList: () => Promise<Result<TransferItem[]>>;
  /** 把条目复制到笔记附件并新建一篇笔记。 */
  transferToMemo: (id: string) => Promise<Result<{ memo: MemoItem }>>;
  /** 把条目复制到笔记附件并新建一个白板（图片会生成图片元素）。 */
  transferToWhiteboard: (id: string) => Promise<Result<{ whiteboard: WhiteboardMeta; link: string }>>;
  transferAdd: (
    paths: string[],
    options?: { batchId?: string; allowDuplicate?: boolean }
  ) => Promise<Result<TransferAddResult>>;
  transferCancel: (batchId: string) => Promise<Result<boolean>>;
  transferTrashList: () => Promise<Result<TransferItem[]>>;
  transferRestore: (id: string) => Promise<Result<boolean>>;
  transferPurge: (id: string) => Promise<Result<boolean>>;
  transferTrashClear: () => Promise<Result<boolean>>;
  transferUsage: () => Promise<Result<TransferUsage>>;
    transferConfig: () => Promise<Result<TransferConfig>>;
    transferSetConfig: (autoCleanDays: number) => Promise<Result<TransferConfig>>;
    /** 选择新的中转站存储目录；传 null 恢复默认（随数据目录）。 */
    transferSetStorageDir: (dir: string | null) => Promise<Result<TransferConfig>>;
    /** 只弹目录选择框，不迁移。 */
    transferPickStorageDir: () => Promise<Result<{ canceled: boolean; dir?: string }>>;
    /** 按界面顺序重排（ids 从新到旧/从上到下）。 */
    transferReorder: (ids: string[]) => Promise<Result<boolean>>;
    /** 把文件/文件夹移动到另一个中转站文件夹。 */
    transferMovePath: (sourcePath: string, targetDir: string) => Promise<Result<string>>;
  transferToggleFavorite: (id: string) => Promise<Result<boolean>>;
  transferSetTags: (id: string, tags: string[]) => Promise<Result<string[]>>;
  transferDuplicate: (id: string) => Promise<Result<TransferItem>>;
  transferAddImage: (dataUrl: string, name?: string) => Promise<Result<TransferItem>>;
  /** 读取系统剪贴板：文件拖放列表 / 图片；返回本批加入结果。 */
  transferPasteClipboard: () => Promise<Result<TransferAddResult>>;
  transferRemovePath: (path: string) => Promise<Result<boolean>>;
  transferStartDrag: (id: string) => Promise<Result<boolean>>;
  transferStartDragPath: (path: string) => Promise<Result<boolean>>;
  /** 在中转站里新建一个空文件夹（返回新条目）。 */
  transferCreateFolder: (name?: string) => Promise<Result<TransferItem>>;
  /** 重命名中转站条目；只改副本，不动原文件。 */
  transferRename: (id: string, name: string) => Promise<Result<TransferItem>>;
  /** 在指定目录下新建文件夹，返回新目录的绝对路径。 */
  transferMkdir: (parentPath: string) => Promise<Result<string>>;
  /** 重命名任意本机路径（本机文件浏览用），返回新路径。 */
  transferRenamePath: (target: string, name: string) => Promise<Result<string>>;
  transferPickFiles: () => Promise<Result<TransferItem[]>>;
  transferPickFolder: () => Promise<Result<TransferItem[]>>;
  /** 只弹选择框，返回路径；由渲染层统一走带进度的 transferAdd。 */
  transferPickPaths: (kind: 'files' | 'folder') => Promise<Result<string[]>>;
  transferOpenRoot: () => Promise<Result<boolean>>;
  transferTouch: (id: string) => Promise<Result<boolean>>;
  transferReveal: (id: string) => Promise<Result<boolean>>;
  transferOpen: (id: string) => Promise<Result<boolean>>;
  /** target 省略时复制暂存路径（兼容只传 id 的实现） */
  transferCopyPath: (id: string, target?: TransferCopyTarget) => Promise<Result<boolean>>;
  transferRemove: (id: string) => Promise<Result<boolean>>;
  transferClear: () => Promise<Result<boolean>>;
  transferStartShare: () => Promise<Result<TransferStartResult>>;
  /** 更换局域网令牌并重启服务（旧地址立即失效）。 */
  transferRotateShare: () => Promise<Result<TransferStartResult>>;
  transferStopShare: () => Promise<Result<boolean>>;
  transferShareState: () => Promise<Result<TransferShareState>>;
  transferShareQr: (url: string) => Promise<Result<{ dataUrl: string }>>;
  transferRoots: () => Promise<Result<TransferRoot[]>>;
  transferBrowse: (
    path?: string,
    offset?: number,
    limit?: number
  ) => Promise<Result<TransferBrowseResult>>;
  transferPreviewPath: (path: string) => Promise<Result<{ dataUrl: string } | null>>;
  transferOpenPath: (path: string) => Promise<Result<boolean>>;
  transferRevealPath: (path: string) => Promise<Result<boolean>>;
  onTransferChanged: (cb: () => void) => () => void;
  onTransferProgress: (cb: (progress: TransferProgress) => void) => () => void;
  /** 自绘顶栏用；未接线时渲染层退回 window.close() / 不显示最小化。 */
  transferMinimize?: () => Promise<Result<boolean>>;
  transferClose?: () => Promise<Result<boolean>>;
  /** 已有 API：拖入文件取真实路径（webUtils.getPathForFile）。 */
  filePath?: (file: File) => string;
}
