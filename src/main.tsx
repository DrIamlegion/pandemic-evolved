import { createRoot } from "react-dom/client";
import App from "./App";
import "maplibre-gl/dist/maplibre-gl.css";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);

// Dev-only geometry audit for the always-on chrome (strip, rail, legend, toggles, badge).
// The guard makes the import dead code in a production build, so neither the module nor the
// `__uiAudit` global ships.
if (import.meta.env.DEV) {
  void import("./dev/uiAudit").then((m) => m.installAudit());
  // The UI inspector: ?inspect=1 or Ctrl+Shift+I, collapsed to a pill until asked for.
  void import("./dev/uiInspector").then((m) => m.installInspector());
}
