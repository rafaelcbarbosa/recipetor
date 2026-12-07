import { useEffect, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";
import { useT } from "../lib/i18n";

/* DESIGN.md 3.11 and 3.12 */

/** iOS-style activity indicator: 8 tapered spokes. */
export function Spinner({ size = 20, label }: { size?: number; label?: string }) {
  return (
    <span
      className="ui-spinner"
      style={{ width: size, height: size }}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {Array.from({ length: 8 }, (_, i) => (
        <i key={i} style={{ transform: `rotate(${i * 45}deg)`, animationDelay: `${(i - 8) * 0.1}s` }} />
      ))}
    </span>
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="ui-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Four bars with labels; bars up to and including `current` are tinted. */
export function StepProgress({ steps, current }: { steps: string[]; current: number }) {
  const t = useT();
  return (
    <ol className="ui-steps" aria-label={t("common.progress")} style={{ margin: 0, padding: 0, listStyle: "none" }}>
      {steps.map((step, i) => (
        <li
          key={step}
          className={`ui-step${i < current ? " is-done" : i === current ? " is-current" : ""}`}
          aria-current={i === current ? "step" : undefined}
        >
          <span />
          {step}
        </li>
      ))}
    </ol>
  );
}

/** Glass capsule at the top; hides after 3 s. */
export function Toast({
  icon = "check-circle",
  children,
  onClose,
  onClick,
}: {
  icon?: IconName;
  children: ReactNode;
  onClose: () => void;
  onClick?: () => void;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const t = window.setTimeout(() => closeRef.current(), 3000);
    return () => window.clearTimeout(t);
  }, [children]);
  return (
    <button type="button" className="ui-toast ui-glass ui-press" role="status" onClick={onClick ?? onClose}>
      <Icon name={icon} size={20} />
      <span>{children}</span>
    </button>
  );
}

/** A new version is installed and waiting (DESIGN.md 3.11, 5.5). Stays until tapped. */
export function UpdateBanner({ onUpdate }: { onUpdate: () => void }) {
  const t = useT();
  return (
    <button type="button" className="ui-toast ui-glass ui-press is-update" role="status" onClick={onUpdate}>
      <Icon name="rotate-cw" size={20} />
      <span>{t("update.ready")}</span>
      <span className="ui-toast-action">{t("update.action")}</span>
    </button>
  );
}

/** Stays until a request succeeds (DESIGN.md 3.11). */
export function ConnectionBanner() {
  const t = useT();
  return (
    <div className="ui-toast ui-glass is-banner" role="status">
      <Spinner size={20} />
      <span>{t("connection.down")}</span>
    </div>
  );
}

/**
 * Loading rows shaped like the rows they stand in for, so nothing moves when the content arrives:
 * `recipe` (60 thumbnail, 76 tall) or `tile` (44 rounded tile, 68 tall: class rows, the You profile).
 */
export function SkeletonRows({ count = 6, shape = "recipe" }: { count?: number; shape?: "recipe" | "tile" }) {
  const t = useT();
  return (
    <div className="ui-group" aria-busy="true" aria-label={t("common.loading")}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={`ui-skeleton${shape === "tile" ? " is-tile" : ""}`} aria-hidden="true">
          <span className="ui-skeleton-thumb" />
          <span className="ui-skeleton-lines">
            <span className="ui-skeleton-line" />
            <span className="ui-skeleton-line is-short" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  message,
  actions,
}: {
  icon: IconName;
  title: string;
  message?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ui-empty">
      <Icon name={icon} size={48} />
      <h2>{title}</h2>
      {message && <p>{message}</p>}
      {actions && <div className="ui-btn-stack">{actions}</div>}
    </div>
  );
}

export function TagChip({ children, meal = false }: { children: ReactNode; meal?: boolean }) {
  return <span className={`ui-tag${meal ? " is-meal" : ""}`}>{children}</span>;
}

export function AddTagChip({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" className="ui-tag is-add ui-press" onClick={onClick}>
      <Icon name="plus" size={13} />
      {t("tags.add")}
    </button>
  );
}

export function YouChip() {
  const t = useT();
  return <span className="ui-you">{t("queue.you")}</span>;
}

export function PositionBadge({ position }: { position: number }) {
  const t = useT();
  return (
    <span className="ui-position" aria-label={t("queue.position", { position })}>
      #{position}
    </span>
  );
}
