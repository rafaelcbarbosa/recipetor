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
import { buildLabelText, watchBuildStatus } from "../lib/latestCommit";

// Build label (DESIGN.md 3.15): the short git commit, injected by vite.config.ts, checked against
// the latest commit on GitHub ("✓ id" when current, "new > current" when not).
const BUILD_TITLES = { unknown: "Build commit", latest: "Latest commit on GitHub", behind: "Newer commit on GitHub > this build" };
for (const label of document.querySelectorAll<HTMLElement>(".ui-build-label")) {
  label.textContent = __COMMIT__;
  watchBuildStatus(__COMMIT__, (status) => {
    label.textContent = buildLabelText(status);
    label.title = BUILD_TITLES[status.state];
  });
}

// Status-bar fade (DESIGN.md 3.2): hidden at the top, fades in as the page scrolls.
for (const fade of document.querySelectorAll<HTMLElement>(".ui-status-fade")) bindStatusFade(fade);
