import { describe, expect, it } from 'vitest';
import { searchSettingsItems, SETTINGS_GROUPS, SETTINGS_SEARCH_ITEMS } from './registry';

describe('settings registry', () => {
  it('分组 id 与标签唯一', () => {
    const ids = SETTINGS_GROUPS.map((group) => group.id);
    const labels = SETTINGS_GROUPS.map((group) => group.label);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('设置项注册表 id 唯一、分组有效且可搜索', () => {
    const ids = SETTINGS_SEARCH_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(SETTINGS_GROUPS.map((group) => group.id));
    for (const item of SETTINGS_SEARCH_ITEMS) {
      expect(groups.has(item.group)).toBe(true);
    }
    expect(searchSettingsItems('默认浏览器').some((item) => item.id === 'default-browser')).toBe(true);
    expect(searchSettingsItems('分类存储').some((item) => item.id === 'storage-categories')).toBe(true);
    expect(searchSettingsItems('')).toEqual([]);
  });

  it('导航分组连续，且每个分组都有页面', () => {
    const navGroups = SETTINGS_GROUPS.map((group) => group.navGroup);
    const seen = new Set<string>();
    let last = '';
    for (const name of navGroups) {
      if (name !== last) {
        expect(seen.has(name)).toBe(false);
        seen.add(name);
        last = name;
      }
    }
    for (const name of seen) {
      expect(SETTINGS_GROUPS.some((group) => group.navGroup === name)).toBe(true);
    }
  });
});
