import { useEffect, useRef, useState } from 'react';
import { hexToRgb, hslToRgb, rgbToHex, rgbToHsl, type HSL, type RGB } from '../../../../../shared/color';

interface AdjustPanelProps {
  hex: string;
  onChange: (hex: string) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface NumberFieldProps {
  value: number;
  min: number;
  max: number;
  label: string;
  onCommit: (value: number) => void;
}

/** 数字输入只在失焦 / Enter 时提交，避免受控输入打断连续输入。 */
function NumberField({ value, min, max, label, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const editing = useRef(false);

  useEffect(() => {
    if (!editing.current) setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const next = clamp(parsed, min, max);
    setDraft(String(next));
    onCommit(next);
  };

  return (
    <input
      className="cc-number"
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft}
      aria-label={label}
      title={label}
      onFocus={() => {
        editing.current = true;
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        editing.current = false;
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          setDraft(String(value));
          editing.current = false;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

const RGB_CHANNELS: Array<{ key: keyof RGB; label: string }> = [
  { key: 'r', label: 'R' },
  { key: 'g', label: 'G' },
  { key: 'b', label: 'B' }
];

const HSL_CHANNELS: Array<{ key: keyof HSL; label: string; max: number }> = [
  { key: 'h', label: 'H', max: 360 },
  { key: 's', label: 'S', max: 100 },
  { key: 'l', label: 'L', max: 100 }
];

/** 当前颜色的 RGB / HSL 精确调整，滑杆与数字输入双向同步。 */
export function AdjustPanel({ hex, onChange }: AdjustPanelProps) {
  const rgb = hexToRgb(hex);
  const hsl = rgbToHsl(rgb);

  const updateRgb = (key: keyof RGB, value: number) => {
    const next: RGB = { ...rgb, [key]: value };
    onChange(rgbToHex(next));
  };

  const updateHsl = (key: keyof HSL, value: number) => {
    const next: HSL = { ...hsl, [key]: value };
    onChange(rgbToHex(hslToRgb(next)));
  };

  return (
    <div className="cc-adjust">
      <div className="cc-adjust-group">
        <span className="cc-adjust-title">RGB</span>
        {RGB_CHANNELS.map((channel) => {
          const value = Math.round(rgb[channel.key]);
          return (
            <div className="cc-adjust-row" key={channel.key}>
              <span className="cc-adjust-label">{channel.label}</span>
              <input
                type="range"
                min={0}
                max={255}
                step={1}
                value={value}
                aria-label={'RGB ' + channel.label + ' 滑杆'}
                title={'RGB ' + channel.label + '：' + value}
                onChange={(event) => updateRgb(channel.key, Number(event.target.value))}
              />
              <NumberField
                value={value}
                min={0}
                max={255}
                label={'RGB ' + channel.label + ' 数值'}
                onCommit={(next) => updateRgb(channel.key, next)}
              />
            </div>
          );
        })}
      </div>
      <div className="cc-adjust-group">
        <span className="cc-adjust-title">HSL</span>
        {HSL_CHANNELS.map((channel) => {
          const value = Math.round(hsl[channel.key]);
          return (
            <div className="cc-adjust-row" key={channel.key}>
              <span className="cc-adjust-label">{channel.label}</span>
              <input
                type="range"
                min={0}
                max={channel.max}
                step={1}
                value={value}
                aria-label={'HSL ' + channel.label + ' 滑杆'}
                title={'HSL ' + channel.label + '：' + value}
                onChange={(event) => updateHsl(channel.key, Number(event.target.value))}
              />
              <NumberField
                value={value}
                min={0}
                max={channel.max}
                label={'HSL ' + channel.label + ' 数值'}
                onCommit={(next) => updateHsl(channel.key, next)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
