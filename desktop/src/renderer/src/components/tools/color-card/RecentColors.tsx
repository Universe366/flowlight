import { Copy, History, Trash2 } from 'lucide-react';
import { MAX_RECENT } from './model';

interface RecentColorsProps {
  colors: string[];
  onSelect: (color: string) => void;
  onCopy: (color: string) => void;
  onClear: () => void;
}

/** 最近使用/取色的颜色，最多 24 个。 */
export function RecentColors({ colors, onSelect, onCopy, onClear }: RecentColorsProps) {
  return (
    <section className="cc-card">
      <header className="cc-card-head">
        <span>
          <History size={14} /> 颜色史
        </span>
        <div className="cc-inline">
          <small>{colors.length}/{MAX_RECENT}</small>
          <button type="button" className="cc-btn" onClick={onClear} disabled={!colors.length}>
            <Trash2 size={13} /> 清空
          </button>
        </div>
      </header>
      {colors.length ? (
        <div className="cc-history">
          {colors.map((color) => (
            <div className="cc-history-item" key={color}>
              <button
                type="button"
                className="cc-history-color"
                style={{ background: color }}
                title={'设为当前颜色 ' + color}
                aria-label={'设为当前颜色 ' + color}
                onClick={() => onSelect(color)}
              />
              <button
                type="button"
                className="cc-history-copy"
                title={'复制 ' + color}
                aria-label={'复制 ' + color}
                onClick={() => onCopy(color)}
              >
                <Copy size={9} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="cc-hint">取色或点击色块后，颜色会记录在这里，最多保留 24 个。</p>
      )}
    </section>
  );
}
