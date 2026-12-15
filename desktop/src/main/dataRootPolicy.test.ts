import { describe, expect, it } from 'vitest';
import { chooseDataRoot } from './dataRootPolicy';

const base = {
  installHasData: false,
  originalHasData: false,
  skipMarker: false,
  originalUserData: 'C:\\Users\\a\\AppData\\Roaming\\shizi',
  installDataDir: 'D:\\Apps\\Shizi\\data'
};

describe('chooseDataRoot', () => {
  it('新安装使用安装目录 data', () => {
    expect(chooseDataRoot(base)).toEqual({ root: base.installDataDir, pendingMigration: null });
  });

  it('安装目录已有数据时优先使用安装目录，不再提示迁移', () => {
    expect(chooseDataRoot({ ...base, installHasData: true, originalHasData: true })).toEqual({
      root: base.installDataDir,
      pendingMigration: null
    });
  });

  it('旧数据存在时本次先用旧目录并排队迁移', () => {
    expect(chooseDataRoot({ ...base, originalHasData: true })).toEqual({
      root: base.originalUserData,
      pendingMigration: { from: base.originalUserData, to: base.installDataDir }
    });
  });

  it('用户选择暂不迁移后继续用旧目录且不再提示', () => {
    expect(chooseDataRoot({ ...base, originalHasData: true, skipMarker: true })).toEqual({
      root: base.originalUserData,
      pendingMigration: null
    });
  });
});
