export interface DataRootChoiceInput {
  /** 安装目录下的 data 是否已经包含可用数据 */
  installHasData: boolean;
  /** 旧 userData 是否包含可用数据 */
  originalHasData: boolean;
  /** 用户此前选择过暂不迁移，旧目录里有跳过标记 */
  skipMarker: boolean;
  originalUserData: string;
  installDataDir: string;
}

export interface DataRootChoice {
  root: string;
  pendingMigration: { from: string; to: string } | null;
}

/**
 * 已打包环境下（且安装目录可写）的数据根目录决策：
 * - 安装目录 data 已有数据 → 使用安装目录；
 * - 旧数据存在且未跳过迁移 → 本次先用旧目录，启动后弹窗确认迁移；
 * - 旧数据存在但用户选过暂不迁移 → 继续使用旧目录；
 * - 都没有数据 → 新安装，使用安装目录 data。
 */
export function chooseDataRoot(input: DataRootChoiceInput): DataRootChoice {
  if (input.installHasData) return { root: input.installDataDir, pendingMigration: null };
  if (input.originalHasData && !input.skipMarker) {
    return {
      root: input.originalUserData,
      pendingMigration: { from: input.originalUserData, to: input.installDataDir }
    };
  }
  if (input.originalHasData && input.skipMarker) {
    return { root: input.originalUserData, pendingMigration: null };
  }
  return { root: input.installDataDir, pendingMigration: null };
}
