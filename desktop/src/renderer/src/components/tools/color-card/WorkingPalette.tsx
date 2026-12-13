import { useState } from 'react';
import { Copy, Lock, Plus, RotateCcw, Shuffle, Trash2, Unlock, X } from 'lucide-react';
import {
  COLOR_BLINDNESS_LABELS,
  HARMONY_LABELS,
  hexToRgb,
  rgbToHex,
  simulateColorBlindness,
  type ColorBlindness,
  type HarmonyScheme
} from '../../../../../shared/color';
import type { WorkingColor } from './model';

interface WorkingPaletteProps {
  colors: WorkingColor[];
  count: number;
  scheme: HarmonyScheme;
  simulation: ColorBlindness;
  maxCount: number;
  onCountChange: (value: number) => void;
  onSchemeChange: (value: HarmonyScheme) => void;
  onSimulationChange: (value: ColorBlindness) => void;
  onRandomize: () => void;
  onRestore: () => void;
  onClear: () => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onToggleLock: (id: string) => void;
  onSelect: (color: string) => void;
  onCopy: (value: string, label?: string) => void;
  onReorder: (from: number, to: number) => void;
  onSave: () => void;
}

/** 可编辑工作色板：锁定、随机、拖拽排序、增删、色盲模拟预览。 */
export function WorkingPalette({
  colors,
  count,
  scheme,
  simulation,
  maxCount,
  onCountChange,
  onSchemeChange,
  onSimulationChange,
  onRandomize,
  onRestore,
  onClear,
  onAdd,
  onRemove,
  onToggleLock,
  onSelect,
  onCopy,
  onReorder,
  onSave
}: WorkingPaletteProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const resetDrag = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  const handleDrop = (index: number) => {
    if (dragIndex !== null) onReorder(dragIndex, index);
    resetDrag();
  };

  return (
    <section className="cc-card cc-work">
      <header className="cc-card-head">
        <span>
          <Shuffle size={14} /> 工作色板
        </span>
        <div className="cc-inline">
          <select
            value={scheme}
            aria-label="配色方案"
            onChange={(event) => onSchemeChange(event.target.value as HarmonyScheme)}
          >
            {(Object.keys(HARMONY_LABELS) as HarmonyScheme[]).map((id) => (
              <option key={id} value={id}>
                {HARMONY_LABELS[id]}
              </option>
            ))}
          </select>
          <label className="cc-range">
            {count} 色
            <input
              type="range"
              min={2}
              max={10}
              value={count}
              aria-label="生成颜色数量"
              onChange={(event) => onCountChange(Number(event.target.value))}
            />
          </label>
        </div>
      </header>
      <p className="cc-hint">点色块设为当前色，锁定的颜色在随机时保持不变；拖动色块可排序，空格键随机生成。</p>
      {colors.length ? (
        <div className="cc-work-grid">
          {colors.map((item, index) => (
            <div
              key={item.id}
              className={
                'cc-work-item' +
                (item.locked ? ' is-locked' : '') +
                (dragIndex === index ? ' is-dragging' : '') +
                (overIndex === index && dragIndex !== null && dragIndex !== index ? ' is-over' : '')
              }
              draggable
              onDragStart={(event) => {
                setDragIndex(index);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(index));
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                if (overIndex !== index) setOverIndex(index);
              }}
              onDrop={(event) => {
                event.preventDefault();
                handleDrop(index);
              }}
              onDragEnd={resetDrag}
            >
              <button
                type="button"
                className="cc-work-color"
                style={{ background: item.color }}
                title={'设为当前颜色 ' + item.color}
                aria-label={'设为当前颜色 ' + item.color}
                onClick={() => onSelect(item.color)}
              />
              <div className="cc-work-tools">
                <button
                  type="button"
                  className="cc-work-icon"
                  aria-pressed={item.locked}
                  title={item.locked ? '解锁颜色 ' + item.color : '锁定颜色 ' + item.color}
                  aria-label={item.locked ? '解锁颜色 ' + item.color : '锁定颜色 ' + item.color}
                  onClick={() => onToggleLock(item.id)}
                >
                  {item.locked ? <Lock size={10} /> : <Unlock size={10} />}
                </button>
                <button
                  type="button"
                  className="cc-work-icon"
                  title={'删除颜色 ' + item.color}
                  aria-label={'删除颜色 ' + item.color}
                  onClick={() => onRemove(item.id)}
                >
                  <X size={10} />
                </button>
              </div>
              <button
                type="button"
                className="cc-work-hex"
                title={'复制 ' + item.color}
                aria-label={'复制 ' + item.color}
                onClick={() => onCopy(item.color, '已复制 ' + item.color)}
              >
                {item.color}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="cc-hint cc-work-empty">工作色板是空的：点「随机生成」或「添加当前色」开始。</p>
      )}
      <div className="cc-card-actions">
        <button type="button" className="cc-btn primary" onClick={onRandomize} title="随机生成未锁定颜色（快捷键：空格）">
          <Shuffle size={13} /> 随机生成 <kbd>Space</kbd>
        </button>
        <button type="button" className="cc-btn" onClick={onAdd} disabled={colors.length >= maxCount}>
          <Plus size={13} /> 添加当前色
        </button>
        <button type="button" className="cc-btn" onClick={onRestore} title="按当前配色方案重新生成初始候选">
          <RotateCcw size={13} /> 恢复初始
        </button>
        <button type="button" className="cc-btn" onClick={onClear} disabled={!colors.length}>
          <Trash2 size={13} /> 清空
        </button>
        <button type="button" className="cc-btn" onClick={() => onCopy(colors.map((item) => item.color).join(', '), '已复制工作色板')} disabled={!colors.length}>
          <Copy size={13} /> 复制整组
        </button>
        <button type="button" className="cc-btn" onClick={onSave} disabled={!colors.length}>
          <Plus size={13} /> 收藏色板
        </button>
      </div>
      <div className="cc-sim" role="group" aria-label="色盲模拟预览">
        <div className="cc-sim-modes">
          {(Object.keys(COLOR_BLINDNESS_LABELS) as ColorBlindness[]).map((mode) => (
            <button
              key={mode}
              type="button"
              className={'cc-sim-mode' + (simulation === mode ? ' is-active' : '')}
              aria-pressed={simulation === mode}
              title={'色盲模拟：' + COLOR_BLINDNESS_LABELS[mode]}
              onClick={() => onSimulationChange(mode)}
            >
              {COLOR_BLINDNESS_LABELS[mode]}
            </button>
          ))}
        </div>
        <div className="cc-sim-strip" aria-label={'工作色板 · ' + COLOR_BLINDNESS_LABELS[simulation] + ' 预览'}>
          {colors.map((item) => {
            const shown = rgbToHex(simulateColorBlindness(hexToRgb(item.color), simulation));
            return (
              <span
                key={'sim-' + item.id}
                className="cc-sim-chip"
                style={{ background: shown }}
                title={item.color + ' → ' + shown}
              />
            );
          })}
          {!colors.length ? <span className="cc-hint">工作色板为空</span> : null}
        </div>
      </div>
    </section>
  );
}
