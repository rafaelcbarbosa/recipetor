import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/type.css";
import "./styles/base.css";
import "./styles/shell.css";
import App from "./App";
import { followColorSchemeForAppIcon } from "./lib/pwaIcon";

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

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js");
  });
}
