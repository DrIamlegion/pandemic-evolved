import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/** The deep-evolution rules a player can see in the panel. */

const OUT = "node_modules/.cache/pandemic-evo";
let evo;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/evo-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "evo-harness.mjs" } },
    },
  });
  evo = await import(pathToFileURL(resolve(OUT, "evo-harness.mjs")).href);
});

const run = (pathogen = "bacteria") =>
  evo.startGame({
    diseaseName: "Test Strain",
    pathogen,
    difficulty: "normal",
    origin: "usa",
    seed: 7,
  });

test("every evolved trait raises the price of the next", () => {
  const st = run();
  st.dna = 400;
  const air1 = evo.NODE_BY_ID.t_air1;
  const before = evo.nodeCost(air1, "bacteria", {});
  assert.ok(evo.buyNode(st, "t_rodent"), "cheap transmission should be buyable");
  const after = evo.nodeCost(air1, "bacteria", st.purchased);
  assert.ok(after > before, "cost must rise after evolving a trait");
  assert.equal(after - before, evo.complexitySurcharge(st.purchased, "bacteria"));
});

test("the per-section geometry only charges a trait's own section", () => {
  // The sweep arm behind `docs/plague-inc-reference.md`: a transmission must leave a symptom's price
  // alone under `section` and raise it under `global`. Nothing in the app sets the scope, so this is
  // the only thing holding the arm to its meaning.
  const purchased = { t_rodent: true, t_air1: true };
  const fever = evo.NODE_BY_ID.s_fever;
  assert.equal(
    evo.nodeCost(fever, "virus", purchased, "section"),
    evo.nodeCost(fever, "virus", {}, "section"),
    "two transmissions must not move a symptom under the per-section rule",
  );
  assert.ok(
    evo.nodeCost(fever, "virus", purchased, "global") > evo.nodeCost(fever, "virus", {}, "global"),
    "the shipped rule charges every trait for every purchase",
  );
  assert.equal(evo.complexitySurcharge(purchased, "virus", "section", "symptom"), 0);
  assert.equal(evo.complexitySurcharge({ s_fever: true }, "virus", "section", "symptom"), 1);
});

test("virus pays more for each extra trait than bacteria", () => {
  const purchased = { t_air1: true, t_water1: true, t_rodent: true };
  assert.ok(
    evo.complexitySurcharge(purchased, "virus") > evo.complexitySurcharge(purchased, "bacteria"),
  );
});

test("a transmutation fork is one-way", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.buyNode(st, "s_coughing"));
  assert.ok(evo.buyNode(st, "s_pneumonia"), "the pulmonary branch should be available");

  const bronchial = evo.NODE_BY_ID.s_bronchial;
  assert.equal(evo.blockedBy(bronchial, st.purchased).length, 1, "pneumonia rules it out");
  assert.equal(evo.buyNode(st, "s_bronchial"), false, "cannot hold both mutations");
  assert.equal(evo.isLocked(st, bronchial), true);
  assert.equal(st.stats.lethality, 4, "only pneumonia's lethality is applied");
});

test("stealth stats reach the disease profile", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.buyNode(st, "a_hard1"));
  assert.ok(evo.buyNode(st, "a_camo"));
  assert.equal(st.stats.detect, 2);
  assert.equal(evo.NODE_BY_ID.a_biofilm.excludes, undefined);
  assert.equal(evo.buyNode(st, "a_biofilm"), false, "camouflage costs the biofilm");
});

test("devolving refunds part of the escalated price", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.buyNode(st, "t_air1"));
  const refund = evo.refundFor("t_air1", "bacteria", st.purchased);
  const before = st.dna;
  assert.ok(refund > 0);
  assert.ok(evo.sellNode(st, "t_air1"), "devolve should succeed");
  assert.equal(st.dna, before + refund);
  assert.equal(st.purchased.t_air1, undefined);
});

test("a clone culture pays out at once, as infectivity", () => {
  const st = run("virus");
  st.dna = 200;
  const before = st.stats.infectivity;
  assert.ok(evo.buyNode(st, "c_bank1"));
  assert.equal(
    st.stats.infectivity,
    before + evo.CLONE_INFECTIVITY,
    "the culture reaches the host in the same day, not ten days later",
  );
});

test("a culture is lab stock and does not raise the price of the genome", () => {
  const st = run("virus");
  st.dna = 400;
  assert.ok(evo.buyNode(st, "t_air1"));
  const before = evo.nodeCost(evo.NODE_BY_ID.t_air2, "virus", st.purchased);
  assert.ok(evo.buyNode(st, "c_bank1"));
  assert.equal(
    evo.nodeCost(evo.NODE_BY_ID.t_air2, "virus", st.purchased),
    before,
    "a dish in the incubator must not tax every trait still to come",
  );
});

test("brutal leaves no bench time", () => {
  const st = evo.startGame({
    diseaseName: "Test Strain",
    pathogen: "virus",
    difficulty: "brutal",
    origin: "usa",
    seed: 7,
  });
  st.dna = 400;
  assert.equal(
    evo.isClosedOn(evo.NODE_BY_ID.c_bank1, "brutal"),
    true,
    "the closure is data on the culture, not a rule in the simulation",
  );
  assert.equal(evo.buyNode(st, "c_bank1"), false, "the cloning line is closed on brutal");
  assert.equal(st.stats.infectivity, run("virus").stats.infectivity, "so no culture reaches the host");
});

test("only a virus keeps cultures, and they refund like any trait", () => {
  const bacteria = run();
  bacteria.dna = 200;
  assert.equal(evo.buyNode(bacteria, "c_bank1"), false, "bacteria have no cloning line");

  const virus = run("virus");
  virus.dna = 200;
  const base = virus.stats.infectivity;
  assert.ok(evo.buyNode(virus, "c_bank1"));
  assert.ok(evo.buyNode(virus, "c_bank2"));
  assert.equal(
    virus.stats.infectivity,
    base + 2 * evo.CLONE_INFECTIVITY,
    "cultures stack, on top of whatever the genome already carries",
  );
  assert.ok(evo.sellNode(virus, "c_bank2"));
  assert.equal(virus.stats.infectivity, base + evo.CLONE_INFECTIVITY);
});

test("the lattice places every trait and links every prerequisite", () => {
  const nodes = evo.NODES.filter(
    (n) => n.category === "symptom" && (!n.only || n.only === "bacteria"),
  );
  const lat = evo.layoutLattice(nodes, 1);
  assert.equal(lat.nodes.length, nodes.length, "every trait gets a hex");

  const cells = new Set(lat.nodes.map((p) => `${p.x},${p.y}`));
  assert.equal(cells.size, nodes.length, "no two traits share a cell");

  const ids = new Set(nodes.map((n) => n.id));
  const links = nodes.reduce((sum, n) => sum + (n.requires ?? []).filter((id) => ids.has(id)).length, 0);
  assert.equal(lat.edges.length, links, "every prerequisite is drawn as a link");

  // Columns run left to right by tier, so depth is readable from the layout.
  const leftmost = new Map();
  for (const p of lat.nodes) {
    const x = leftmost.get(p.node.tier);
    leftmost.set(p.node.tier, x === undefined ? p.x : Math.min(x, p.x));
  }
  const xs = [...leftmost.keys()].sort((a, b) => a - b).map((t) => leftmost.get(t));
  assert.deepEqual(xs, [...xs].sort((a, b) => a - b), "tier order matches column order");

  // Tall tiers spill sideways rather than stacking: six rows plus padding.
  assert.ok(
    lat.height <= 6 * evo.HEX_H + 40,
    `lattice is ${lat.height}px tall, expected at most six rows`,
  );
});

test("the vaccine branch is its own ladder, linked to every way in", () => {
  const nodes = evo.NODES.filter((n) => n.category === "vaccine");
  assert.equal(nodes.length, 3, "the branch is three cells, not a section of another one");
  const lat = evo.layoutLattice(nodes, 1);
  const cells = new Set(lat.nodes.map((p) => `${p.x},${p.y}`));
  assert.equal(cells.size, nodes.length, "no two traits share a cell");

  const ids = new Set(nodes.map((n) => n.id));
  const links = nodes.reduce(
    (sum, n) =>
      sum + [...(n.requires ?? []), ...(n.requiresAny ?? [])].filter((id) => ids.has(id)).length,
    0,
  );
  assert.equal(
    lat.edges.length,
    links,
    "every prerequisite is drawn, the alternative entry included",
  );

  // The three cells exist, in order, and the last one is the deepest column in the tree.
  const tiers = ["n_vacc1", "n_vacc2", "n_vacc3"].map((id) => {
    const placed = lat.nodes.find((p) => p.node.id === id);
    assert.ok(placed, `${id} has a hex`);
    return placed.node.tier;
  });
  assert.deepEqual(tiers, [...tiers].sort((a, b) => a - b), "the ladder reads left to right");
  const deepest = Math.max(...nodes.map((n) => n.tier));
  assert.equal(tiers[2], deepest, "contamination ends the branch, it does not sit inside another one");

  // Every node is a player's move: nothing in the branch can be bought by the clock.
  for (const id of ["n_vacc1", "n_vacc2", "n_vacc3"]) {
    assert.equal(evo.NODE_BY_ID[id].manual, true, `${id} is not a plan step`);
  }
});

test("care fades as a region buries its people, down to a floor", () => {
  assert.equal(evo.survivingCare(0), 1, "an intact region treats at full strength");
  assert.equal(evo.survivingCare(0.1), 1 - 0.1 * evo.CARE.decay);
  assert.equal(evo.survivingCare(1), 1 - evo.CARE.decay, "a region that is gone has lost its last mile");
  assert.ok(
    evo.survivingCare(0.8) < evo.survivingCare(0.4),
    "the more of its people a region has buried, the less care reaches the rest",
  );
});
