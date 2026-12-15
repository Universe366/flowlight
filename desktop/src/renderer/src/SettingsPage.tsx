import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { SettingsPanel } from './components/SettingsPanel';
import { searchSettingsItems, SETTINGS_GROUPS, settingsGroup } from './components/settings/registry';
import { askConfirm } from './components/ui/confirm';

/** 设置页：左侧分类导航 + 右侧分组内容。 */
export function SettingsPage({
  onClose,
  onOpenSubtitles,
  standalone = false
}: {
  onClose: () => void;
  onOpenSubtitles: () => void;
  /** 独立设置窗口：脱离主窗口的绝对定位，并允许拖动标题区移动窗口。 */
  standalone?: boolean;
}) {
  // 默认打开「外观」：这是历史默认页，避免升级后第一眼变成代理设置。
  const [group, setGroup] = useState(
    () => SETTINGS_GROUPS.find((item) => item.id === 'appearance')?.id || SETTINGS_GROUPS[0].id
  );
  const [dirty, setDirty] = useState(false);
  const flushRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));
  const [toc, setToc] = useState<Array<{ title: string }>>([]);
  const [activeToc, setActiveToc] = useState(0);
  const [settingsQuery, setSettingsQuery] = useState('');
  const tocSections = useRef<HTMLElement[]>([]);
  const contentRef = useRef<HTMLDivElement>(null);
  const active = SETTINGS_GROUPS.find((item) => item.id === group) || SETTINGS_GROUPS[0];
  const Icon = active.icon;
  const searchResults = useMemo(() => searchSettingsItems(settingsQuery), [settingsQuery]);

  const flushPending = async (): Promise<boolean> => {
    if (!dirty) return true;
    try {
      return await flushRef.current();
    } catch {
      return false;
    }
  };

  const close = async () => {
    if (dirty) {
      const saved = await flushPending();
      if (saved) {
        setDirty(false);
        onClose();
        return;
      }
      const ok = await askConfirm({
        title: '设置保存失败',
        description: '刚才的修改还没能写入，仍然关闭会丢失这次修改。',
        confirmText: '仍然关闭',
        danger: false
      });
      if (!ok) return;
    }
    onClose();
  };

  const openSubtitles = async () => {
    if (dirty) {
      const saved = await flushPending();
      if (saved) {
        setDirty(false);
        onOpenSubtitles();
        return;
      }
      const ok = await askConfirm({
        title: '设置保存失败',
        description: '刚才的修改还没能写入，仍然打开字幕面板会丢失这次修改。',
        confirmText: '仍然打开',
        danger: false
      });
      if (!ok) return;
    }
    onOpenSubtitles();
  };

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [group]);

  const jumpToSection = (title: string, index: number) => {
    setActiveToc(index);
    const host = contentRef.current;
    if (!host) return;
    const section = Array.from(
      host.querySelectorAll<HTMLElement>('.settings-section')
    ).find(
      (item) =>
        (item.querySelector('.settings-section-name')?.textContent || '').trim() === title
    );
    if (!section) return;
    (section as HTMLDetailsElement).open = true;
    // 高级分区在「高级与维护」抽屉里：跳转时把外层抽屉一起展开。
    const drawer = section.closest('.settings-advanced') as HTMLDetailsElement | null;
    if (drawer) drawer.open = true;
    const sticky = host.querySelector<HTMLElement>('.settings-sticky');
    const offset = (sticky?.getBoundingClientRect().height || 0) + 10;
    const top =
      section.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop - offset;
    host.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };

  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const visibleSections = () =>
      Array.from(host.querySelectorAll<HTMLElement>('.settings-section')).filter(
        (section) => section.style.display !== 'none'
      );
    const collect = () => {
      const sections = visibleSections();
      tocSections.current = sections;
      setToc(
        sections.map((section) => ({
          title: (section.querySelector('.settings-section-name')?.textContent || '').trim()
        }))
      );
    };
    collect();
    const observer = new MutationObserver(collect);
    observer.observe(host, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['style']
    });
    const onScroll = () => {
      const sections = visibleSections();
      const sticky = host.querySelector<HTMLElement>('.settings-sticky');
      const top = host.getBoundingClientRect().top + (sticky?.getBoundingClientRect().height || 0) + 28;
      let active = 0;
      sections.forEach((section, index) => {
        if (section.getBoundingClientRect().top <= top) active = index;
      });
      setActiveToc(active);
    };
    host.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      observer.disconnect();
      host.removeEventListener('scroll', onScroll);
    };
  }, [group]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      void close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dirty, onClose]);

  return (
    <div className={'settings-page' + (standalone ? ' is-standalone' : '')}>
      <header className="settings-page-head">
        <div className="settings-page-title">
          <Icon size={16} />
          <div>
            <div className="settings-page-name">{active.label}</div>
            <div className="settings-page-desc">{active.description}</div>
          </div>
        </div>
        <div className="settings-page-head-actions">
          <button className="mini-btn" onClick={() => void close()}>
            <X size={12} /> 关闭
          </button>
        </div>
      </header>

      <div className="settings-page-body">
        <nav className="settings-nav">
          <div className="settings-search-box">
            <Search size={13} />
            <input
              type="search"
              value={settingsQuery}
              placeholder="搜索设置项…"
              aria-label="搜索设置项"
              onChange={(event) => setSettingsQuery(event.target.value)}
            />
            {settingsQuery ? (
              <button type="button" title="清空" onClick={() => setSettingsQuery('')}>
                <X size={12} />
              </button>
            ) : null}
          </div>
          {settingsQuery.trim() ? (
            searchResults.length ? (
              searchResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-nav-item settings-search-result${item.group === group ? ' is-active' : ''}`}
                  title={settingsGroup(item.group)?.label || item.group}
                  onClick={() => {
                    setGroup(item.group);
                    setSettingsQuery('');
                  }}
                >
                  <span className="settings-nav-text">
                    <span className="settings-nav-label">{item.label}</span>
                    <span className="settings-search-group">{settingsGroup(item.group)?.label || item.group}</span>
                  </span>
                </button>
              ))
            ) : (
              <div className="settings-search-empty">没有匹配的设置项</div>
            )
          ) : (
            Array.from(new Set(SETTINGS_GROUPS.map((item) => item.navGroup))).map((navGroup) => {
              const items = SETTINGS_GROUPS.filter((item) => item.navGroup === navGroup);
              return (
                <Fragment key={navGroup}>
                  <div
                    className={`settings-nav-group${active.navGroup === navGroup ? ' is-active' : ''}`}
                  >
                    {navGroup}
                  </div>
                  {items.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <button
                        key={item.id}
                        className={`settings-nav-item${group === item.id ? ' is-active' : ''}`}
                        title={item.description}
                        onClick={() => setGroup(item.id)}
                      >
                        <ItemIcon size={15} />
                        <span className="settings-nav-text">
                          <span className="settings-nav-label">{item.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </Fragment>
              );
            })
          )}
        </nav>
        <div className="settings-page-content" ref={contentRef}>
          <SettingsPanel
            group={group}
            onDirtyChange={setDirty}
            onOpenSubtitles={() => void openSubtitles()}
            onFlushReady={(flush) => {
              flushRef.current = flush;
            }}
          />
        </div>
        {toc.length > 2 && (
          <aside className="settings-toc" aria-label="本页目录">
            <div className="settings-toc-title">本页目录</div>
            {toc.map((item, index) => (
              <button
                key={`${item.title}-${index}`}
                className={`settings-toc-item${activeToc === index ? ' is-active' : ''}`}
                title={item.title}
                onClick={() => jumpToSection(item.title, index)}
              >
                {item.title}
              </button>
            ))}
          </aside>
        )}
      </div>
    </div>
  );
}
