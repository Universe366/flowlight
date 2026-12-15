import { useState } from 'react';
import { Link2 } from 'lucide-react';
import { buildObjectLink, type ObjectLinkKind } from '../../../shared/objectLinks';

/** 复制对象内部链接按钮：统一对象引用的“发送”入口，复制后短暂显示已复制状态。 */
export function CopyObjectLinkButton({
  kind,
  id,
  className,
  size = 12,
  title = '复制内部链接'
}: {
  kind: ObjectLinkKind;
  id: string | number;
  className?: string;
  size?: number;
  title?: string;
}) {
  const [copied, setCopied] = useState(false);
  const link = buildObjectLink(kind, id);
  return (
    <button
      type="button"
      className={className}
      title={copied ? '已复制：' + link : title}
      aria-label={title}
      onClick={(event) => {
        event.stopPropagation();
        void navigator.clipboard?.writeText(link).then(
          () => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          },
          () => undefined
        );
      }}
    >
      <Link2 size={size} />
    </button>
  );
}
