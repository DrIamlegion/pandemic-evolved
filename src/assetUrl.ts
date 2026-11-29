/**
 * A `public/` file's URL, resolved from the document and not from the domain root.
 *
 * `base: "./"` lets one `dist/` sit at a domain root or under GitHub Pages' `/<repo>/`, but it can
 * only rewrite paths the bundler can see. A string built at runtime — `/news/x.mp4` — would still
 * climb out of the subpath, so every public file goes through this join. `BASE_URL` is `./` in a
 * build and `/` in dev; outside Vite (the node test suites) it is absent and `/` is the right
 * answer for a server rooted at the project.
 */
export function assetUrl(path: string): string {
  const env = (import.meta.env ?? {}) as { BASE_URL?: string };
  return `${env.BASE_URL ?? "/"}${path.replace(/^\/+/, "")}`;
}
