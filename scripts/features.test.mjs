import test, { before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { allClipNames, newsClipFor } from "../src/news/footage.ts";

/** Feature-level tests: every one of these is a rule the player can see. */

const OUT = "node_modules/.cache/pandemic-features";
let sim;
let endScreen;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/sim-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "sim-harness.mjs" } },
    },
  });
  sim = await import(pathToFileURL(resolve(OUT, "sim-harness.mjs")).href);

  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/end-harness.tsx",
      outDir: `${OUT}-end`,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "end-harness.mjs" } },
    },
  });
  endScreen = await import(pathToFileURL(resolve(`${OUT}-end`, "end-harness.mjs")).href);
});

const BASE = {
  diseaseName: "TEST",
  pathogen: "bacteria",
  difficulty: "normal",
  origin: "usa",
  seed: 11,
};

const infectedRegions = (st) =>
  Object.values(st.regions).filter((r) => r.infected + r.dead + r.immune > 0).length;

// The magnitudes are design values that move (see the note above `GENES`), so this asserts the wiring —
// a run starts with what `geneEffects` says it does — and only that the effects are non-zero.
test("genes change the opening state", () => {
  const used = ["atp", "aerocyte", "teracyte", "cryophile"];
  const plain = sim.startGame({ ...BASE });
  const withGenes = sim.startGame({ ...BASE, genes: used });
  const fx = sim.geneEffects(used);
  assert.ok(fx.startDna > 0 && fx.air > 0 && fx.land > 0 && fx.cold > 0);
  assert.equal(withGenes.dna, plain.dna + fx.startDna);
  assert.equal(withGenes.stats.air, plain.stats.air + fx.air);
  assert.equal(withGenes.stats.land, plain.stats.land + fx.land);
  assert.equal(withGenes.stats.cold, plain.stats.cold + fx.cold);
});

test("mutation genes decide whether the virus drifts at all", () => {
  const none = sim.startGame({ ...BASE, pathogen: "virus", genes: ["creationist"] });
  const many = sim.startGame({ ...BASE, pathogen: "virus", genes: ["darwinist"] });
  for (let i = 0; i < 150; i++) {
    sim.stepDay(none);
    sim.stepDay(many);
  }
  const drifts = (st) => st.news.filter((n) => /^Genetic drift/.test(n.text)).length;
  assert.equal(drifts(none), 0, "Creationist must suppress every spontaneous mutation");
  assert.ok(drifts(many) >= 1, "Darwinist should still mutate");
});

test("scenarios change the rules without changing the difficulty", () => {
  const open = sim.startGame({ ...BASE });
  const sealed = sim.startGame({ ...BASE, scenario: "sealed" });
  for (let i = 0; i < 45; i++) {
    sim.stepDay(open);
    sim.stepDay(sealed);
  }
  // Same seed, so the only difference is the closed airports.
  assert.ok(
    infectedRegions(sealed) <= infectedRegions(open),
    `sealed borders reached ${infectedRegions(sealed)} regions, standard ${infectedRegions(open)}`,
  );
  assert.equal(sim.startGame({ ...BASE, scenario: "frozen" }).scenarioFx.cold, 3);
  assert.equal(sim.startGame({ ...BASE, scenario: "antivax" }).scenarioFx.cureSpeed, 0.6);
});

test("the shipped priority cure trails the capacity stock while the outbreak is small", () => {
  // `cureMode` defaults to `priority`: each region's own outbreak has to grow before it funds research,
  // so early cure progress must sit below the flat stock. A world with no cases sits at the floor (0.4
  // of the stock), which is what this guards — the direction, not the size. The default is asserted
  // here because `--cure=global` is only the arm if the game is not on it.
  assert.equal(sim.startGame({ ...BASE }).cureMode, "priority");
  const runDays = (cureMode) => {
    const st = sim.startGame({ ...BASE, cureMode });
    // Two symptoms raise severity past the detection line, so the clock exists to compare at all.
    st.dna = 60;
    sim.buyNode(st, "s_fever");
    sim.buyNode(st, "s_coughing");
    for (let day = 0; day < 200 && st.phase === "playing"; day++) sim.stepDay(st);
    return st;
  };
  const global = runDays("global");
  const priority = runDays("priority");
  assert.ok(global.detectedDay !== null, "the run has to be detected before any cure exists");
  assert.ok(global.cure > 0, "the shipped clock must have started");
  assert.ok(
    priority.cure < global.cure,
    `priority cure ${priority.cure} should trail global ${global.cure}, not lead it`,
  );
});

test("rounding dust does not decide when the research floor takes over", () => {
  // `priorityFactor` reads each region's healthy population — a subtraction of four large counts. Two
  // engines building those counts in the same order can still leave 3e-9 of a person in one and 0 in the
  // other, and that dust used to decide *when* the world fell back to the floor: Chromium kept 3.3e-9
  // alive in Oceania on day 213 where Node had 0, and the same link researched 6% slower there for the
  // rest of the run. A world nobody is left in funds nothing, whether the arithmetic says 0 or dust.
  const st = sim.startGame({ ...BASE, mode: "cure" });
  for (const def of sim.REGIONS_LIST) {
    const r = st.regions[def.id];
    r.infected = 0;
    r.dead = def.pop * 0.3;
    r.immune = def.pop - r.dead;
  }
  assert.equal(sim.priorityFactor(st), sim.PRIORITY_CURE.floor);
  const dust = sim.REGIONS_LIST[0];
  st.regions[dust.id].immune = dust.pop - st.regions[dust.id].dead - 3.259629011154175e-9;
  assert.equal(sim.priorityFactor(st), sim.PRIORITY_CURE.floor, "dust is not a lab");
});

test("the last mile speeds the world's cure up and leaves the pathogen's clock alone", () => {
  // The endgame push is the world's rule: with the cure in hand and cases rare, the same stock goes
  // further as the last cases are hunted down. The other chair's clock is calibrated by the gate, so it
  // must not read the rule at all.
  const gain = (mode, cure) => {
    const st = sim.startGame({ ...BASE, mode });
    st.detectedDay = 5;
    st.cure = cure;
    for (const r of Object.values(st.regions)) r.infected = Math.max(r.infected, 2000);
    const before = st.cure;
    sim.stepDay(st);
    return st.cure - before;
  };
  const late = gain("cure", sim.CURE.latePush.afterCure + 5);
  const early = gain("cure", sim.CURE.latePush.afterCure - 5);
  assert.ok(late > early * 2, `the last mile should be faster: ${late} against ${early}`);
  const pathogenLate = gain("pathogen", sim.CURE.latePush.afterCure + 5);
  const pathogenEarly = gain("pathogen", sim.CURE.latePush.afterCure - 5);
  assert.ok(
    Math.abs(pathogenLate - pathogenEarly) < pathogenEarly * 0.1,
    `the pathogen's clock must not read it: ${pathogenLate} against ${pathogenEarly}`,
  );
});

test("devolving refunds a share and refuses to strand its children", () => {
  const st = sim.startGame({ ...BASE, genes: ["atp"] });
  assert.equal(sim.buyNode(st, "t_air1"), true);
  const before = st.dna;
  const refund = sim.refundFor("t_air1", "bacteria");
  assert.equal(refund, Math.floor(8 * 0.6));
  assert.equal(sim.sellNode(st, "t_air1"), true);
  assert.equal(st.dna, before + refund);
  assert.equal(st.purchased.t_air1, undefined);

  const chain = sim.startGame({ ...BASE, genes: ["atp"] });
  chain.dna = 100;
  sim.buyNode(chain, "t_air1");
  sim.buyNode(chain, "t_air2");
  assert.equal(sim.sellNode(chain, "t_air1"), false, "t_air2 still depends on it");
  assert.equal(sim.sellNode(chain, "t_air2"), true);
  assert.equal(sim.sellNode(chain, "t_air1"), true);
});

test("DNA bubbles are banked on click, or at the start of the next day", () => {
  const clicked = sim.startGame({ ...BASE });
  let guard = 0;
  while (!clicked.bubbles.length && guard++ < 60) sim.stepDay(clicked);
  assert.ok(clicked.bubbles.length, "the run should have produced a bubble");
  const bubble = clicked.bubbles[0];
  const dna = clicked.dna;
  assert.equal(sim.popBubble(clicked, bubble.id), bubble.amount);
  assert.equal(clicked.dna, dna + bubble.amount);
  assert.equal(sim.popBubble(clicked, bubble.id), 0, "a collected bubble is gone");

  const ignored = sim.startGame({ ...BASE });
  guard = 0;
  while (!ignored.bubbles.length && guard++ < 60) sim.stepDay(ignored);
  const owed = ignored.bubbles.reduce((n, b) => n + b.amount, 0);
  const before = ignored.dna;
  // A calibrated arm (no `live`) keeps the one-day clock the gate was measured at; `bubbles.test.mjs`
  // holds the player's longer window.
  sim.stepDay(ignored);
  assert.equal(ignored.dna, before + owed, "ignoring a bubble must not lose the DNA");
});

test("spore bursts seed a region, spend a charge and wait out the cooldown", () => {
  const fungus = sim.startGame({ ...BASE, pathogen: "fungus" });
  fungus.dna = 60;
  assert.equal(sim.buyNode(fungus, "a_fungal_spores"), true);
  assert.equal(fungus.spores, sim.SPORE_CHARGES);

  const before = infectedRegions(fungus);
  assert.equal(sim.fireSpore(fungus), true);
  assert.equal(infectedRegions(fungus), before + 1);
  assert.equal(fungus.spores, sim.SPORE_CHARGES - 1);
  assert.equal(sim.fireSpore(fungus), false, "cooldown must hold");

  const bacteria = sim.startGame({ ...BASE });
  bacteria.dna = 100;
  assert.equal(sim.buyNode(bacteria, "a_fungal_spores"), false, "signature traits stay with their pathogen");
});

test("a run records its history and its moves", () => {
  const st = sim.startGame({ ...BASE });
  for (let i = 0; i < 5; i++) sim.stepDay(st);
  assert.equal(st.history.length, 5);
  assert.equal(st.history.at(-1).day, st.day);

  st.dna = 50;
  sim.buyNode(st, "t_air1");
  assert.deepEqual(st.moves.at(-1), { day: st.day, nodeId: "t_air1" });
});

test("winning unlocks the next pathogen, brutal and the scenarios", () => {
  const st = sim.startGame({ ...BASE, difficulty: "normal" });
  st.phase = "won";
  const share = (sim.REGIONS_TOTAL_POP * 0.96) / 34;
  for (const id of Object.keys(st.regions)) st.regions[id].dead = share;

  const { unlocked, progress } = sim.recordWin(st);
  assert.ok(unlocked.includes("virus"), "bacteria should unlock virus");
  assert.ok(!unlocked.includes("fungus"), "fungus must wait for a virus win");
  assert.ok(unlocked.includes("brutal"));
  assert.ok(unlocked.includes("scenarios"));
  assert.ok(progress.pathogens.includes("virus"));
});

test("cure-mode progression rewards cure wins and ignores cure defeats", () => {
  const lostCure = sim.startGame({ ...BASE, mode: "cure", difficulty: "normal" });
  lostCure.phase = "won"; // pathogen won -> world chair lost
  const onDefeat = sim.recordWin(lostCure);
  assert.deepEqual(onDefeat.unlocked, [], "a cure defeat must not unlock anything");
  assert.equal(onDefeat.progress.wins, 0);

  const wonCure = sim.startGame({ ...BASE, mode: "cure", difficulty: "normal" });
  wonCure.phase = "lost"; // cure completed -> world chair won
  const onWin = sim.recordWin(wonCure);
  assert.ok(onWin.unlocked.includes("virus"), "a cure win unlocks the next pathogen");
  assert.ok(onWin.unlocked.includes("brutal"));
  assert.equal(onWin.progress.wins, 1);
  assert.equal(sim.medalCount(onWin.progress), 1, "a win records its mastery medal");
  assert.equal(onWin.progress.medals[sim.medalKey("cure", "bacteria", "normal")], true);
});

test("finalActStatus triggers on cure sprint and worldEpilogue distinguishes endemic vs eradication", () => {
  const st = sim.startGame({ ...BASE, mode: "cure", difficulty: "normal" });
  assert.equal(sim.finalActStatus(st, sim.totals(st)), null, "opening day is not final act");

  st.cure = 80;
  const act = sim.finalActStatus(st, sim.totals(st));
  assert.ok(act, "cure >= 75 enters Final Act");
  assert.equal(act.tone, "cure");
  assert.match(act.phaseLabel, /FINAL ACT/);

  st.phase = "lost";
  st.ending = "cure";
  for (const r of Object.values(st.regions)) r.dormantReservoir = 0;
  const erad = sim.worldEpilogue(st, sim.totals(st));
  assert.equal(erad.verdict, "TOTAL ERADICATION");
  assert.equal(erad.survivingReservoirs, 0);

  st.regions.usa.dormantReservoir = 40;
  const endemic = sim.worldEpilogue(st, sim.totals(st));
  assert.equal(endemic.verdict, "ENDEMIC EQUILIBRIUM");
  assert.equal(endemic.survivingReservoirs, 1);
});

test("titanIntercept prioritizes active bait traps and titanDebrief summarizes opponent profile", () => {
  const st = sim.startGame({ ...BASE, titan: true, difficulty: "normal" });
  assert.equal(sim.titanIntercept(st), null, "quiet titan produces no intercept");

  st.titan.dominant = "stealth";
  st.titan.confidence = 0.62;
  const read = sim.titanIntercept(st);
  assert.ok(read && read.tone === "read");
  assert.match(read.headline, /STEALTH SPREAD/);

  st.titan.trap = { region: "japan", closesOn: 12 };
  st.day = 11;
  const trap = sim.titanIntercept(st);
  assert.ok(trap && trap.tone === "trap", "active trap takes priority over pattern read");
  assert.match(trap.headline, /JAPAN/);

  const debrief = sim.titanDebrief(st);
  assert.ok(debrief);
  assert.equal(debrief.rival, "Titan Director");
  assert.equal(debrief.patternLabel, "Stealth Spread");
});

test("crisis dilemmas trigger only on live runs, resolve once, and apply exact trade-offs", () => {
  const sweepRun = sim.startGame({ ...BASE, live: false });
  sweepRun.detectedDay = 10;
  sweepRun.cure = 25;
  assert.equal(
    sim.nextDilemma(sweepRun, sim.totals(sweepRun), new Set()),
    null,
    "non-live balance runs must never trigger dilemmas",
  );

  const liveRun = sim.startGame({ ...BASE, live: true });
  liveRun.detectedDay = 10;
  liveRun.cure = 25;
  const resolved = new Set();
  const first = sim.nextDilemma(liveRun, sim.totals(liveRun), resolved);
  assert.ok(first && first.id === "global-summit");

  const dnaBefore = liveRun.dna;
  const echo = sim.resolveDilemma(liveRun, first.id, "b");
  assert.ok(echo && echo.includes("+8 DNA"));
  assert.equal(liveRun.dna, dnaBefore + 8);
  resolved.add(first.id);
  assert.equal(
    sim.nextDilemma(liveRun, sim.totals(liveRun), resolved),
    null,
    "resolved dilemma does not re-trigger",
  );

  const cureRun = sim.startGame({ ...BASE, mode: "cure", live: true });
  cureRun.cure = 78;
  cureRun.regions.usa.dormantReservoir = 40;
  const cureResolved = new Set(["fast-track-trial", "emergency-relief"]);
  const finalDilemma = sim.nextDilemma(cureRun, sim.totals(cureRun), cureResolved);
  assert.ok(finalDilemma && finalDilemma.id === "final-rollout-protocol");
  sim.resolveDilemma(cureRun, finalDilemma.id, "b");
  assert.equal(cureRun.regions.usa.dormantReservoir, 15, "reservoir sweep cuts dormant pockets by 25");
});

test("cure sitrep never recommends a lever the current budget cannot buy", () => {
  const st = sim.startGame({ ...BASE, mode: "cure", difficulty: "normal" });
  st.researchCapacity = 30;
  st.budget = 4; // enough for lockdown ($4m), short of vaccinate ($5m) and labs ($6m)
  const low = sim.sitrep(st, sim.totals(st));
  assert.match(low.objective, /^HOLD —/, "must hold instead of advising an unaffordable $6m lab");

  st.budget = 6;
  const funded = sim.sitrep(st, sim.totals(st));
  assert.match(funded.objective, /^FUND THE LABS/, "advises labs once $6m is in hand");
});

test("dailyPlan fallback matches WebCrypto SHA-256 byte-for-byte", async () => {
  const date = new Date("2026-12-07T12:00:00Z");
  const native = await sim.dailyPlan(date);
  const original = globalThis.crypto;
  Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
  try {
    const fallback = await sim.dailyPlan(date);
    assert.deepEqual(fallback, native);
  } finally {
    Object.defineProperty(globalThis, "crypto", { value: original, configurable: true });
  }
});

test("the broadcast insert is readable and its dismiss button is a tab stop", () => {
  const html = endScreen.renderReport();
  assert.match(html, /GNN/);
  assert.match(html, /GLOBAL NEWS NETWORK/);
  assert.match(html, /LIVE/);
  assert.match(html, /WHO identifies HARNESS/);
  assert.match(html, /INFECTED/);
  assert.match(html, /CURE/);
  // The live region speaks the event, so the desk is not a second announcer; but
  // it is readable content, and a focusable button inside `aria-hidden` would
  // contradict that and leave the keyboard no way to close it. The footage strip
  // is the one hidden region: decoration over copy that already says everything,
  // so it must start a silent, self-running clip and carry nothing focusable.
  const deskTag = html.match(/<aside[^>]*>/)?.[0] ?? "";
  assert.ok(deskTag, "the desk renders an aside");
  assert.ok(!/aria-hidden/.test(deskTag), "the desk must not be hidden from assistive tech");
  assert.ok(!/<button[^>]*aria-hidden/.test(html), "no control sits in a hidden subtree");
  assert.match(html, /<div class="news-feed" aria-hidden="true">/, "footage is decorative");
  assert.match(
    html,
    /<video[^>]*src="\/news\/who-briefing\.mp4"[^>]*\bautoplay=""[^>]*\bmuted=""/i,
    "a detection bulletin cuts to the press conference, silent and self-running",
  );
  assert.match(
    html,
    /<video[^>]*\bposter="\/news\/who-briefing\.webp"/i,
    "the clip carries its own still",
  );
  assert.match(html, /aria-label="Global News Network bulletin"/);
  assert.match(html, /aria-label="Dismiss bulletin"/);
  assert.ok(!/tabindex="-1"/.test(html), "the dismiss button must be reachable");
});

test("every clip the manifest names has its video and its still on disk", () => {
  const names = allClipNames();
  assert.ok(names.length > 0, "the manifest names no clips at all");
  for (const name of names) {
    // The poster is derived from the clip name, so both files travel under it.
    for (const ext of ["mp4", "webp"]) {
      const file = resolve("public/news", `${name}.${ext}`);
      assert.ok(existsSync(file), `public/news/${name}.${ext} is missing`);
      assert.ok(statSync(file).size > 0, `public/news/${name}.${ext} is empty`);
    }
  }
});

test("each kind of bulletin cuts to its own footage", () => {
  const src = (topic, id) => newsClipFor(topic, id)?.src ?? null;

  assert.equal(src("detection", 1), "/news/who-briefing.mp4");
  assert.equal(src("detection", 12), "/news/who-briefing.mp4", "the press conference, whatever the id");
  // The wards walk from the field hospital to the surge ward, then repeat rather than drift.
  const deaths = [0, 1].map((id) => src("deaths", id));
  assert.deepEqual(
    [...deaths].sort(),
    ["/news/field-triage.mp4", "/news/hospital_surge.mp4"],
    "both ward shots are in the running order",
  );
  assert.equal(src("deaths", 2), deaths[0], "and the walk repeats rather than drifting");

  // A collapse is the sealed terminal, the empty street and the shut border.
  assert.deepEqual([0, 1, 2].map((id) => src("collapse", id)), [
    "/news/airport-empty.mp4",
    "/news/lockdown_empty.mp4",
    "/news/border_closure.mp4",
  ]);

  // Cure has three shots: adjacent cure bulletins must walk them, not loop one.
  const cure = [0, 1, 2, 3].map((id) => src("cure", id));
  assert.deepEqual(
    [...new Set(cure)].sort(),
    ["/news/cure_rollout.mp4", "/news/lab-suits.mp4", "/news/vaccine-queue.mp4"],
    "every cure shot is in the running order",
  );
  assert.notEqual(cure[0], cure[1], "two cure reports in a row never repeat a picture");
  assert.equal(cure[0], cure[3], "and the walk repeats rather than drifting");

  // An event with no topical shot still gets footage, so the strip never goes
  // blank for a topic the sim adds later.
  assert.match(src(undefined, 0), /^\/news\/street-ambulance-[ab]\.mp4$/);
});

test("the desk goes inert once the result card covers it", () => {
  assert.match(endScreen.renderReport({ dormant: true }), /<aside[^>]*\binert\b/);
  assert.ok(!/inert/.test(endScreen.renderReport()), "a live run keeps the desk reachable");
});

test("the end screen renders its graphs, links and unlocks", () => {
  const won = endScreen.renderEnd({ won: true, challenge: true, unlocked: ["virus", "brutal"] });
  assert.match(won, /THE OUTBREAK, DAY BY DAY/);
  assert.match(won, /Watch replay/);
  assert.match(won, /Copy replay link/);
  assert.match(won, /Challenge a friend/);
  assert.match(won, /CHALLENGE/);
  assert.match(won, /virus/, "unlocks must be shown");
  assert.match(won, /spark spark-dead/, "the dead curve must be drawn");

  const lost = endScreen.renderEnd({ won: false });
  assert.match(lost, /Humanity survives/);
  assert.ok(!/CHALLENGE/.test(lost), "no challenge block without a challenge");
  // The dossier's last page is on both endings of a pathogen run: the proof is a result too.
  assert.match(won, /STRAIN DOSSIER/);
  assert.match(won, /RUN SUMMARY/);
  assert.match(lost, /STRAIN DOSSIER/);
});

test("the world's chair reads the same ending the other way round", () => {
  // Won by the programme: the pathogen's phase is `lost`, and the card is the world's win.
  const held = endScreen.renderEnd({ mode: "cure", won: true });
  assert.match(held, /WORLD SAVED/);
  assert.match(held, /The cure holds/);
  assert.ok(!/STRAIN DOSSIER/.test(held), "the world's chair has no strain dossier");
  assert.ok(!/CURE COMPLETED/.test(held), "a cure win must not borrow the pathogen's cure ending");
  assert.ok(!/OUTBREAK COMPLETE/.test(held), "nor the pathogen's win kicker");

  // The second cure ending is its own card, not a relabelled cure.
  const burnt = endScreen.renderEnd({ mode: "cure", won: true, ending: "eradication" });
  assert.match(burnt, /OUTBREAK ERADICATED/);
  assert.match(burnt, /The outbreak is over/);
  assert.ok(!/The cure holds/.test(burnt), "a burn-out is not a programme that got there");

  // Lost by the programme: the phase is `won`, and the card is the disease's title, not humanity's.
  const failed = endScreen.renderEnd({ mode: "cure", won: false });
  assert.match(failed, /THE PROGRAMME FAILED/);
  assert.match(failed, /The last cell divides/);
  assert.ok(!/Humanity survives/.test(failed), "that title belongs to the pathogen's chair");
});

test("a share link carries genes, scenario and a challenge mark", () => {
  const search = sim.fixtureSearch(
    {
      ...BASE,
      genes: ["atp", "aerocyte"],
      scenario: "frozen",
      challenge: { deadPct: 12.5, day: 90 },
    },
    { day: 40, play: true },
  );
  const fixture = sim.readFixture(search);
  assert.deepEqual(fixture.config.genes, ["atp", "aerocyte"]);
  assert.equal(fixture.config.scenario, "frozen");
  assert.deepEqual(fixture.config.challenge, { deadPct: 12.5, day: 90 });
  assert.equal(fixture.day, 40);
  assert.equal(fixture.paused, false);
});

test("an institution remembers the operation aimed at it: normal → compromised → hardened", () => {
  // The second economy's other half. A body that is played for a fool is bought for a few days,
  // carries the distrust afterwards, and once enough of it has piled up it changes its procedures —
  // which is a price, not a new currency. Nothing here reads the clock or the RNG: the alert is a
  // function of the days a body was hit and the days it was left alone.
  const st = sim.startGame({ ...BASE, seed: 21 });
  st.credits = 200;
  const lab = () => st.institutions.lab;

  assert.equal(sim.institutionStance(st, "lab"), "normal", "nobody starts bought");
  assert.equal(lab().alert, 0, "and nobody starts suspicious");

  // One hack: the lab is compromised for a few days and its alert goes up by a quarter.
  assert.equal(sim.runOperation(st, "hack"), null);
  assert.equal(lab().alert, 25, "a successful operation adds a quarter of an alert");
  assert.equal(sim.institutionStance(st, "lab"), "compromised", "and buys the body for a few days");
  assert.equal(sim.institutionStance(st, "regulator"), "normal", "only the body that was hit");
  assert.equal(lab().hitDay, 0, "the day it was hit is on the record");

  // The compromise is a window, not a state: a week later the same lab is merely alert.
  st.day += 7;
  assert.equal(sim.institutionStance(st, "lab"), "normal", "the window closes by itself");
  assert.equal(lab().alert, 25, "and the distrust it left behind stays");

  // Two more hacks take it past 60. It hardens on the third, announces itself once, and the next
  // hack on that body pays a third more than the same hack on a soft one.
  const hackAgain = () => {
    st.ops = {};
    return sim.runOperation(st, "hack");
  };
  st.day += 1;
  assert.equal(hackAgain(), null);
  assert.equal(lab().alert, 50);
  assert.equal(sim.institutionStance(st, "lab"), "compromised", "still under the line");

  st.day += 1;
  assert.equal(hackAgain(), null);
  assert.equal(lab().alert, 75);
  assert.equal(sim.institutionStance(st, "lab"), "hardened", "three hacks harden a body");

  const bulletins = st.news.filter((n) => n.milestone && /Research Consortium/.test(n.text));
  assert.equal(bulletins.length, 1, "hardening is announced exactly once");
  assert.equal(bulletins[0].kind, "warn", "and reads as a warning, not a victory");
  assert.equal(bulletins[0].topic, "cure", "cutting to the programme it protects");

  assert.equal(
    sim.opCost(st, "hack"),
    Math.ceil((4 + 3) * 1.35),
    "the next hack on a hardened lab pays the surcharge",
  );
  assert.equal(sim.opCost(st, "bribe"), 3, "the regulator has seen nothing and charges list price");

  const before = st.credits;
  assert.equal(hackAgain(), null);
  assert.equal(before - st.credits, 10, "and the price is what the button charged");
  assert.equal(
    st.news.filter((n) => n.milestone && /Research Consortium/.test(n.text)).length,
    1,
    "a body hardens once per run, however often it is hit",
  );

  // A quiet week: the alert comes down at the dial's own rate, without touching anything else in
  // the day — which is what keeps the calibration sweep identical.
  const hard = lab().alert;
  for (let i = 0; i < 10; i++) sim.stepDay(st);
  assert.ok(lab().alert < hard, "a quiet week lowers the alert");
  assert.ok(Math.abs(lab().alert - (hard - 3)) < 1e-6, "ten days at 0.3 a day");
  assert.equal(sim.institutionStance(st, "lab"), "hardened", "and 97 alert is still a wall");
});

test("the Titan is opt-in, keeps a bounded memory, and replays its own decisions", () => {
  const cfg = {
    diseaseName: "TITAN",
    pathogen: "virus",
    difficulty: "normal",
    origin: "westafrica",
    seed: 11,
  };
  // The calibrated arms never ask for one: startGame's default is the baseline the gate measures.
  assert.equal(sim.startGame(cfg).titan, null);

  const play = () => {
    const st = sim.startGame({ ...cfg, titan: true });
    for (let i = 0; i < 200 && st.phase === "playing"; i++) sim.stepDay(st);
    return st;
  };
  const a = play();
  const b = play();
  assert.equal(a.titan.side, "director");
  assert.ok(a.titan.recent.length <= 18, "normal remembers 18 days, not the whole run");
  assert.ok(a.titan.lastMoveDay > 0, "the Director made at least one order");
  assert.deepEqual(a.titan, b.titan, "the same seed and day give the same opponent");
  assert.equal(a.cure, b.cure);
  assert.equal(a.day, b.day);

  // The opponent is part of the link, not a module global: two reads of the same fixture agree.
  const fixture = sim.readFixture(
    "?seed=11&day=60&origin=westafrica&pathogen=virus&difficulty=normal&titan=1",
  );
  assert.equal(fixture.config.titan, true);
  assert.match(sim.fixtureSearch(fixture.config, { day: 60 }), /titan=1/);
  const first = sim.replayFixture(fixture);
  const second = sim.replayFixture(fixture);
  assert.deepEqual(first.titan, second.titan);
  assert.equal(JSON.stringify(first.regions), JSON.stringify(second.regions));

  // The other chair gets the other identity.
  const cure = sim.startGame({ ...cfg, mode: "cure", titan: true });
  for (let i = 0; i < 120 && cure.phase === "playing"; i++) sim.stepDay(cure);
  assert.equal(cure.titan.side, "apex");
  assert.ok(cure.titan.recent.length <= 18);
});
