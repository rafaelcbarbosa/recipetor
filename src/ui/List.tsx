import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { Thumb } from "./Media";
import { formatNumber, useT } from "../lib/i18n";

/** Inset grouped section (DESIGN.md 3.3): optional header and footer around one group. */
export function Section({
  header,
  footer,
  error = false,
  children,
}: {
  header?: ReactNode;
  footer?: ReactNode;
  /** Footer is a validation error (red). */
  error?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="ui-section">
      {header && <h2 className="ui-section-header">{header}</h2>}
      <ul className="ui-group">{children}</ul>
      {footer && <p className={`ui-section-footer${error ? " is-error" : ""}`}>{footer}</p>}
    </section>
  );
}

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Icon shown in a 30 x 30 tinted tile, or any custom leading node. */
  icon?: IconName;
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Shows a chevron: use for rows that navigate. */
  chevron?: boolean;
  /** With href: opens outside the app (a new browser tab) and ends with external-link instead of a chevron. */
  external?: boolean;
  headline?: boolean;
  destructive?: boolean;
  centered?: boolean;
  onClick?: () => void;
  href?: string;
  /** id on the list item, e.g. to scroll a row into view. */
  itemId?: string;
  /** Wide layout: the row whose page is open in the detail pane (DESIGN.md 4.20). */
  selected?: boolean;
};

export function Row({
  title,
  subtitle,
  icon,
  leading,
  trailing,
  chevron = false,
  external = false,
  headline = false,
  destructive = false,
  centered = false,
  onClick,
  href,
  itemId,
  selected = false,
}: RowProps) {
  const lead =
    leading ??
    (icon ? (
      <span className="ui-row-tile">
        <Icon name={icon} size={20} />
      </span>
    ) : null);
  const cls = [
    "ui-row",
    "ui-press",
    lead ? "has-leading" : "",
    destructive ? "is-destructive" : "",
    centered ? "is-centered" : "",
    selected ? "is-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const body = (
    <>
      {lead && <span className="ui-row-leading">{lead}</span>}
      <span className="ui-row-text">
        <span className={`ui-row-title${headline ? " is-headline" : ""}`}>{title}</span>
        {subtitle && <span className="ui-row-subtitle">{subtitle}</span>}
      </span>
      {(trailing || chevron || external) && (
        <span className="ui-row-trailing">
          {trailing}
          {external ? (
            <Icon name="external-link" size={17} className="ui-row-external" />
          ) : (
            chevron && <Icon name="chevron-right" size={14} className="ui-row-chevron" />
          )}
        </span>
      )}
    </>
  );
  return (
    <li className="ui-row-item" id={itemId}>
      {href ? (
        <a
          className={cls}
          href={href}
          {...(external ? { target: "_blank", rel: "noopener" } : {})}
          onClick={onClick && !external ? (e) => (e.preventDefault(), onClick()) : undefined}
        >
          {body}
        </a>
      ) : onClick ? (
        <button type="button" className={cls} onClick={onClick}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

export function Rating({ value, count }: { value: number; count: number }) {
  // Redraws with the language: "4.6" / "4,6".
  useT();
  return (
    <span className="ui-rating">
      <Icon name="star" size={13} filled />
      <b>{formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b>
      <span>({formatNumber(count)})</span>
    </span>
  );
}

/** The Favorite heart: 44 × 44 target, 22 icon, outline --label-3, filled --tint (DESIGN.md 3.3, 4.9). */
export function FavoriteButton({
  title,
  favorite,
  onToggle,
  className = "",
}: {
  title: string;
  favorite: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className={`ui-toolbar-btn ui-press ui-heart${favorite ? " is-on" : ""}${className ? ` ${className}` : ""}`}
      aria-label={favorite ? t("favorites.remove", { title }) : t("favorites.add", { title })}
      aria-pressed={favorite}
      onClick={onToggle}
    >
      <Icon name="heart" size={22} filled={favorite} />
    </button>
  );
}

/** Recipe row: 60 thumbnail, title, meta, rating, heart (DESIGN.md 3.3). */
export function RecipeRow({
  title,
  imageUrl,
  meta,
  rating,
  ratingCount = 0,
  favorite,
  onOpen,
  onToggleFavorite,
  trailing,
  selected = false,
}: {
  /** Wide layout: the recipe open in the detail pane (DESIGN.md 4.20). */
  selected?: boolean;
  title: string;
  imageUrl?: string | null;
  meta?: string;
  rating?: number | null;
  ratingCount?: number;
  favorite?: boolean;
  onOpen: () => void;
  onToggleFavorite?: () => void;
  /** Replaces the heart. */
  trailing?: ReactNode;
}) {
  return (
    <li className="ui-row-item">
      <div className={`ui-row ui-recipe-row${selected ? " is-selected" : ""}`} aria-current={selected || undefined}>
        <button type="button" className="ui-recipe-main ui-press" onClick={onOpen}>
          <Thumb src={imageUrl} size={60} />
          <span className="ui-row-text">
            <span className="ui-recipe-title">{title}</span>
            {meta && <span className="ui-recipe-meta">{meta}</span>}
            {rating != null && ratingCount > 0 && <Rating value={rating} count={ratingCount} />}
          </span>
        </button>
        {trailing ?? (onToggleFavorite && <FavoriteButton title={title} favorite={Boolean(favorite)} onToggle={onToggleFavorite} />)}
      </div>
    </li>
  );
}
