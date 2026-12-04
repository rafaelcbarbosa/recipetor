/**
 * Shared entry for the standalone pages (telemetry, app flow). They use the app's own tokens, type,
 * base, shell and component styles, so DESIGN.md applies to them exactly as it does to the app.
 */
import "../styles/tokens.css";
import "../styles/type.css";
import "../styles/base.css";
import "../styles/shell.css";
import "../ui/components.css";
import "./page.css";
import { bindStatusFade } from "../ui/statusFade";

// Build label (DESIGN.md 3.15): the short git commit, injected by vite.config.ts.
for (const label of document.querySelectorAll<HTMLElement>(".ui-build-label")) label.textContent = __COMMIT__;

// Status-bar fade (DESIGN.md 3.2): hidden at the top, fades in as the page scrolls.
for (const fade of document.querySelectorAll<HTMLElement>(".ui-status-fade")) bindStatusFade(fade);
