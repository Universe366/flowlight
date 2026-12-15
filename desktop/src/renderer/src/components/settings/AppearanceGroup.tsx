import { Monitor, Moon, Sun } from 'lucide-react';
import type { AppSettings, ThemeMode } from '../../../../shared/types';
import { COLOR_SCHEMES } from '../../../../shared/colorSchemes';
import { SettingsSection } from './SettingsSection';

type General = AppSettings['general'];

interface Props {
  value: General;
  onChange: (patch: Partial<General>) => void;
}

const THEMES: Array<{ id: ThemeMode; label: string; desc: string; icon: typeof Sun }> = [
  { id: 'system', label: '跟随系统', desc: '随 Windows 深浅色切换', icon: Monitor },
  { id: 'light', label: '浅色', desc: '明亮、适合白天', icon: Sun },
  { id: 'dark', label: '深色', desc: '低亮度、适合夜间', icon: Moon }
];

/** 外观：只留主题、强调色、密度。 */
export function AppearanceGroup({ value, onChange }: Props) {
  return (
    <>
      <SettingsSection title="外观" defaultOpen>
        <div className="settings-group-desc">
          只保留最常用的几项：深浅色、强调色、密度；更细的圆角、字号与动效放在「高级外观」。
        </div>

        <div className="settings-label">主题</div>
        <div className="appearance-theme-grid">
          {THEMES.map((theme) => {
            const Icon = theme.icon;
            const active = value.theme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                className={`appearance-theme-card${active ? ' is-active' : ''}`}
                aria-pressed={active}
                aria-label={`主题：${theme.label}`}
                onClick={() => onChange({ theme: theme.id })}
              >
                <span className={`appearance-theme-preview is-${theme.id}`} aria-hidden>
                  <Icon size={14} />
                </span>
                <span className="appearance-theme-name">{theme.label}</span>
                <span className="appearance-theme-desc">{theme.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="settings-hint">
          深色主题会同时应用到内置网页；浅色/跟随系统同理，不需要单独再开网页深色。
        </div>

        <div className="settings-label">界面配色</div>
        <div className="settings-swatches">
          {COLOR_SCHEMES.filter((scheme) => scheme.id !== 'custom').map((scheme) => {
            const active = (value.colorScheme || 'custom') === scheme.id;
            return (
              <button
                key={scheme.id}
                type="button"
                className={`settings-swatch${active ? ' is-active' : ''}`}
                title={scheme.label}
                onClick={() => onChange({ colorScheme: scheme.id })}
              >
                <span
                  className="settings-swatch-dot"
                  style={{
                    background:
                      scheme.id === 'custom'
                        ? `linear-gradient(135deg, ${scheme.light.accent}, ${scheme.dark.accent})`
                        : scheme.light.accent
                  }}
                />
                <span>{scheme.label}</span>
              </button>
            );
          })}
        </div>

        <div className="settings-label">界面密度</div>
        <div className="appearance-segment">
          {([
            ['comfortable', '舒适'],
            ['compact', '紧凑']
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={(value.density || 'comfortable') === id ? 'is-active' : ''}
              aria-pressed={(value.density || 'comfortable') === id}
              onClick={() => onChange({ density: id })}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="settings-label">材质</div>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={value.uiGlass !== false}
            onChange={(event) => onChange({ uiGlass: event.target.checked })}
          />
          液态玻璃（半透明模糊）
        </label>
        <div className="settings-hint">
          对侧栏、设置页、浮层与起始页生效；浏览器顶栏保持实色，避免和网页内容割裂。低配设备或文字发糊时可关闭。
        </div>

        <label className="settings-check">
          <input
            type="checkbox"
            checked={value.verticalTabs === true}
            onChange={(event) => onChange({ verticalTabs: event.target.checked })}
          />
          垂直标签栏（标签放到左侧）
        </label>


      </SettingsSection>

      <SettingsSection title="高级外观" defaultOpen={false}>
        <div className="settings-group-desc">
          这些会影响整个界面。默认值已经够用，只有在需要微调或降低动效时才动。
        </div>
        <label className="settings-range">
          <span>界面圆角</span>
          <input
            type="range"
            min={6}
            max={24}
            step={1}
            value={value.uiRadius ?? 14}
            onChange={(event) => onChange({ uiRadius: Number(event.target.value) })}
          />
          <span>{value.uiRadius ?? 14}px</span>
        </label>
        <label className="settings-range">
          <span>界面字号</span>
          <input
            type="range"
            min={80}
            max={160}
            step={5}
            value={Math.round((value.fontScale ?? 1) * 100)}
            onChange={(event) => onChange({ fontScale: Number(event.target.value) / 100 })}
          />
          <span>{Math.round((value.fontScale ?? 1) * 100)}%</span>
        </label>
        <label className="settings-check">
          <input
            type="checkbox"
            checked={value.uiMotion !== false}
            onChange={(event) => onChange({ uiMotion: event.target.checked })}
          />
          界面动效
        </label>
        <div className="settings-hint">
          关闭动效会同时影响侧栏、菜单和过渡动画；低配设备或减少动态干扰时可以关。
        </div>
      </SettingsSection>
    </>
  );
}
