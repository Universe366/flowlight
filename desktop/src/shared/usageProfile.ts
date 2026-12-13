import type { AppSettings } from './types';

/**
 * 三种使用方式：用预设代替让用户理解一堆开关。
 * 只描述“启动面 + 是否贴边”两件事；其他开关保持用户自己的选择。
 */
export type UsageProfile = 'full' | 'companion' | 'custom';

export interface UsageProfileMeta {
  id: UsageProfile;
  label: string;
  description: string;
}

export const USAGE_PROFILES: UsageProfileMeta[] = [
  {
    id: 'full',
    label: '完整浏览器',
    description: '启动进主窗口；标签、资料库和设置都在这里，随身窗口按需打开。'
  },
  {
    id: 'companion',
    label: '随身助手',
    description: '启动直接进随身窗口；主窗口只在需要配模型、管资料时按需加载。'
  },
  {
    id: 'custom',
    label: '自定义',
    description: '当前是自定义组合；点上面两项可以一键切回预设。'
  }
];

/** 从设置反推当前使用方式：不额外存状态，避免预设和开关打架。 */
export function usageProfileOf(general: Pick<AppSettings['general'], 'startSurface' | 'companionEdgeDock'>): UsageProfile {
  if (general.companionEdgeDock === false) return 'custom';
  return general.startSurface === 'companion' ? 'companion' : 'full';
}

export function usageProfilePatch(profile: UsageProfile): Partial<AppSettings['general']> {
  if (profile === 'companion') return { startSurface: 'companion', companionEdgeDock: true };
  if (profile === 'full') return { startSurface: 'main', companionEdgeDock: true };
  return {};
}
