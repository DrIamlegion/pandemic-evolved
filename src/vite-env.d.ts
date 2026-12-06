/// <reference types="vite/client" />

/**
 * The build-time switches the bundle may read. Both ship inside the JavaScript a player downloads,
 * so neither is a secret: a Sentry DSN is a write-only ingest key by design, and the crash card's
 * GitHub link works with no DSN at all.
 */
interface ImportMetaEnv {
  readonly VITE_SENTRY_DSN?: string;
}
