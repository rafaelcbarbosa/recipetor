import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

/** Sets .is-scrolled once the page scrolls past `threshold` px (collapses the large title, DESIGN.md 3.2). */
function useScrolledPast(threshold: number) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return scrolled;
}

export function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="ui-badge">{count > 9 ? "9+" : count}</span>;
}

export function ToolbarButton({
  icon,
  label,
  onClick,
  badge = 0,
  confirm = false,
  bare = false,
  children,
}: {
  icon?: IconName;
  label: string;
  onClick?: () => void;
  badge?: number;
  /** Primary action of a sheet: filled tint circle with a checkmark. */
  confirm?: boolean;
  /** Inside a ToolbarGroup: no glass of its own. */
  bare?: boolean;
  children?: ReactNode;
}) {
  const cls = ["ui-toolbar-btn", "ui-press", confirm ? "is-confirm" : bare ? "" : "ui-glass"].filter(Boolean).join(" ");
  return (
    <button type="button" className={cls} aria-label={badge > 0 ? `${label}, ${badge}` : label} onClick={onClick}>
      {children ?? <Icon name={confirm ? "check" : (icon ?? "plus")} size={20} />}
      <Badge count={badge} />
    </button>
  );
}

/** Two related toolbar buttons sharing one glass capsule. */
export function ToolbarGroup({ children }: { children: ReactNode }) {
  return <div className="ui-toolbar-group ui-glass">{children}</div>;
}

export function Avatar({ name }: { name?: string | null }) {
  const initial = name?.trim().charAt(0).toUpperCase();
  return <span className="ui-avatar">{initial || <Icon name="user" size={20} />}</span>;
}

/** Root screen header: toolbar row, then a Large Title that collapses into a glass inline title. */
export function LargeTitleHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const scrolled = useScrolledPast(44);
  return (
    <>
      <div className={`ui-nav is-root${scrolled ? " is-scrolled" : ""}`}>
        <div className="ui-nav-lead" />
        <div className="ui-nav-title" aria-hidden={!scrolled}>
          {title}
        </div>
        <div className="ui-nav-trail">{trailing}</div>
      </div>
      <h1 className="ui-large-title">{title}</h1>
    </>
  );
}

/** Pushed screen bar: back, inline title, up to two trailing buttons. Transparent until content scrolls under it. */
export function PushedNavBar({
  title,
  onBack,
  trailing,
  backLabel = "Back",
}: {
  title: string;
  onBack: () => void;
  trailing?: ReactNode;
  backLabel?: string;
}) {
  const scrolled = useScrolledPast(4);
  return (
    <div className={`ui-nav${scrolled ? " is-scrolled" : ""}`}>
      <div className="ui-nav-lead">
        <ToolbarButton icon="chevron-left" label={backLabel} onClick={onBack} />
      </div>
      <h1 className="ui-nav-title">
        {title}
      </h1>
      <div className="ui-nav-trail">{trailing}</div>
    </div>
  );
}

export type TabItem = { id: string; label: string; icon: IconName; href: string; badge?: number };

/**
 * Floating glass tab bar (DESIGN.md 3.1). Real links, so history and back gestures work.
 * With `onAdd`, the round + button (Add recipe) sits to its right; the two show and hide together.
 */
export function TabBar({
  tabs,
  current,
  onSelect,
  onAdd,
}: {
  tabs: TabItem[];
  current: string;
  onSelect: (id: string, event: MouseEvent<HTMLAnchorElement>) => void;
  onAdd?: () => void;
}) {
  return (
    <div className="ui-tabdock">
      <TabBarTabs tabs={tabs} current={current} onSelect={onSelect} />
      {onAdd && (
        <button type="button" className="ui-tab-add ui-press" aria-label="Add recipe" onClick={onAdd}>
          <Icon name="plus" size={24} />
        </button>
      )}
    </div>
  );
}

function TabBarTabs({
  tabs,
  current,
  onSelect,
}: {
  tabs: TabItem[];
  current: string;
  onSelect: (id: string, event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <nav className="ui-tabbar ui-glass" aria-label="Tabs">
      {tabs.map((tab) => {
        const on = tab.id === current;
        return (
          <a
            key={tab.id}
            href={tab.href}
            className="ui-tab ui-press"
            aria-current={on ? "page" : undefined}
            onClick={(event) => onSelect(tab.id, event)}
          >
            <Icon name={tab.icon} size={24} filled={on} />
            {tab.label}
            <Badge count={tab.badge ?? 0} />
          </a>
        );
      })}
    </nav>
  );
}

/** Bottom padding so the last row clears the floating tab bar. */
export function TabBarSpacer() {
  return <div className="ui-tabbar-spacer" aria-hidden="true" />;
}
