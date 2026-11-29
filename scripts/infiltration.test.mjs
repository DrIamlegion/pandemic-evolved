import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The covert-ops console: three deterministic protocols, a clean execution that pays 25% more and
 * keeps the body calmer, and a bypass that still runs the order but leaves a trace. The direct order
 * `runOperation` is the other half of the file: it has to stay exactly what the sweeps and the replay
 * test measure, with no console state attached.
 */

const OUT = "node_modules/.cache/pandemic-infiltration";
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

const run = () =>
  evo.startGame({
    diseaseName: "Console Strain",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 7,
  });

const minutes = (stamp) => {
  const [h, m] = stamp.split(":").map(Number);
  return h * 60 + m;
};

test("each body is beaten with its own protocol", () => {
  assert.equal(evo.PROTOCOL_FOR.lab.protocol, "signal");
  assert.equal(evo.PROTOCOL_FOR.regulator.protocol, "redaction");
  assert.equal(evo.PROTOCOL_FOR.media.protocol, "scrub");
  assert.equal(evo.infiltrationChallenge(run(), "lab", "hack").title, "SIGNAL ALIGNMENT");
  assert.equal(evo.infiltrationChallenge(run(), "regulator", "bribe").title, "AUDIT REDACTION");
  assert.equal(evo.infiltrationChallenge(run(), "media", "trial").title, "DATA SCRUBBING");
});

test("a challenge is a function of the run, not of the clock", () => {
  const a = evo.infiltrationChallenge(run(), "lab", "hack");
  const b = evo.infiltrationChallenge(run(), "lab", "hack");
  assert.deepEqual(a, b, "the same seed and day always hand over the same terminal");
  const other = evo.infiltrationChallenge(run(), "media", "trial");
  assert.notEqual(other.title, a.title, "a different body is a different protocol");
});

test("signal alignment is three nodes whose target band matches their carrier", () => {
  const challenge = evo.infiltrationChallenge(run(), "lab", "hack");
  assert.equal(challenge.protocol, "signal");
  assert.equal(challenge.nodes.length, 3);
  for (const node of challenge.nodes) {
    assert.ok(evo.FREQUENCIES.includes(node.target));
    assert.notEqual(node.start, node.target, `${node.id}: there is always something to align`);
    assert.equal(evo.bandFor(node.mhz), node.target, `${node.id}: ${node.mhz} MHz is ${node.target}`);
  }
});

test("audit redaction hides exactly two lines that break the stated rules", () => {
  const challenge = evo.infiltrationChallenge(run(), "regulator", "bribe");
  assert.equal(challenge.protocol, "redaction");
  assert.equal(challenge.lines.length, 5);
  assert.equal(challenge.marks, 2);
  const suspects = challenge.lines.filter((line) => line.suspect);
  assert.equal(suspects.length, 2);
  for (const line of challenge.lines) {
    const afterHours = minutes(line.stamp) < 9 * 60 || minutes(line.stamp) > 17 * 60;
    const outsider = !evo.AUDIT_ROSTER.includes(line.operator);
    assert.equal(
      line.suspect,
      afterHours || outsider,
      `${line.stamp} ${line.operator}: the two rules decide, not a hidden flag`,
    );
  }
  assert.ok(suspects.some((line) => minutes(line.stamp) < 9 * 60), "one anomaly is stamped after hours");
  assert.ok(
    suspects.some((line) => !evo.AUDIT_ROSTER.includes(line.operator)),
    "the other is signed by an outsider",
  );
});

test("data scrubbing has exactly two impossible death figures", () => {
  const challenge = evo.infiltrationChallenge(run(), "media", "trial");
  assert.equal(challenge.protocol, "scrub");
  assert.equal(challenge.rows.length, 6);
  assert.equal(challenge.marks, 2);
  const suspects = challenge.rows.filter((row) => row.suspect);
  assert.equal(suspects.length, 2);
  for (const row of challenge.rows) {
    assert.equal(row.suspect, row.deaths > row.enrolled, `${row.arm}: only an impossible figure is forged`);
  }
});

test("an answer is clean only when it names exactly the right marks", () => {
  for (const [institution, op] of [
    ["lab", "hack"],
    ["regulator", "bribe"],
    ["media", "trial"],
  ]) {
    const challenge = evo.infiltrationChallenge(run(), institution, op);
    const solution = evo.infiltrationSolution(challenge);
    assert.equal(evo.resolveInfiltration(challenge, solution), true, `${institution}: the solution works`);
    assert.equal(evo.resolveInfiltration(challenge, []), false, `${institution}: skipping is sloppy`);
    assert.equal(
      evo.resolveInfiltration(challenge, solution.slice(0, -1)),
      false,
      `${institution}: one mark short is sloppy`,
    );
    assert.equal(
      evo.resolveInfiltration(challenge, [...solution, "extra"]),
      false,
      `${institution}: an extra mark is sloppy`,
    );
    const wrong = [...solution];
    wrong[0] = challenge.protocol === "signal" ? (wrong[0] === "LOW" ? "HIGH" : "LOW") : "nope";
    assert.equal(evo.resolveInfiltration(challenge, wrong), false, `${institution}: a wrong mark is sloppy`);
  }
});

test("the direct operation is untouched: no console, no evidence, the same alert", () => {
  const st = run();
  st.credits = 20;
  st.cure = 50;
  assert.equal(evo.runOperation(st, "hack"), null);
  assert.equal(st.cure, 40, "the standard ten points");
  assert.equal(st.institutions.lab.alert, 25, "25 alert, as before");
  assert.equal(st.infiltrations.length, 0, "a direct order leaves no console record");
  assert.equal(st.news[0].text, "Operation: hack the lab.");
});

test("a clean execution pays 25% more and suppresses the alert", () => {
  const st = run();
  st.credits = 20;
  st.cure = 50;
  const challenge = evo.infiltrationChallenge(st, "lab", "hack");
  const cost = evo.opCost(st, "hack");
  const result = evo.runInfiltration(st, "hack", null, challenge, evo.infiltrationSolution(challenge));
  assert.deepEqual(result, { ran: true, clean: true });
  assert.equal(st.cure, 37.5, "ten points plus a quarter of them");
  assert.equal(st.institutions.lab.alert, 15, "25 points of alert, ten of them taken back");
  assert.equal(st.credits, 20 - cost);
  assert.equal(st.infiltrations.length, 1);
  assert.deepEqual(st.infiltrations[0], { day: st.day, op: "hack", institution: "lab", verdict: "clean" });
  assert.equal(st.news[0].text, "UNDETECTED BREACH // ALERT SUPPRESSED");
  assert.equal(st.news[0].milestone, false);
  const file = evo.caseFile(st);
  assert.equal(file.infiltrations.length, 1, "the dossier keeps the clean breach as evidence");
  assert.equal(file.infiltrations[0].verdict, "CLEAN");
  assert.equal(file.infiltrations[0].institution, "Research Consortium");
});

test("a bypass still runs the order, at the standard effect plus the trace", () => {
  const st = run();
  st.credits = 20;
  st.cure = 50;
  const challenge = evo.infiltrationChallenge(st, "lab", "hack");
  const result = evo.runInfiltration(st, "hack", null, challenge, []);
  assert.deepEqual(result, { ran: true, clean: false }, "a player is never stuck behind the console");
  assert.equal(st.cure, 40, "the operation's own effect");
  assert.equal(st.institutions.lab.alert, 35, "25 plus the ten-point escalation");
  assert.equal(st.infiltrations[0].verdict, "sloppy");
  assert.equal(st.news[0].text, "TRACE DETECTED // ESCALATION +10");
  assert.equal(evo.caseFile(st).infiltrations[0].verdict, "BYPASS");
});

test("a clean trial suppresses more of the cure rate, and a clean bribe more capacity", () => {
  const trial = run();
  trial.credits = 20;
  trial.cure = 80;
  const trialChallenge = evo.infiltrationChallenge(trial, "media", "trial");
  assert.equal(
    evo.runInfiltration(trial, "trial", null, trialChallenge, evo.infiltrationSolution(trialChallenge)).clean,
    true,
  );
  assert.ok(Math.abs(trial.opEffects.find((e) => e.id === "trial").power - 0.4375) < 1e-9);
  assert.equal(trial.institutions.media.alert, 15);

  const bribe = run();
  bribe.credits = 20;
  bribe.researchCapacity = 45;
  const bribeChallenge = evo.infiltrationChallenge(bribe, "regulator", "bribe");
  evo.runInfiltration(bribe, "bribe", null, bribeChallenge, evo.infiltrationSolution(bribeChallenge));
  assert.equal(bribe.researchCapacity, 45 - 18 - 4.5);
  assert.equal(bribe.institutions.regulator.alert, 15);
});

test("a console order that cannot run writes nothing, and the console never blocks the game", () => {
  const st = run();
  st.credits = 0;
  const challenge = evo.infiltrationChallenge(st, "lab", "hack");
  assert.deepEqual(evo.runInfiltration(st, "hack", null, challenge, evo.infiltrationSolution(challenge)), {
    ran: false,
    clean: false,
  });
  assert.equal(st.infiltrations.length, 0);

  // The wave and the rollout are aimed at the world, so they never open the console.
  st.credits = 20;
  assert.deepEqual(evo.runInfiltration(st, "variant", null, challenge, []), { ran: false, clean: false });
  assert.equal(st.infiltrations.length, 0);
});

test("two consoles on the same run give the same result", () => {
  const a = run();
  const b = run();
  for (const st of [a, b]) {
    st.credits = 30;
    st.cure = 60;
    const challenge = evo.infiltrationChallenge(st, "media", "trial");
    evo.runInfiltration(st, "trial", null, challenge, evo.infiltrationSolution(challenge));
  }
  assert.deepEqual(a.infiltrations, b.infiltrations);
  assert.equal(a.cure, b.cure);
  assert.equal(a.institutions.media.alert, b.institutions.media.alert);
});
