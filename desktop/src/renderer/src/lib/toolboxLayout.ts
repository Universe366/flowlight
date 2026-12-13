/** 小工具侧栏的顺序与隐藏状态：纯函数，便于单测。 */

/** 把保存的顺序和当前实际存在的工具合并：未知项丢掉，新工具按默认顺序补到末尾。 */
export function normalizeToolOrder(saved: string[], available: string[]): string[] {
  const present = new Set(available);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of saved) {
    if (!present.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  for (const id of available) {
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/** 把 dragged 移动到 target 前面/后面；返回新的完整顺序。 */
export function moveToolInOrder(
  order: string[],
  available: string[],
  dragged: string,
  target: string,
  after: boolean
): string[] {
  const current = normalizeToolOrder(order, available);
  if (dragged === target) return current;
  const without = current.filter((id) => id !== dragged);
  const index = without.indexOf(target);
  if (index < 0) return current;
  without.splice(index + (after ? 1 : 0), 0, dragged);
  return without;
}
