import { useEffect, useState } from "react";
import { APP_VERSION, GITHUB_LATEST_RELEASE_API } from "../config";

/**
 * A newer build than the one running, if there is one.
 *
 * The check is one unauthenticated GET to the repository's latest release, made on the start screen
 * only and cached for the session: a run never asks the network for anything, and a build that
 * cannot reach GitHub (offline, a blocked domain) simply draws nothing. The version compared is the
 * release tag, which is the same string `APP_VERSION` carries, so the banner cannot claim a build
 * the project never tagged.
 */
interface Latest {
  tag: string;
  url: string;
}

/** Dotted numeric compare; a non-numeric suffix (`-beta`) loses to the plain tag it follows. */
function newer(candidate: string, running: string): boolean {
  const parse = (tag: string) => tag.replace(/^v/i, "").split(/[-+]/)[0].split(".").map(Number);
  const a = parse(candidate);
  const b = parse(running);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
    if (left !== right) return left > right;
  }
  return false;
}

export function UpdateBanner() {
  const [latest, setLatest] = useState<Latest | null>(null);

  useEffect(() => {
    const cacheKey = "pandemic.latest-release";
    let cached: string | null = null;
    try {
      cached = sessionStorage.getItem(cacheKey);
    } catch {
      cached = null;
    }
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as Latest;
        if (parsed.tag && newer(parsed.tag, APP_VERSION)) setLatest(parsed);
        return;
      } catch {
        // A stale or hand-edited cache is not worth a second look: the fetch below replaces it.
      }
    }
    const controller = new AbortController();
    fetch(GITHUB_LATEST_RELEASE_API, {
      signal: controller.signal,
      headers: { Accept: "application/vnd.github+json" },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((release: { tag_name?: string; html_url?: string } | null) => {
        if (!release?.tag_name || !release.html_url) return;
        const found = { tag: release.tag_name, url: release.html_url };
        try {
          sessionStorage.setItem(cacheKey, JSON.stringify(found));
        } catch {
          // Blocked storage must not prevent showing or completing the release check.
        }
        if (newer(found.tag, APP_VERSION)) setLatest(found);
      })
      .catch(() => {
        // Offline or blocked: the start screen is complete without this line.
      });
    return () => controller.abort();
  }, []);

  if (!latest) return null;
  return (
    <a
      className="start-update"
      href={latest.url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${latest.tag} is out; this build is ${APP_VERSION}`}
    >
      {latest.tag} AVAILABLE ↗
    </a>
  );
}
