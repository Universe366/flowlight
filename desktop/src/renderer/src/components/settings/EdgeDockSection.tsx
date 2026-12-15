import type { AppSettings, CompanionViewId } from '../../../../shared/types';
import { COMPANION_VIEW_DEFS, DEFAULT_COMPANION_VIEW_ORDER } from '../../../../shared/companionViews';
import {
  USAGE_PROFILES,
  usageProfileOf,
  usageProfilePatch
} from '../../../../shared/usageProfile';
import { SettingsSection } from './SettingsSection';

interface Props {
  value: AppSettings['general'];
  onChange: (patch: Partial<AppSettings['general']>) => void;
}

const EDGE_OPTIONS: Array<{ id: AppSettings['general']['companionDockEdge']; label: string }> = [
  { id: 'left', label: '左边' },
  { id: 'right', label: '右边' },
  { id: 'top', label: '上边' },
  { id: 'bottom', label: '下边' }
];

const VIEW_LABELS: Record<CompanionViewId, string> = Object.fromEntries(
  COMPANION_VIEW_DEFS.map((item) => [item.id, item.label])
) as Record<CompanionViewId, string>;

/** 随身窗口 + 贴边图标：同一时刻只出现一个边缘入口，用“使用方式”预设切换重心。 */
export function EdgeDockSection({ value, onChange }: Props) {
  const companionDock = value.companionEdgeDock !== false;
  const profile = usageProfileOf(value);
  const current = USAGE_PROFILES.find((item) => item.id === profile) || USAGE_PROFILES[2];
  const viewOrder = value.companionViewOrder?.length
    ? value.companionViewOrder
    : DEFAULT_COMPANION_VIEW_ORDER;
  const hiddenViews = value.companionHiddenViews || [];
  const visibleCount = viewOrder.filter((id) => !hiddenViews.includes(id)).length;

  const toggleView = (id: CompanionViewId, checked: boolean) => {
    const next = checked
      ? hiddenViews.filter((item) => item !== id)
      : [...hiddenViews, id];
    if (viewOrder.every((item) => next.includes(item))) return;
    onChange({ companionHiddenViews: next });
  };

  const moveView = (index: number, delta: number) => {
    const next = [...viewOrder];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange({ companionViewOrder: next });
  };

  return (
    <>
      <SettingsSection title="使用方式" defaultOpen>
        <div className="settings-group-desc">
          先选一个重心：主窗口优先以主窗口为家，随身优先以贴边小窗口为家。两种模式共用同一套浏览器、对话与设置。
        </div>
        <div className="settings-inline">
          {USAGE_PROFILES.filter((item) => item.id !== 'custom').map((item) => (
            <button
              key={item.id}
              type="button"
              className={`mini-btn${profile === item.id ? ' primary' : ''}`}
              onClick={() => onChange(usageProfilePatch(item.id))}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="settings-hint">{current.description}</div>
      </SettingsSection>

      <SettingsSection title="随身窗口" defaultOpen>
        <div className="settings-group-desc">
          贴边图标单击或按 Ctrl+Alt+C 打开；右上角关闭会收进屏幕边缘，不会退出。窗口大小和位置会记住，置顶在窗口标题栏切换。
        </div>
        <div className="settings-inline">
          <button
            className="mini-btn primary"
            type="button"
            onClick={() => void window.bsub.companionOpen?.()}
          >
            打开随身窗口
          </button>
        </div>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={companionDock}
            onChange={(event) => onChange({ companionEdgeDock: event.target.checked })}
          />
          贴边收起为细边
        </label>
        <div className="settings-hint">
          打开后，把随身窗口拖到屏幕任意一边松手就会收起成一条细边；鼠标移到细边上滑出，移开自动收回。
        </div>
        <div className="settings-label">默认停靠边</div>
        <div className="settings-inline">
          <select
            className="settings-input"
            aria-label="随身窗口停靠边"
            value={value.companionDockEdge}
            disabled={!companionDock}
            onChange={(event) =>
              onChange({
                companionDockEdge: event.target.value as AppSettings['general']['companionDockEdge']
              })
            }
          >
            {EDGE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="settings-hint">
          标题栏「贴边」和 Ctrl+Alt+C 按这条边收起；拖到别的边缘松手会贴过去，并记住新的边。
          四边都支持，左右最顺手，上下建议在任务栏自动隐藏时使用。
        </div>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={value.companionRestoreTabs !== false}
            onChange={(event) => onChange({ companionRestoreTabs: event.target.checked })}
          />
          恢复上次的随身标签页
        </label>
        <div className="settings-hint">
          关闭后每次打开随身窗口都从对话页开始；缩放会按站点记住。
        </div>
        <div className="settings-label">显示的功能与顺序</div>
        <div className="settings-hint">
          勾选要显示的功能，至少保留一个；箭头调整顺序，也可以直接在随身窗口标题栏拖动。
        </div>
        {viewOrder.map((id, index) => (
          <div className="settings-inline" key={id}>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={!hiddenViews.includes(id)}
                disabled={!hiddenViews.includes(id) && visibleCount <= 1}
                onChange={(event) => toggleView(id, event.target.checked)}
              />
              {VIEW_LABELS[id]}
            </label>
            <button
              type="button"
              className="mini-btn"
              disabled={index === 0}
              title="上移"
              onClick={() => moveView(index, -1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="mini-btn"
              disabled={index === viewOrder.length - 1}
              title="下移"
              onClick={() => moveView(index, 1)}
            >
              ↓
            </button>
          </div>
        ))}
      </SettingsSection>

      <SettingsSection title="文件中转站与小工具" defaultOpen={false}>
        <div className="settings-group-desc">
          中转站把文件/文件夹复制到应用自己的暂存目录，之后不用再回原路径找；同一 WiFi 下还能用手机或另一台电脑上传下载。
        </div>
        <div className="settings-inline">
          <button
            type="button"
            className="mini-btn"
            onClick={() => void window.bsub.openTransferWindow?.()}
          >
            打开文件中转站
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => void window.bsub.openToolboxWindow?.()}
          >
            打开小工具
          </button>
        </div>
        <div className="settings-hint">
          小工具包含计算器、转盘、随机数、骰子、硬币和密码生成；可以保存自己的转盘选项，后续还会支持更多自定义工具。
        </div>
      </SettingsSection>

      <SettingsSection title="交互说明" defaultOpen={false}>
        <ul className="settings-hint">
          <li>随身窗口是唯一的贴边入口：拖动到屏幕边缘松手，或点标题栏「贴边」。</li>
          <li>贴边收起后：鼠标移到细边呼出，移开收回；Ctrl+Alt+C 呼出/收起。</li>
          <li>标题栏关闭 = 收进细边；只有关掉「贴边收起」时才会真正关闭窗口。</li>
          <li>顶部视图标签可拖动排序、右键隐藏；右上角「…」管理菜单可显示/隐藏视图。</li>
          <li>网页、对话都在同一个随身窗口里；资料库与设置仍从托盘或主窗口进入。</li>
        </ul>
      </SettingsSection>
    </>
  );
}
