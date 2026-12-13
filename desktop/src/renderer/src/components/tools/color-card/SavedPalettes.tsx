import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { exportCss } from '../../../../../shared/colorFormats';
import type { SavedPalette } from './model';

interface SavedPalettesProps {
  palettes: SavedPalette[];
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onAddColor: (id: string) => void;
  onRemoveColor: (id: string, index: number) => void;
  onReorderColor: (id: string, from: number, to: number) => void;
  onSelect: (color: string) => void;
  onCopy: (value: string, label: string) => void;
  onUseGradient: (palette: SavedPalette) => void;
}

function PaletteName({ palette, onRename }: { palette: SavedPalette; onRename: (id: string, name: string) => void }) {
  const [draft, setDraft] = useState(palette.name);
  const editing = useRef(false);

  useEffect(() => {
    if (!editing.current) setDraft(palette.name);
  }, [palette.name]);

  const commit = () => {
    const next = draft.trim().slice(0, 40) || palette.name;
    setDraft(next);
    if (next !== palette.name) onRename(palette.id, next);
  };

  return (
    <input
      className="cc-saved-name"
      value={draft}
      maxLength={40}
      aria-label={'色板名称 ' + palette.name}
      title="点击改名"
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
          setDraft(palette.name);
          editing.current = false;
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/** 收藏色板的就地编辑：改名、加色、删色、拖拽排序、复制/导出。 */
export function SavedPalettes({
  palettes,
  onRename,
  onDelete,
  onAddColor,
  onRemoveColor,
  onReorderColor,
  onSelect,
  onCopy,
  onUseGradient
}: SavedPalettesProps) {
  const [drag, setDrag] = useState<{ paletteId: string; index: number } | null>(null);
  const [over, setOver] = useState<{ paletteId: string; index: number } | null>(null);

  const resetDrag = () => {
    setDrag(null);
    setOver(null);
  };

  return (
    <div className="cc-saved">
      {palettes.map((palette) => (
        <div className="cc-saved-item" key={palette.id}>
          <div className="cc-saved-head">
            <PaletteName palette={palette} onRename={onRename} />
            <div className="cc-inline">
              <button
                type="button"
                className="cc-icon"
                title="把当前颜色加入这组"
                aria-label={'把当前颜色加入 ' + palette.name}
                onClick={() => onAddColor(palette.id)}
              >
                <Plus size={13} />
              </button>
              <button
                type="button"
                className="cc-icon danger"
                title="删除色板"
                aria-label={'删除色板 ' + palette.name}
                onClick={() => onDelete(palette.id)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
          <div className="cc-saved-colors">
            {palette.colors.map((color, index) => {
              const dragging = drag?.paletteId === palette.id && drag.index === index;
              const isOver =
                over?.paletteId === palette.id && over.index === index && drag !== null && !dragging;
              return (
                <div
                  key={color + '-' + index}
                  className={'cc-saved-swatch' + (dragging ? ' is-dragging' : '') + (isOver ? ' is-over' : '')}
                  draggable
                  onDragStart={(event) => {
                    setDrag({ paletteId: palette.id, index });
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(index));
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (over?.index !== index || over.paletteId !== palette.id) {
                      setOver({ paletteId: palette.id, index });
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (drag && drag.paletteId === palette.id) onReorderColor(palette.id, drag.index, index);
                    resetDrag();
                  }}
                  onDragEnd={resetDrag}
                >
                  <button
                    type="button"
                    className="cc-saved-color"
                    style={{ background: color }}
                    title={'设为当前颜色 ' + color}
                    aria-label={'设为当前颜色 ' + color}
                    onClick={() => onSelect(color)}
                  />
                  <button
                    type="button"
                    className="cc-saved-remove"
                    title={'从色板删除 ' + color}
                    aria-label={'从 ' + palette.name + ' 删除颜色 ' + color}
                    onClick={() => onRemoveColor(palette.id, index)}
                  >
                    <X size={8} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="cc-saved-actions">
            <button
              type="button"
              className="cc-link"
              onClick={() => onCopy(palette.colors.join(', '), '已复制色板')}
            >
              复制
            </button>
            <button
              type="button"
              className="cc-link"
              title="复制 CSS custom properties"
              onClick={() => onCopy(exportCss({ name: palette.name, colors: palette.colors }), '已复制 CSS 变量')}
            >
              CSS 变量
            </button>
            <button type="button" className="cc-link" onClick={() => onUseGradient(palette)}>
              作为渐变
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
