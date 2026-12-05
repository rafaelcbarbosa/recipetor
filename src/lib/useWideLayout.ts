import { useEffect, useState } from "react";

/**
 * From 768 px wide the app uses the wide layout: sidebar, list column, detail pane (DESIGN.md 4.20).
 * A phone turned sideways is wide but short, so it keeps the phone layout.
 */
export const WIDE_QUERY = "(min-width: 768px) and (min-height: 500px)";

export function useWideLayout(): boolean {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia(WIDE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(WIDE_QUERY);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}
