import { describe, expect, it } from 'vitest';
import { usageProfileOf, usageProfilePatch } from './usageProfile';

describe('usageProfile', () => {
  it('识别完整浏览器与随身助手（默认就是完整浏览器）', () => {
    expect(usageProfileOf({ startSurface: 'main', companionEdgeDock: true })).toBe('full');
    expect(usageProfileOf({ startSurface: 'companion', companionEdgeDock: true })).toBe('companion');
  });

  it('关掉贴边或组合不一致时归为自定义', () => {
    expect(usageProfileOf({ startSurface: 'main', companionEdgeDock: false })).toBe('custom');
    expect(usageProfileOf({ startSurface: 'companion', companionEdgeDock: false })).toBe('custom');
  });

  it('预设只写启动面与贴边，不碰其他开关', () => {
    expect(usageProfilePatch('companion')).toEqual({
      startSurface: 'companion',
      companionEdgeDock: true
    });
    expect(usageProfilePatch('full')).toEqual({
      startSurface: 'main',
      companionEdgeDock: true
    });
    expect(usageProfilePatch('custom')).toEqual({});
  });
});
