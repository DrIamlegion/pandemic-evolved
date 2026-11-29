import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { POOLS, planPool, readPool, savePoolEdit } from "./pool.mjs";

/**
 * `news:clip --topic` edits src/news/footage.ts as text, which is the one thing
 * it can get wrong without any encode check noticing. Three ways it matters are
 * held down here: a comment that quotes a pool, a name that already belongs to
 * another topic, and a hand edit landing while the encode is still running.
 *
 * None of them needs a video, so these call the pool code directly — the encoder
 * is the other half of the script and has its own checks.
 *
 * The fixture is a stand-in, though, so the last test reads the real footage.ts:
 * its pools are the contract, and a reformat there should fail a test rather than
 * leave the suite green while `--topic` no longer finds a pool.
 */

/** Close enough to the real file to exercise every shape in POOLS. */
const SOURCE = `// Which clip belongs to which kind of bulletin.
// A cure milestone reads cure: ["lab-suits"] from the pool below, so the lookup
// has to ignore text that is not the start of a line.
const BY_TOPIC = {
  detection: ["first-cases"],
  cure: ["lab-suits", "vaccine-queue"],
  deaths: ["bodies"],
  collapse: ["grid-down"],
} as const;

const FALLBACK: readonly string[] = ["street-ambulance-a"];
`;

/** Run `fn` against a throwaway footage.ts holding `text`. */
function withFootage(text, fn) {
  const dir = mkdtempSync(join(tmpdir(), "news-clip-pool-"));
  const file = join(dir, "footage.ts");
  writeFileSync(file, text);
  try {
    return fn(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const line = (text, start) => text.split("\n").find((l) => l.startsWith(start));

test("a comment quoting a pool does not capture the edit", () => {
  assert.deepEqual(Object.keys(POOLS), ["detection", "cure", "deaths", "collapse", "fallback"]);
  assert.deepEqual(readPool(SOURCE, "cure").names, ["lab-suits", "vaccine-queue"]);
  assert.deepEqual(readPool(SOURCE, "fallback").names, ["street-ambulance-a"]);

  const edit = planPool(SOURCE, "cure", "new-clip");
  assert.equal(edit.changed, true);
  assert.equal(edit.count, 3);
  assert.match(edit.text, /^  cure: \["lab-suits", "vaccine-queue", "new-clip"\],$/m);

  // The comment above the pools is byte-identical, and the name did not land in it.
  const seen = line(edit.text, "// A cure milestone reads cure:");
  assert.ok(seen, "the comment should still be there");
  assert.equal(seen, line(SOURCE, "// A cure milestone reads cure:"));
  assert.ok(!seen.includes("new-clip"));
});

test("a name that already belongs to another topic is refused", () => {
  assert.throws(() => planPool(SOURCE, "deaths", "lab-suits"), /already listed under cure/);
  // The same pool is the re-run case, which is not a conflict.
  assert.equal(planPool(SOURCE, "cure", "lab-suits").changed, false);
});

test("a hand edit made while the encode ran survives the write", () => {
  withFootage(SOURCE, (file) => {
    // Before encoding: the run checks the pools and finds no conflict.
    planPool(readFileSync(file, "utf8"), "cure", "new-clip");
    // During the encode: somebody adds a name by hand.
    writeFileSync(
      file,
      SOURCE.replace('"lab-suits", "vaccine-queue"]', '"lab-suits", "vaccine-queue", "manual-add"]'),
    );

    assert.deepEqual(savePoolEdit(file, "cure", "new-clip"), { changed: true, count: 4 });
    const saved = readFileSync(file, "utf8");
    assert.match(saved, /^  cure: \["lab-suits", "vaccine-queue", "manual-add", "new-clip"\],$/m);
    // Nothing but the pool line was rewritten.
    assert.equal(saved.replace(/^  cure: .*$/m, ""), SOURCE.replace(/^  cure: .*$/m, ""));

    // A second run over the result is a no-op, not a duplicate.
    assert.deepEqual(savePoolEdit(file, "cure", "new-clip"), { changed: false, count: 4 });
    assert.equal(readFileSync(file, "utf8"), saved);
  });
});

test("the write re-checks the file it is saving into", () => {
  // The hand edit moved the clip to another pool while the encode ran.
  const moved = SOURCE.replace('"lab-suits", "vaccine-queue"]', '"lab-suits"]').replace(
    'deaths: ["bodies"]',
    'deaths: ["bodies", "new-clip"]',
  );
  withFootage(moved, (file) => {
    assert.throws(() => savePoolEdit(file, "cure", "new-clip"), /already listed under deaths/);
    assert.equal(readFileSync(file, "utf8"), moved, "a refused edit writes nothing");
  });
});

/** The pools as the game ships them today — the contract `--topic` edits. */
const TODAY = {
  detection: ["who-briefing"],
  cure: ["lab-suits", "vaccine-queue"],
  deaths: ["field-triage"],
  collapse: ["airport-empty"],
  fallback: ["street-ambulance-a", "street-ambulance-b"],
};

const REAL = fileURLToPath(new URL("../src/news/footage.ts", import.meta.url));

const poolsOf = (text) =>
  Object.fromEntries(Object.keys(POOLS).map((kind) => [kind, readPool(text, kind).names]));

test("the real footage.ts resolves all five pools, with today's names still leading", () => {
  const text = readFileSync(REAL, "utf8");
  const pools = poolsOf(text);
  assert.deepEqual(Object.keys(pools).sort(), Object.keys(TODAY).sort());

  // A prefix, not an exact match: `--topic` appends to these pools, so today's
  // names have to still lead each one. A reorder, a removal or a reformat fails
  // here; a clip added at the end does not, which is what keeps one ingest from
  // leaving the suite red.
  for (const [kind, today] of Object.entries(TODAY)) {
    assert.deepEqual(pools[kind].slice(0, today.length), today, `${kind} should still open with ${today.join(", ")}`);
  }

  // An edit planned against the real file appends in order and leaves every other
  // pool alone, so the lookup is reading the object the game reads.
  const after = poolsOf(planPool(text, "cure", "clip-under-test").text);
  for (const [kind, today] of Object.entries(TODAY)) {
    assert.deepEqual(after[kind].slice(0, today.length), today, `${kind} after an edit`);
  }
  assert.deepEqual(after.cure, [...pools.cure, "clip-under-test"]);
});
