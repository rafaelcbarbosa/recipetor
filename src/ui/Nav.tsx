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

/**
 * Root screen header (DESIGN.md 3.2): no bar and no toolbar buttons, only the Large Title,
 * which scrolls away with the content. Actions a root screen needs go in its content.
 */
export function LargeTitleHeader({ title }: { title: string }) {
  return <h1 className="ui-large-title">{title}</h1>;
}

/**
 * Pushed screen bar: back, optional inline title, up to two trailing buttons. The buttons float over
 * the content; the row never gets a background (only the status-bar fade sits behind it).
 */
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
  return (
    <div className="ui-nav">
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

/**
 * A tab, or (with `onAction`) the center Add action: it opens a sheet over the current tab,
 * is never a destination and never shows the selected lens.
 */
export type TabItem = {
  id: string;
  label: string;
  icon: IconName;
  href?: string;
  badge?: number;
  onAction?: () => void;
  /** Accessible name when it differs from the label ("Add recipe"). */
  ariaLabel?: string;
};

/** Floating glass tab bar (DESIGN.md 3.1), the only navigation on root screens. Real links, so history works. */
export function TabBar({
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
        if (tab.onAction) {
          return (
            <button
              key={tab.id}
              type="button"
              className="ui-tab ui-press is-action"
              aria-label={tab.ariaLabel ?? tab.label}
              aria-haspopup="dialog"
              onClick={tab.onAction}
            >
              <span className="ui-tab-action" aria-hidden="true">
                <Icon name={tab.icon} size={20} />
              </span>
              {tab.label}
            </button>
          );
        }
        const on = tab.id === current;
        const badge = tab.badge ?? 0;
        return (
          <a
            key={tab.id}
            href={tab.href}
            className="ui-tab ui-press"
            aria-current={on ? "page" : undefined}
            aria-label={badge > 0 ? `${tab.label}, ${badge}` : undefined}
            onClick={(event) => onSelect(tab.id, event)}
          >
            <Icon name={tab.icon} size={24} filled={on} />
            {tab.label}
            <Badge count={badge} />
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

/**
 * Status-bar fade (DESIGN.md 3.2): scrolled content fades out under the clock instead of colliding
 * with it. With `afterScroll`, it appears only once the page has scrolled that far (past a hero image).
 */
export function StatusBarFade({ afterScroll = 0 }: { afterScroll?: number }) {
  const past = useScrolledPast(afterScroll);
  return <div className={`ui-status-fade${afterScroll > 0 && !past ? " is-hidden" : ""}`} aria-hidden="true" />;
}

/**
 * Build label (DESIGN.md 3.15): the short git commit of the running build, top right on every screen.
 * With `overHero`, it turns light while a hero image is still under it.
 */
export function BuildLabel({ commit, overHero = 0 }: { commit: string; overHero?: number }) {
  const past = useScrolledPast(overHero);
  if (!commit) return null;
  return (
    <span className={`ui-build-label${overHero > 0 && !past ? " is-on-media" : ""}`} title="Build commit">
      {commit}
    </span>
  );
}
