import { useEffect, useRef, useState } from "react";
import { Spinner } from "./Feedback";
import { t } from "../lib/i18n";

const TRIGGER = 70;
const MAX = 110;

/**
 * Pull-to-refresh for a window-scrolled screen (DESIGN.md 5.3): pull down at the top, release past
 * 70 px, and a native-style spinner shows until `onRefresh` resolves. Standalone apps have no
 * browser refresh, so this is how Library and Notifications reload (the queue in the Add sheet polls).
 */
export function PullToRefresh({ onRefresh, disabled = false }: { onRefresh: () => Promise<unknown>; disabled?: boolean }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const refreshRef = useRef(onRefresh);
  refreshRef.current = onRefresh;

  useEffect(() => {
    if (disabled) return;
    let startY: number | null = null;
    let distance = 0;
    let running = false;

    const onStart = (event: TouchEvent) => {
      if (running || window.scrollY > 0 || event.touches.length !== 1) return;
      const target = event.target as Element | null;
      if (target?.closest?.(".ui-sheet, .ui-scrim, .ui-alert-wrap, .sheet-backdrop, .cook-mode")) return;
      startY = event.touches[0].clientY;
      distance = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (startY === null) return;
      const dy = event.touches[0].clientY - startY;
      if (dy <= 0 || window.scrollY > 0) {
        startY = null;
        setPull(0);
        return;
      }
      distance = Math.min(MAX, dy * 0.5);
      setPull(distance);
    };
    const onEnd = () => {
      if (startY === null) return;
      startY = null;
      if (distance < TRIGGER) {
        setPull(0);
        return;
      }
      running = true;
      setBusy(true);
      setPull(TRIGGER * 0.7);
      void Promise.resolve(refreshRef.current())
        .catch(() => undefined)
        .finally(() => {
          running = false;
          setBusy(false);
          setPull(0);
        });
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [disabled]);

  if (pull <= 0 && !busy) return null;
  return (
    <div className="ui-pull" style={{ height: pull }} aria-hidden={!busy}>
      <span style={{ opacity: busy ? 1 : Math.min(1, pull / TRIGGER), transform: `rotate(${pull * 3}deg)` }}>
        <Spinner size={24} label={busy ? t("common.refreshing") : undefined} />
      </span>
    </div>
  );
}
