import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import {
  INTEL_MODELS,
  INTEL_TIMEOUT_MS,
  intelPrompt,
  normaliseIntel,
} from "../src/news/intel.ts";
import type { IntelSnapshot } from "../src/news/intel.ts";

/**
 * The live desk, server side. It exists so the key never reaches the browser: the client posts a
 * compact snapshot, this handler asks Gemini for one JSON bulletin and returns it.
 *
 * `204 No Content` is the normal answer for "desk is off or out of time" — no key, a slow model, a
 * malformed answer, a wrong method. The game treats it as "keep the local copy", so a run with no
 * key behaves exactly like one from before this route existed.
 *
 * Models are tried in order inside one shared deadline: Google retires flash models for new keys
 * (404) and rate-limits busy ones (503), and either way the next name in the chain gets the rest of
 * the budget instead of the whole bulletin being lost.
 *
 * An exhausted key is the one case that must not be retried: `429 RESOURCE_EXHAUSTED` is the
 * account's budget, not a busy model, so retrying it only burns the 3.5s ceiling and ends in the
 * same 204 — with the reason logged as `deadline` instead of the truth. The route therefore asks the
 * SDK for a single attempt and answers a 429 at once as `[intel] 204 (quota)`.
 */

const MAX_BODY = 8 * 1024;

interface IntelRequest {
  method?: string;
  body?: unknown;
}

interface IntelResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function readBody(body: unknown): string {
  if (typeof body === "string") return body;
  if (body && typeof body === "object") {
    try {
      return JSON.stringify(body);
    } catch {
      return "";
    }
  }
  return "";
}

function isSnapshot(value: unknown): value is IntelSnapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.strainName === "string" &&
    typeof s.pathogenType === "string" &&
    typeof s.day === "number" &&
    typeof s.cureProgress === "number" &&
    Array.isArray(s.evolvedTraits)
  );
}

/** A 429 is the key's own budget: answer at once instead of letting the SDK spend the deadline on it.
 *  The status is on `ApiError.status`; the message check is the fallback for an error that carries
 *  the provider's prose but not the field. */
function isQuota(error: unknown): boolean {
  const e = error as { status?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (e.status === 429) return true;
  const text = typeof e.message === "string" ? e.message : "";
  return /\b429\b/.test(text) || /RESOURCE_EXHAUSTED/.test(text);
}

/** Never let a provider message carry the credential into a log line: strip anything shaped like a
 *  Gemini key or a `key=` query parameter before it is printed. */
function redact(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .replace(/AIza[\w-]{10,}/g, "[redacted]")
    .replace(/key=[^&\s"']+/gi, "key=[redacted]")
    .slice(0, 300);
}

function bail(response: IntelResponse, reason: string) {
  console.warn(`[intel] 204 (${reason})`);
  response.statusCode = 204;
  response.end();
}

export default async function handler(request: IntelRequest, response: IntelResponse) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") {
    response.statusCode = 405;
    response.end();
    return;
  }

  const raw = readBody(request.body);
  let snapshot: unknown = null;
  try {
    snapshot = JSON.parse(raw);
  } catch {
    snapshot = null;
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) return bail(response, "no key");
  if (raw.length === 0) return bail(response, "empty body");
  if (raw.length > MAX_BODY) return bail(response, "body too large");
  if (!isSnapshot(snapshot)) return bail(response, "bad snapshot");

  // The SDK retries five times by default with a one-second first backoff, which is longer than the
  // whole budget: one attempt here, and the model chain above is the only retry the desk needs.
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { retryOptions: { attempts: 1 } } });
  const deadline = Date.now() + INTEL_TIMEOUT_MS;
  let reason = "no model answered";

  for (const model of INTEL_MODELS) {
    const budget = deadline - Date.now();
    if (budget < 400) {
      reason = "deadline";
      break;
    }
    try {
      // The race is what guarantees the ceiling even if a socket hangs, because the route must
      // never hold the game's request open.
      const answer = await Promise.race([
        ai.models.generateContent({
          model,
          contents: intelPrompt(snapshot),
          // LOW thinking measures ~1.6s on 3.5-flash; the default level lands at ~3.6s and would
          // lose the bulletin to the ceiling more often than not.
          config: {
            responseMimeType: "application/json",
            temperature: 0.8,
            maxOutputTokens: 512,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), budget)),
      ]);
      const text = answer?.text;
      if (!text) {
        reason = `${model}: no text`;
        continue;
      }
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        reason = `${model}: non-JSON answer`;
        continue;
      }
      const report = normaliseIntel(parsed);
      if (!report) {
        reason = `${model}: answer rejected`;
        continue;
      }
      console.log(`[intel] 200 (${model})`);
      response.statusCode = 200;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(report));
      return;
    } catch (error) {
      if (isQuota(error)) return bail(response, "quota");
      reason = `${model}: ${redact(error)}`;
    }
  }

  bail(response, reason);
}
