import type { Result } from './types';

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
}

/** 局域网服务状态。 */
export interface TransferShareState {
  running: boolean;
  /** 手机/另一台电脑能打开的地址（已带 token）；没有局域网地址时为空数组 */
  urls: string[];
  port: number;
  token: string;
}

/** 开启服务后的返回值。 */
export interface TransferStartResult {
  urls: string[];
  port: number;
  token: string;
}

/** 复制哪一种路径。 */
export type TransferCopyTarget = 'stored' | 'original';

/** 本机文件浏览里的一个入口。 */
export interface TransferRoot {
  name: string;
  path: string;
  kind: 'home' | 'desktop' | 'downloads' | 'documents' | 'pictures';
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
}

export interface TransferBrowseResult {
  path: string;
  parent: string | null;
  entries: TransferBrowseEntry[];
}

/**
 * 渲染层假定 window.bsub 上可用的方法。
 * 主进程侧 IPC channel 与这里一一对应（transfer:*）。
 */
export interface TransferApi {
  transferList: () => Promise<Result<TransferItem[]>>;
  transferAdd: (paths: string[]) => Promise<Result<TransferItem[]>>;
  transferPickFiles: () => Promise<Result<TransferItem[]>>;
  transferPickFolder: () => Promise<Result<TransferItem[]>>;
  transferReveal: (id: string) => Promise<Result<boolean>>;
  transferOpen: (id: string) => Promise<Result<boolean>>;
  /** target 省略时复制暂存路径（兼容只传 id 的实现） */
  transferCopyPath: (id: string, target?: TransferCopyTarget) => Promise<Result<boolean>>;
  transferRemove: (id: string) => Promise<Result<boolean>>;
  transferClear: () => Promise<Result<boolean>>;
  transferStartShare: () => Promise<Result<TransferStartResult>>;
  transferStopShare: () => Promise<Result<boolean>>;
  transferShareState: () => Promise<Result<TransferShareState>>;
  transferShareQr: (url: string) => Promise<Result<{ dataUrl: string }>>;
  transferRoots: () => Promise<Result<TransferRoot[]>>;
  transferBrowse: (path?: string) => Promise<Result<TransferBrowseResult>>;
  transferPreviewPath: (path: string) => Promise<Result<{ dataUrl: string } | null>>;
  transferOpenPath: (path: string) => Promise<Result<boolean>>;
  transferRevealPath: (path: string) => Promise<Result<boolean>>;
  onTransferChanged: (cb: () => void) => () => void;
  /** 自绘顶栏用；未接线时渲染层退回 window.close() / 不显示最小化。 */
  transferMinimize?: () => Promise<Result<boolean>>;
  transferClose?: () => Promise<Result<boolean>>;
  /** 已有 API：拖入文件取真实路径（webUtils.getPathForFile）。 */
  filePath?: (file: File) => string;
}
