import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The Android shell around the same `dist/` the browser loads.
 *
 * Nothing is bundled twice: `npm run build` writes the game, `npx cap sync android` copies that
 * build into the app's assets, and the WebView opens it from `https://localhost`. The scheme is
 * not cosmetic — a page served from `http` is an insecure origin, and the game's service worker,
 * clipboard and fullscreen calls are all refused there.
 *
 * `base: "./"` in `vite.config.ts` is what makes one build work in all three places: a domain
 * root, a GitHub Pages subpath, and this file://-like WebView origin.
 */
const config: CapacitorConfig = {
  appId: "io.github.driamlegion.pandemic_evolved",
  appName: "Pandemic: Evolved",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
};

export default config;
