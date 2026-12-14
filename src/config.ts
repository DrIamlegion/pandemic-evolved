/**
 * The community's addresses and the build's label, in one place.
 *
 * The invite is the kind of link that changes without a rebuild of the game's logic, and the bug
 * report needs the repository's issue form. Both are public addresses by definition: nothing here
 * may ever hold a token, a webhook URL or a client secret, because everything in `src/` ships in
 * the bundle the player downloads.
 */
import labels from "./labels.json" with { type: "json" };

export const APP_VERSION = "v1.6.0";
export const GITHUB_REPO_URL = "https://github.com/DrIamlegion/pandemic-evolved";
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues/new`;
/** Where a phone gets the native build, and what the start screen asks for a newer one. */
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases/latest`;
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/DrIamlegion/pandemic-evolved/releases/latest`;
/**
 * The labels come from `src/labels.json`, the one file the issue forms, this bundle and the nightly
 * chaos reporter all share; `scripts/labels.test.mjs` fails when a form drifts from it.
 */
/** The label the nightly fuzzer files under, and the one a crash report joins when it is filed. */
export const AUTO_BUG_LABEL = labels.autoBug;
/** The main bug queue: the one label both platform forms apply to a typed report. */
export const BUG_LABEL = labels.bug;
/** The two platform queues; `discord-issues.yml` turns each into a forum tag. */
export const MOBILE_PLATFORM_LABEL = labels.platforms.mobile;
export const DESKTOP_PLATFORM_LABEL = labels.platforms.desktop;
/** The two platform forms; `.github/ISSUE_TEMPLATE/config.yml` disables blank issues. */
export const MOBILE_ISSUE_TEMPLATE = "mobile-bug.yml";
export const DESKTOP_ISSUE_TEMPLATE = "desktop-bug.yml";
export const DISCORD_INVITE_URL = "https://discord.gg/u98XR5qXaf";
/** The channel a copied report is meant for; the label only, there is no bot in this app. */
export const DISCORD_BUG_CHANNEL = "#bug-reports";
