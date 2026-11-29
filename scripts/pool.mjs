// The pool half of news:clip: finding a topic pool in src/news/footage.ts and
// adding one name to it. Kept apart from the encoder so the editing rules can be
// tested without a video — they are the only part of the tool that writes source.
import { readFileSync, writeFileSync } from "node:fs";

/** The five pools, keyed by the --topic value, each with the text that opens it. */
export const POOLS = {
  detection: "detection: [",
  cure: "cure: [",
  deaths: "deaths: [",
  collapse: "collapse: [",
  fallback: "const FALLBACK: readonly string[] = [",
};

/**
 * One pool's entries, located by its opening text rather than a per-pool regex.
 * That text has to be the first thing on its line, so a comment quoting
 * `cure: [` — the doc block above the pools does discuss topics — cannot
 * capture the edit.
 */
export function readPool(text, kind) {
  const open = POOLS[kind];
  if (!open) throw new Error(`unknown topic ${JSON.stringify(kind)}`);
  let at = -1;
  for (let i = text.indexOf(open); i >= 0; i = text.indexOf(open, i + 1)) {
    if (!text.slice(text.lastIndexOf("\n", i) + 1, i).trim()) {
      at = i;
      break;
    }
  }
  const close = at < 0 ? -1 : text.indexOf("]", at + open.length);
  if (at < 0 || close < 0) throw new Error(`src/news/footage.ts has no ${kind} pool in the expected shape`);
  const body = text.slice(at + open.length, close);
  return {
    body,
    names: [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    start: at + open.length,
    end: close,
  };
}

/**
 * Work out the pool edit, as the whole new file text, or throw.
 *
 * Pure, so the run can ask it twice: before encoding, where a conflict or a pool
 * that no longer matches its shape has to fail while nothing has been written,
 * and again at save time against the file as it is then.
 *
 * `changed: false` means the name is already in that pool — the re-run case,
 * which is not an error.
 */
export function planPool(text, kind, clip) {
  for (const other of Object.keys(POOLS)) {
    if (other !== kind && readPool(text, other).names.includes(clip)) {
      throw new Error(`"${clip}" is already listed under ${other}; a clip belongs to one pool`);
    }
  }
  const pool = readPool(text, kind);
  if (pool.names.includes(clip)) return { changed: false, count: pool.names.length };
  const body = pool.body.trim();
  const entries = body ? `${body.replace(/,\s*$/, "")}, "${clip}"` : `"${clip}"`;
  return {
    changed: true,
    count: pool.names.length + 1,
    text: text.slice(0, pool.start) + entries + text.slice(pool.end),
  };
}

/**
 * Apply the edit to `path` and report what happened. The file is read here
 * rather than taken from the earlier plan: an encode runs for seconds and
 * footage.ts can be edited by hand in that window, so the write plans against
 * the file as it is now instead of saving a snapshot over the edit. A hand edit
 * that already added the clip makes this a no-op; one that moved it to another
 * pool throws.
 */
export function savePoolEdit(path, kind, clip) {
  const edit = planPool(readFileSync(path, "utf8"), kind, clip);
  if (edit.changed) writeFileSync(path, edit.text);
  return { changed: edit.changed, count: edit.count };
}
