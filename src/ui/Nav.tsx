import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { bindStatusFade } from "./statusFade";
import { useT } from "../lib/i18n";
import { buildLabelText, useBuildStatus } from "../lib/latestCommit";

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
 * A Large Title that is a breadcrumb, for flat screens at a tab's level ("Classes › Join", DESIGN.md
 * 4.10): the parent is a link back in --label-2, a › in --label-3, then the screen in --label.
 * It stays on one line: a title too long for the screen shrinks just enough to fit.
 */
export function LargeTitleBreadcrumb({
  parent,
  parentHref,
  onParent,
  current,
}: {
  parent: string;
  parentHref: string;
  onParent: () => void;
  current: string;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const node = title.current;
    if (!node) return;
    const fit = () => {
      node.style.fontSize = "";
      const style = getComputedStyle(node);
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect().width;
      const room = node.clientWidth - padding - 2; // letter spacing does not shrink with the text
      if (room > 0 && text > room + 2) node.style.fontSize = `${Math.floor(((parseFloat(style.fontSize) * room) / text) * 10) / 10}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [parent, current]);
  return (
    <h1 ref={title} className="ui-large-title ui-breadcrumb">
      <a
        href={parentHref}
        className="ui-breadcrumb-parent"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          onParent();
        }}
      >
        {parent}
      </a>
      <span className="ui-breadcrumb-sep" aria-hidden="true">
        {" › "}
      </span>
      <span aria-current="page">{current}</span>
    </h1>
  );
}

/** The name of the screen "back" returns to, for the action bar's back button (DESIGN.md 3.16). */
export const BackLabelContext = createContext("");

/**
 * Wide layout (DESIGN.md 4.20): a screen opened from the list column has no back button, since the
 * list stays visible next to it.
 */
export const HideBackContext = createContext(false);

/**
 * Action bar (DESIGN.md 3.16): on pushed screens, back and the screen's actions sit at the bottom,
 * in the tab bar's place and shape. Leading: "‹ Parent"; trailing: up to 3 ActionButtons.
 * Without onBack (an entry page such as a shared recipe), only the actions show.
 */
export function ActionBar({
  onBack,
  backLabel,
  children,
}: {
  onBack?: () => void;
  backLabel?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const parent = useContext(BackLabelContext);
  const hideBack = useContext(HideBackContext);
  const label = backLabel ?? (parent || t("nav.back"));
  const showBack = Boolean(onBack) && !hideBack;
  if (!showBack && !children) return null;
  return (
    <div className="ui-actionbar ui-glass" role="toolbar" aria-label={t("nav.actions")}>
      {showBack && (
        <button type="button" className="ui-actionbar-back ui-press" aria-label={t("nav.backTo", { label })} onClick={onBack}>
          <Icon name="chevron-left" size={24} />
          <span>{label}</span>
        </button>
      )}
      <div className="ui-actionbar-trail">{children}</div>
    </div>
  );
}

/** An icon button in the action bar: 48 × 54, icon 24; `selected` shows the filled icon in tint. */
export function ActionButton({
  icon,
  label,
  onClick,
  selected,
  badge = 0,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  selected?: boolean;
  badge?: number;
}) {
  return (
    <button
      type="button"
      className={`ui-action-btn ui-press${selected ? " is-selected" : ""}`}
      aria-label={badge > 0 ? `${label}, ${badge}` : label}
      aria-pressed={selected === undefined ? undefined : selected}
      onClick={onClick}
    >
      <Icon name={icon} size={24} filled={selected} />
      <Badge count={badge} />
    </button>
  );
}

/**
 * Pushed screen chrome (DESIGN.md 3.2, 3.16): nothing at the top. The screen's name is a Title 1
 * heading at the Large Title position (`hideTitle` when the content has its own), and back plus up
 * to 3 actions sit in the action bar at the bottom.
 */
export function PushedNavBar({
  title,
  onBack,
  trailing,
  backLabel,
  hideTitle = false,
}: {
  title: string;
  onBack?: () => void;
  trailing?: ReactNode;
  backLabel?: string;
  hideTitle?: boolean;
}) {
  return (
    <>
      {!hideTitle && <h1 className="ui-pushed-title">{title}</h1>}
      <ActionBar onBack={onBack} backLabel={backLabel}>
        {trailing}
      </ActionBar>
    </>
  );
}

/** A tab. With `capsule`, its icon sits in an orange capsule (the center Add tab, DESIGN.md 3.1). */
export type TabItem = {
  id: string;
  label: string;
  icon: IconName;
  href: string;
  badge?: number;
  capsule?: boolean;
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
  const t = useT();
  return (
    <nav className="ui-tabbar ui-glass" aria-label={t("nav.tabs")}>
      {tabs.map((tab) => {
        const on = tab.id === current;
        const badge = tab.badge ?? 0;
        return (
          <a
            key={tab.id}
            href={tab.href}
            className="ui-tab ui-press"
            aria-current={on ? "page" : undefined}
            aria-label={badge > 0 ? `${tab.ariaLabel ?? tab.label}, ${badge}` : tab.ariaLabel}
            onClick={(event) => onSelect(tab.id, event)}
          >
            {tab.capsule ? (
              <span className="ui-tab-action" aria-hidden="true">
                <Icon name={tab.icon} size={20} />
              </span>
            ) : (
              <Icon name={tab.icon} size={24} filled={on} />
            )}
            {tab.label}
            <Badge count={badge} />
          </a>
        );
      })}
    </nav>
  );
}

/**
 * Sidebar of the wide layout (DESIGN.md 4.20): the app mark, then the tab bar's five destinations as
 * 44-tall capsule rows. Add keeps its orange capsule; badges sit at the right.
 */
export function Sidebar({
  tabs,
  current,
  onSelect,
}: {
  tabs: TabItem[];
  current: string;
  onSelect: (id: string, event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <nav className="ui-sidebar" aria-label="Recipetor">
      <div className="ui-sidebar-brand">
        <img className="ui-sidebar-mark" src="/recipetor.svg" alt="" width={60} height={60} />
        <span className="ui-sidebar-name">Recipetor</span>
      </div>
      {tabs.map((tab) => {
        const on = tab.id === current;
        const badge = tab.badge ?? 0;
        return (
          <a
            key={tab.id}
            href={tab.href}
            className="ui-sidebar-item ui-press"
            title={tab.label}
            aria-current={on ? "page" : undefined}
            aria-label={badge > 0 ? `${tab.ariaLabel ?? tab.label}, ${badge}` : tab.ariaLabel}
            onClick={(event) => onSelect(tab.id, event)}
          >
            {tab.capsule ? (
              <span className="ui-tab-action" aria-hidden="true">
                <Icon name={tab.icon} size={20} />
              </span>
            ) : (
              <Icon name={tab.icon} size={24} filled={on} />
            )}
            <span className="ui-sidebar-label">{tab.label}</span>
            {badge > 0 && <span className="ui-sidebar-badge">{badge > 9 ? "9+" : badge}</span>}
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
 * with it. Invisible at the top, so it never covers the title; it fades in as scrolling starts.
 * With `afterScroll`, it starts only once the page has scrolled that far (past a hero image).
 */
export function StatusBarFade({ afterScroll = 0 }: { afterScroll?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? bindStatusFade(ref.current, afterScroll) : undefined), [afterScroll]);
  return <div ref={ref} className="ui-status-fade" aria-hidden="true" />;
}

/**
 * Build label (DESIGN.md 3.15): the short git commit of the running build, top right on every screen.
 * With `overHero`, it turns light while a hero image is still under it.
 */
export function BuildLabel({ commit, overHero = 0 }: { commit: string; overHero?: number }) {
  const t = useT();
  const past = useScrolledPast(overHero);
  const status = useBuildStatus(commit);
  if (!commit) return null;
  const title =
    status.state === "latest" ? t("nav.buildLatest") : status.state === "behind" ? t("nav.buildBehind") : t("nav.buildCommit");
  return (
    <span className={`ui-build-label${overHero > 0 && !past ? " is-on-media" : ""}`} title={title}>
      {buildLabelText(status)}
    </span>
  );
}
