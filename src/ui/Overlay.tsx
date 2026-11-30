import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ToolbarButton } from "./Nav";
import { Button } from "./Controls";

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/** Traps Tab inside `ref`, closes on Esc, locks page scroll and returns focus to the trigger on close. */
function useModal(ref: RefObject<HTMLElement | null>, onEscape: () => void) {
  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>("[data-autofocus]") ?? ref.current?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onEscape();
        return;
      }
      if (e.key !== "Tab" || !ref.current) return;
      const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const [a, z] = [items[0], items[items.length - 1]];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      trigger?.focus?.();
    };
    // Runs once per open: callers pass the latest handler through a ref.
  }, []);
}

/**
 * Bottom sheet (DESIGN.md 3.8): medium or large detent, grabber, drag down to dismiss,
 * close button, centered title, optional confirm checkmark, pinned footer.
 */
export function Sheet({
  title,
  detent = "large",
  grouped = false,
  onClose,
  onConfirm,
  confirmLabel = "Done",
  footer,
  children,
}: {
  title: string;
  detent?: "medium" | "large";
  /** Content is grouped lists: sheet uses --bg. */
  grouped?: boolean;
  /** Called on close button, Esc, scrim tap or drag down. Ask first (alert) if there are unsaved edits. */
  onClose: () => void;
  onConfirm?: () => void;
  confirmLabel?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useModal(ref, () => closeRef.current());

  const [dragY, setDragY] = useState(0);
  const drag = useRef<{ y: number; t: number } | null>(null);
  const onDown = (e: ReactPointerEvent) => {
    drag.current = { y: e.clientY, t: performance.now() };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (drag.current) setDragY(Math.max(0, e.clientY - drag.current.y));
  };
  const onUp = (e: ReactPointerEvent) => {
    if (!drag.current) return;
    const dy = e.clientY - drag.current.y;
    const velocity = dy / Math.max(1, performance.now() - drag.current.t);
    drag.current = null;
    const height = ref.current?.offsetHeight ?? 1;
    if (dy > height * 0.35 || velocity > 0.8) closeRef.current();
    else setDragY(0);
  };

  return createPortal(
    <div className="ui-root">
      <div className="ui-scrim" onClick={() => closeRef.current()} aria-hidden="true" />
      <div
        ref={ref}
        className={`ui-sheet ${detent}${grouped ? " is-grouped" : ""}${drag.current ? " is-dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div className="ui-sheet-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <span className="ui-grabber" aria-hidden="true" />
          <ToolbarButton icon="x" label="Close" onClick={() => closeRef.current()} />
          <h2 id={titleId}>{title}</h2>
          {onConfirm ? <ToolbarButton confirm label={confirmLabel} onClick={onConfirm} /> : <span />}
        </div>
        <div className="ui-sheet-body">{children}</div>
        {footer && <div className="ui-sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export type AlertAction = {
  label: string;
  kind?: "filled" | "gray" | "danger";
  onClick: () => void;
};

/** Centered glass alert (DESIGN.md 3.10). Two actions side by side, three stacked. */
export function Alert({
  title,
  message,
  actions,
  onDismiss,
}: {
  title: string;
  message?: string;
  actions: AlertAction[];
  /** Esc: usually the Cancel action. */
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const msgId = useId();
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useModal(ref, () => dismissRef.current());
  return createPortal(
    <div className="ui-alert-wrap ui-root">
      <div
        ref={ref}
        className="ui-alert ui-glass"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? msgId : undefined}
      >
        <h2 id={titleId}>{title}</h2>
        {message && <p id={msgId}>{message}</p>}
        <div className={`ui-alert-actions${actions.length === 2 ? " is-pair" : ""}`}>
          {actions.map((a) => (
            <Button key={a.label} kind={a.kind ?? "gray"} block onClick={a.onClick}>
              {a.label}
            </Button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
