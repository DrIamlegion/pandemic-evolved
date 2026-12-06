import { createRoot } from "react-dom/client";
import App from "./App";
import { CrashBanner } from "./components/CrashBanner";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";

// The crash card sits beside the app rather than inside it: a screen whose own tree threw must not
// be the thing that has to render the report of it.
createRoot(document.getElementById("root")!).render(
  <>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
    <CrashBanner />
  </>,
);

// "Add to Home Screen" needs the production build's offline shell (`public/sw.js`). It is not
// registered from `npm run dev`: a worker caching Vite's live modules would serve a stale tab, and
// the game is reviewed there, not played from a home screen. A failed registration (an itch.io
// iframe, a browser without workers) leaves the game running online, so it is only warned about.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .catch((error: unknown) =>
        console.warn("[pwa] the offline shell did not install:", error),
      );
  });
}

// Dev-only geometry audit for the always-on chrome (strip, rail, legend, toggles, badge).
// The guard makes the import dead code in a production build, so neither the module nor the
// `__uiAudit` global ships.
if (import.meta.env.DEV) {
  void import("./dev/uiAudit").then((m) => m.installAudit());
  // The UI inspector: ?inspect=1 or Ctrl+Shift+I, collapsed to a pill until asked for.
  void import("./dev/uiInspector").then((m) => m.installInspector());
}
