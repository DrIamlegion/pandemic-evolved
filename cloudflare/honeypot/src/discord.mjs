/**
 * The REST half of the Worker: one fetch wrapper carrying the subrequest budget, the retry rules and
 * the audit-log reason. Keep it dependency-free and free of Node-only APIs: it runs in workerd.
 */

export const API = "https://discord.com/api/v10";

// Every ban, unban and delete this Worker makes says why in the audit log, and the sweep reads that
// reason back to find a soft ban whose unban never landed.
export const AUDIT_REASON = "honeypot soft ban";

const RETRY_BACKOFF_MS = 400;

// The free plan allows 50 subrequests per invocation. A run that reaches the cap leaves the rest of
// the channel for the next minute instead of failing, and the cap keeps the sweep smaller than the
// budget even with several offenders. A retry spends a subrequest like any other call, so the count
// below is per attempt: a call that retries twice costs three.
export const SUBREQUEST_BUDGET = 44;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function client(env) {
  let used = 0;
  async function call(method, path, body, reason) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      // Counted per attempt, not per call: a 429 or 5xx retry spends a real subrequest, and `left()`
      // has to see it or the sweep keeps going on a budget it has already spent.
      used += 1;
      const headers = {
        Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": "pandemic-evolved-discord-honeypot-worker (1.1)",
      };
      // Discord's reason header is URI-encoded; the audit log stores it decoded. The cap is 512 bytes.
      if (reason) headers["X-Audit-Log-Reason"] = encodeURIComponent(reason).slice(0, 512);
      let response;
      try {
        response = await fetch(`${API}${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (error) {
        if (attempt === 3) throw error;
        await sleep(RETRY_BACKOFF_MS * attempt);
        continue;
      }
      if (response.status === 429 || response.status >= 500) {
        if (attempt === 3) throw new Error(`${method} ${path} → ${response.status} after ${attempt} attempts`);
        // A 429 names its own wait; a 5xx does not, and the next tick is only a minute away.
        const retryAfter = Number(response.headers.get("retry-after") ?? "1") * 1000;
        await sleep(response.status === 429 ? Math.min(retryAfter, 5000) : RETRY_BACKOFF_MS * attempt);
        continue;
      }
      const text = await response.text();
      if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text.slice(0, 200)}`);
      return text ? JSON.parse(text) : null;
    }
  }
  return { call, left: () => SUBREQUEST_BUDGET - used };
}
