import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/type.css";
import "./styles/base.css";
import "./styles/shell.css";
import App from "./App";
import { followColorSchemeForAppIcon } from "./lib/pwaIcon";
import { registerServiceWorker } from "./lib/appUpdate";

followColorSchemeForAppIcon();

// Developer gallery of the v2 building blocks: open any page with #/ui (not linked from the app).
const Gallery = React.lazy(() => import("./ui/Gallery"));
const showGallery = window.location.hash === "#/ui";
window.addEventListener("hashchange", () => {
  if ((window.location.hash === "#/ui") !== showGallery) window.location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {showGallery ? (
      <React.Suspense fallback={null}>
        <Gallery />
      </React.Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);

if (import.meta.env.PROD) registerServiceWorker();

// Manifest launch_handler "focus-existing" (DESIGN.md 5.1): a share, a shortcut or a notification
// opened while Recipetor is already open focuses that window and hands the address over here.
type LaunchParams = { targetURL?: string };
const launchQueue = (window as Window & { launchQueue?: { setConsumer: (consumer: (params: LaunchParams) => void) => void } }).launchQueue;
launchQueue?.setConsumer((params) => {
  if (params.targetURL && params.targetURL !== window.location.href) window.location.assign(params.targetURL);
});
