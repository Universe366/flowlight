import { describe, expect, it } from 'vitest';
import { moveToolInOrder, normalizeToolOrder } from './toolboxLayout';

describe('toolboxLayout', () => {
  it('keeps saved order and appends new tools', () => {
    expect(normalizeToolOrder(['b', 'a'], ['a', 'b', 'c'])).toEqual(['b', 'a', 'c']);
    expect(normalizeToolOrder(['gone', 'a', 'a'], ['a', 'b'])).toEqual(['a', 'b']);
  });

  it('moves a tool before or after the target', () => {
    const available = ['a', 'b', 'c'];
    expect(moveToolInOrder([], available, 'c', 'a', false)).toEqual(['c', 'a', 'b']);
    expect(moveToolInOrder([], available, 'a', 'c', true)).toEqual(['b', 'c', 'a']);
    expect(moveToolInOrder([], available, 'a', 'a', true)).toEqual(['a', 'b', 'c']);
  });
});
