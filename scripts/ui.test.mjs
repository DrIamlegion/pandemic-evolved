import test, { before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { DIFFICULTIES } from "../src/game/evolution.ts";
import { REGIONS } from "../src/game/regions.ts";
import { UNIQUE_ACTIONS } from "../src/game/unique.ts";
import { APP_VERSION } from "../src/config.ts";

/**
 * Render tests for the two screens the cure mode added or split: the rail (operations on the
 * pathogen's chair, the response on the world's) and the setup screen's side choice. Both mount the
 * real components, so a panel behind the wrong branch fails here rather than in a screenshot.
 *
 * The classic rail is three rooms now, so the tests either name the room they render (`initialTab`,
 * the same prop the app uses) or pass none at all, which is how the rail's own default — the actions
 * room, unless a country is already picked — is held to.
 */

const OUT = "node_modules/.cache/pandemic-ui";
let ui;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/ui-harness.tsx",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "ui-harness.mjs" } },
    },
  });
  ui = await import(pathToFileURL(resolve(OUT, "ui-harness.mjs")).href);
});

test("the laboratory's fourth tab follows the pathogen, with its one-sentence power", () => {
  for (const pathogen of ["virus", "bacteria", "fungus"]) {
    const action = UNIQUE_ACTIONS[pathogen];
    const html = ui.renderLabTab(pathogen);
    assert.ok(html.includes(`data-unique-tab="${action.id}"`), `${pathogen} gets its own room`);
    assert.ok(html.includes(`>${action.tab}<`), `${pathogen} prints ${action.tab}`);
    assert.ok(html.includes(action.oneLiner), "the room states the power in one sentence");
  }
});

test("the rail is three rooms, and it opens on the actions one", () => {
  const html = ui.renderDefaultRail("pathogen", null);
  assert.equal((html.match(/role="tab"/g) ?? []).length, 3, "three tabs");
  for (const label of ["Status", "Actions", "Region"]) {
    assert.ok(html.includes(`>${label}<`), `${label} is one of them`);
  }
  assert.match(html, /class="side-tab active"[^>]*>Actions</, "actions is the one that is open");
  // Only the open room renders: the rail is a rail, not a page of everything at once.
  assert.ok(html.includes("OPERATIONS"), "the actions room is what you can order");
  assert.ok(!html.includes("Infectivity"), "and not the status card");
  assert.ok(!html.includes("Population"), "and not the region room");
});

test("the run's own origin pick does not open the dossier for the player", () => {
  // A run starts with its origin selected on the map. That is the game's state, not a request to
  // read a country, so the rail still opens on the orders and waits for a click of its own.
  const html = ui.renderDefaultRail("pathogen", "usa");
  assert.match(html, /class="side-tab active"[^>]*>Actions</, "the orders are still the default");
  assert.ok(html.includes("OPERATIONS"), "and they are what renders");
  assert.ok(!html.includes("Population"), "not the origin's dossier");
});

test("the world's status room reads the programme, not the pathogen's specimen card", () => {
  const html = ui.renderCureRail("status");
  assert.match(html, /Global Response/);
  for (const label of ["Research capacity", "Global attention", "Vaccinated / immune"]) {
    assert.ok(html.includes(label), `${label} should be on the world's response panel`);
  }
  assert.ok(!html.includes("Infectivity"), "the disease's stats are the other chair's readout");
  assert.ok(!html.includes("body-scan"), "the old still-image scan is gone");
  assert.match(html, /class="bio-scan"/, "but the shared 2.5D scan is still the world's body");
  assert.ok(!html.includes("OPEN LABORATORY"), "the world has no laboratory page");
  assert.ok(!html.includes("GENOME"), "and no genome to summarise");
  assert.ok(!html.includes("RESPONSE"), "the levers live in the actions room");
  assert.ok(!html.includes("OPERATIONS"), "operations are the other chair's");
});

test("the world's actions room shows the three levers and nothing else", () => {
  const html = ui.renderCureRail("actions");
  assert.match(html, /RESPONSE/);
  // The order the player gives, the office it is billed to, and what it buys.
  for (const verb of ["FUND PROTOCOL", "ROLL OUT DOSES", "ENFORCE LOCKDOWN"]) {
    assert.ok(html.includes(verb), `${verb} is one of the three orders`);
  }
  for (const name of ["FUND THE LABS", "VACCINATE TARGET", "CLOSE BORDERS"]) {
    assert.ok(html.includes(name), `${name} should be on the world's rail`);
  }
  for (const cost of ["$6.0M", "$5.0M", "$4.0M"]) {
    assert.ok(html.includes(cost), `the lever prints ${cost}`);
  }
  assert.ok(html.includes("+10 CAPACITY"), "the programme order says what the money buys");
  assert.ok(html.includes("TARGET"), "and the two country orders name their target");
  assert.ok(html.includes("$40m"), "the panel prints the budget it spends");
  assert.ok(!html.includes("Global Response"), "the readings stay in the status room");
});

test("the pathogen's rail carries its genome summary and one door above the rooms", () => {
  const html = ui.renderPathogenRail("status");
  assert.ok(html.includes("Infectivity"), "the pathogen reads its own three stats");
  assert.ok(html.includes("GENOME"), "the branch summary belongs to the status room");
  assert.ok(html.includes("OPEN LABORATORY"), "the laboratory door is the pathogen's");
  assert.ok(html.includes("rail-lab-door"), "and it is the rail's own door, not a link inside a room");
  assert.ok(
    html.indexOf("rail-lab-door") < html.indexOf("side-body"),
    "it sits above the room's scroll layer, so every room opens on the same button",
  );
  assert.ok(!html.includes("Hack the lab"), "operations are not on this room");
  assert.ok(!html.includes("RESPONSE"), "the world's panel is not on this chair");
  assert.ok(!html.includes("Global Response"), "nor is the response dashboard");
});

test("the pathogen's actions room carries all five operations", () => {
  const html = ui.renderPathogenRail("actions");
  assert.match(html, /OPERATIONS/);
  for (const name of [
    "Hack the lab",
    "Bribe the regulator",
    "Publish a bad trial",
    "Release a variant",
    "Sabotage the rollout",
  ]) {
    assert.ok(html.includes(name), `${name} should be on the pathogen's rail`);
  }
  assert.ok(!html.includes("Infectivity"), "the disease card stays in the status room");
});

test("the region room shows the picked country, and says how to pick one otherwise", () => {
  const picked = ui.renderPathogenRail("region");
  assert.ok(picked.includes("United States"), "the dossier names the country");
  assert.ok(picked.includes("Population"), "and prints its rows");
  assert.ok(!picked.includes("Infectivity"), "without the status card behind it");

  const empty = ui.renderEmptyRegionRail();
  assert.ok(
    empty.includes("Click a country on the map to open its dossier here."),
    "nothing picked reads as an instruction, not a blank panel",
  );
});

test("the open layout carries the world's three levers on its own strip", () => {
  const html = ui.renderCureTheatre();
  assert.match(html, /tc-cure-bar/, "the theatre prints its own response strip");
  for (const name of ["FUND THE LABS", "VACCINATE TARGET", "CLOSE BORDERS"]) {
    assert.ok(html.includes(name), `${name} should be reachable in the open layout`);
  }
  for (const cost of ["$6.0M", "$5.0M", "$4.0M"]) {
    assert.ok(html.includes(cost), `the strip prints ${cost}, as the rail does`);
  }
  // The two country levers have to say which country they act on; the strip names it once.
  assert.ok(html.includes("United States"), "the strip names the picked country");
  assert.ok(html.includes("tc-cure-bar-target"), "and marks it as the target of those two buttons");
});

test("a blocked lever in the open layout says why", () => {
  const html = ui.renderCureTheatre(null);
  // The reason is printed on the button and repeated in its tooltip, so count the printed notes.
  const asks = html.match(/class="tc-cure-btn-note">Pick a country on the map first</g) ?? [];
  assert.equal(asks.length, 2, "Vaccinate and Close the borders both ask for a country");
  assert.ok(!html.includes("tc-cure-bar-target"), "with nothing picked there is no target to name");
});

test("the pathogen's open layout has no response strip", () => {
  const html = ui.renderPathogenTheatre();
  assert.ok(!html.includes("tc-cure-bar"), "the world's strip is not on this chair");
  assert.ok(!html.includes("FUND THE LABS"), "nor are its levers");
  assert.ok(html.includes("LABORATORY"), "the DNA door is still the pathogen's");
});

test("the setup screen offers both chairs before a run starts", () => {
  const html = ui.renderStart();
  assert.match(html, /Side/);
  assert.ok(html.includes("The pathogen"), "the pathogen can be chosen");
  assert.ok(html.includes("The world"), "so can the world");
  // The setup opens on the pathogen, and says so in its own words rather than describing the cure.
  assert.match(html, /Evolve the outbreak and outrun the cure programme\./);
});

test("a run starts from the country list while the map is still coming up", () => {
  // Rendered without a browser, the setup is in the state a tab is in while MapLibre starts — or
  // stays in when it never starts: no ready event, so the map cannot hand the player an origin and
  // the begin button cannot open. The list is what has to carry the run there, in both cases.
  const html = ui.renderStart();
  assert.match(html, /class="map-loading"/, "the map has not come up in this render");

  const values = [...html.matchAll(/<option value="([a-z-]*)"/g)].map((match) => match[1]);
  assert.equal(values[0], "", "the list opens on its placeholder");
  assert.deepEqual(
    values.slice(1).sort(),
    REGIONS.map((region) => region.id).sort(),
    "every region the simulation knows is in the list",
  );
  assert.match(html, /<option value="japan"[^>]*>Japan<\/option>/, "the option reads as the country");

  const beginTag = html.match(/<button[^>]*begin-btn[^>]*>/)?.[0] ?? "";
  assert.ok(beginTag, "the begin button is on the setup");
  assert.match(beginTag, /disabled/, "without a pick it stays shut: the map cannot make one here");

  // The option a player would pick is a door, not a label: the same `beginConfig` the button calls
  // seeds day one in that country.
  const state = ui.startFromOrigin("japan", 7);
  assert.equal(state.origin, "japan");
  assert.equal(state.phase, "playing");
  assert.equal(state.day, 0);
  assert.equal(state.regions.japan.infected, 25, "the outbreak starts where the list said");
  assert.equal(state.regions.usa.infected, 0, "and not in the region a missing origin used to fall back to");
});

/**
 * The list and the plate are one choice. A player who browses the country list has to see what a
 * player hovering the map sees — the same ring on the same country, and the camera walking to the
 * same coordinates — otherwise the list is a form field beside a map that ignores it. `MapView`
 * renders from these two rules, so holding the rules is what keeps the two doors identical.
 */
test("a country picked in the list lights the ring a click on the map lights", () => {
  const fromList = ui.mapHighlight({ selected: null, hover: null, preview: "japan" });
  const fromMap = ui.mapHighlight({ selected: null, hover: "japan", preview: null });
  assert.equal(fromList, "japan", "the list's country is the highlighted one");
  assert.equal(fromList, fromMap, "both doors must leave the plate in the same state");
  assert.deepEqual(
    ui.cameraTargetFor(fromList),
    ui.REGION_LONLAT.japan,
    "and the camera walks to that country's own coordinates",
  );
  assert.deepEqual(
    ui.cameraTargetFor(fromList),
    ui.cameraTargetFor(fromMap),
    "the list and the pointer ask for the same camera move",
  );
});

test("the plate's DOM names the country the list points at", () => {
  // `data-focus` is the plate saying which country it is ringing. Nothing styles or handles it, so it
  // is worth keeping only while something reads it: this holds the attribute to the same answer the
  // rule gives a hover, so it cannot drift into decoration that lies about the plate.
  for (const preview of ["japan", "brazil"]) {
    const html = ui.renderSetupPlate(preview);
    const focus = html.match(/class="map-svg"[^>]*data-focus="([^"]+)"/)?.[1] ?? null;
    assert.equal(focus, preview, "the plate rings the country the list points at");
    assert.equal(
      focus,
      ui.mapHighlight({ selected: null, hover: preview, preview: null }),
      "and it is the answer a pointer on that country gives",
    );
  }
  assert.ok(
    !/data-focus/.test(ui.renderSetupPlate(null)),
    "a plate with nothing pointing at it carries no focus",
  );
});

test("the pointer wins over the list, and hands the ring back when it leaves", () => {
  assert.equal(
    ui.mapHighlight({ selected: null, hover: "brazil", preview: "japan" }),
    "brazil",
    "hovering another country still moves the ring",
  );
  // MapLibre's mouseout clears the pointer: that is what lets the list's country be lit again.
  assert.equal(
    ui.mapHighlight({ selected: null, hover: null, preview: "japan" }),
    "japan",
    "moving off the plate returns the ring to the list's choice",
  );
});

test("the country already picked is not ringed a second time", () => {
  assert.equal(ui.mapHighlight({ selected: "japan", hover: null, preview: "japan" }), null);
  assert.equal(
    ui.mapHighlight({ selected: "japan", hover: "brazil", preview: "japan" }),
    "brazil",
    "a different country under the pointer is still called out",
  );
});

test("the camera zoom leaves room to centre the country, edge included", () => {
  // MapLibre keeps the plate inside maxBounds. At the pick zoom a country near the dateline cannot
  // be centred, and picking Japan landed on central China; the zoom has to narrow until it can.
  const plate = { width: 968, west: -179, east: 179.5 };
  const japanLon = ui.cameraTargetFor("japan")[0];
  const japan = ui.focusZoomFor({ ...plate, lon: japanLon });
  const brazil = ui.focusZoomFor({ ...plate, lon: 0 });
  assert.ok(japan > ui.PICK_ZOOM, `Japan needs a narrower view than ${ui.PICK_ZOOM}, got ${japan}`);
  assert.equal(brazil, ui.PICK_ZOOM, "a country in the middle of the world keeps the pick zoom");
  // Whatever zoom it asks for, the visible half-width has to fit the room the country leaves.
  const visibleHalfWidth = (968 * 360) / (512 * 2 ** japan) / 2;
  assert.ok(
    visibleHalfWidth <= plate.east - japanLon + 0.5,
    `Japan's view reaches ${visibleHalfWidth.toFixed(1)}° from its centre, past the ${(plate.east - japanLon).toFixed(1)}° it has`,
  );
  assert.ok(ui.focusZoomFor({ ...plate, lon: 179.5 }) <= 5, "a country pinned to the edge is capped, not absurd");
});

test("every country in the list has somewhere for the camera to go", () => {
  for (const region of REGIONS) {
    assert.ok(ui.cameraTargetFor(region.id), `${region.id} is in the list but has no lon/lat`);
  }
  assert.equal(ui.cameraTargetFor(null), null);
  assert.equal(ui.cameraTargetFor("not-a-region"), null);
});

test("the tactical palette is frozen: matte tokens in, neon out", () => {
  // The surface is a decision, not a mood: the palette is the contract every screen was redesigned
  // against, and a token that drifts (or a cyberpunk green/cyan creeping back in) should fail here
  // rather than in a screenshot nobody looks at. `src/styles.css` is read as text on purpose — this
  // guards the stylesheet's source, not a rendered style the build could normalise away.
  const css = readFileSync(resolve("src/styles.css"), "utf8");
  const start = css.indexOf(":root {");
  assert.ok(start >= 0, "styles.css still opens with a :root block");
  const root = css.slice(start, css.indexOf("}", start));
  for (const [token, value] of [
    ["--bg", "#101317"],
    ["--dna", "#e08244"],
    ["--holo", "#4b96e6"],
  ]) {
    assert.match(root, new RegExp(`${token}:\\s*${value}`), `${token} keeps ${value}`);
  }
  for (const neon of ["#5ff0a8", "#7fe7ff"]) {
    assert.ok(!css.toLowerCase().includes(neon), `${neon} is the old neon, not this interface`);
  }
});

test("the status room reads the three institutions and the state each is in", () => {
  const quiet = ui.renderInstitutionsRail({});
  assert.match(quiet, /INSTITUTIONS/, "the block belongs to the status room");
  for (const name of ["Research Consortium", "Global Health Regulator", "World News Network"]) {
    assert.ok(quiet.includes(name), `${name} has a row of its own`);
  }
  assert.equal((quiet.match(/inst-badge normal/g) ?? []).length, 3, "nobody has been bought yet");
  assert.ok(quiet.includes("NONE HARDENED"), "and the head says so");
  assert.match(quiet, /style="width:2%"/, "an empty alert still draws its 4px bar");

  // Each row also reads the body's own meter, and every one of those numbers is already in the run:
  // the lab's research stock, the pace the regulator signs off, the attention on the outbreak.
  for (const label of ["RESEARCH", "APPROVAL", "ATTENTION"]) {
    assert.ok(quiet.includes(label), `${label} is read from a number the run already keeps`);
  }
  assert.equal((quiet.match(/inst-read-value/g) ?? []).length, 3, "one meter per body");
  assert.ok(quiet.includes("sequencing intact"), "the lab reads untouched before the first hack");
  assert.ok(quiet.includes("signing on time"), "and the regulator signs on time");
  assert.ok(quiet.includes("desk quiet"), "the media desk is quiet until a trial is retracted");
  assert.ok(!quiet.includes("OPERATIONS"), "the block is a readout, not a second set of buttons");

  // A body hit inside the window is compromised, and the bar carries the alert it is carrying.
  const bought = ui.renderInstitutionsRail({ lab: { alert: 30, hitDay: 5, hack: 4 } });
  assert.match(bought, /class="inst inst-compromised"/);
  assert.ok(bought.includes("COMPROMISED"), "the badge names the state");
  assert.match(bought, /style="width:30%"/, "the bar is the alert, not a fixed fill");
  assert.match(bought, /queue sabotaged 4d ago/, "the reading says when the queue was bent");

  // A trial outlives its own button: while the effect is live the media reads as sceptical.
  const retracted = ui.renderInstitutionsRail({ media: { alert: 20, hitDay: 7, trial: 6 } });
  assert.match(retracted, /sceptical 2d ago/, "the media meter carries the retracted study");

  // A body past the line is hardened: the state, the count in the head, and the amber reading.
  const wall = ui.renderInstitutionsRail({ media: { alert: 75, hitDay: null } });
  assert.match(wall, /class="inst inst-hardened"/);
  assert.ok(wall.includes("HARDENED"), "a hardened body is labelled");
  assert.ok(wall.includes("1 HARDENED"), "and the head counts it");
  assert.match(wall, /style="width:75%"/);
});

test("an operation prints the body it is aimed at, and what that body costs", () => {
  const soft = ui.renderInstitutionsRail({}, "actions");
  for (const short of ["LAB", "REGULATOR", "MEDIA"]) {
    assert.ok(soft.includes(`<b>${short}</b>`), `${short} is named under its own operation`);
  }
  assert.match(soft, /op-target normal/);
  assert.ok(!soft.includes("+35%"), "a soft body charges list price");

  const hard = ui.renderInstitutionsRail({ lab: { alert: 75, hitDay: null } }, "actions");
  assert.match(hard, /op-target hardened/);
  assert.ok(hard.includes("+35%"), "a hardened body prints the surcharge before the refusal does");
  assert.match(hard, /op-alert">75</, "and the alert behind it");
});

test("the difficulty row keeps the disease's words and carries the world's own", () => {
  // The pathogen's copy is the contract the cure blurb must not replace: it describes the disease's
  // clock, which is exactly what the world's chair does not feel.
  assert.equal(DIFFICULTIES.casual.blurb, "Cure research runs 30% slower.");
  assert.equal(DIFFICULTIES.normal.blurb, "The intended outbreak.");
  assert.ok(DIFFICULTIES.brutal.blurb.includes("73% faster"), "brutal still describes the disease's clock");
  for (const id of ["casual", "normal", "brutal"]) {
    const { blurb, cureBlurb } = DIFFICULTIES[id];
    assert.ok(cureBlurb.length > 0, `${id} describes the chair the world sits in`);
    assert.notEqual(cureBlurb, blurb, `${id} does not reuse the disease's line for the world`);
    assert.ok(!/cure research runs/i.test(cureBlurb), `${id} does not sell the response with the disease's clock`);
  }
});

/**
 * The field report: the words a maintainer reads first, the card a player fills in, and its own
 * close key. The card is the real component (static markup, no effects) and the formatter is read
 * through the same bundle, because `src/` uses extensionless imports that node cannot load alone.
 */
const UA_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const UA_EDGE = `${UA_CHROME} Edg/141.0.0.0`;
const UA_SAFARI =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const UA_FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0";

test("the browser summary names the browser and the OS, never the raw agent", () => {
  const { browserSummary } = ui.bugReport;
  assert.equal(browserSummary(UA_CHROME), "Chrome 141 on Windows");
  // Edge and Opera both claim Chrome; the first token wins.
  assert.equal(browserSummary(UA_EDGE), "Edge 141 on Windows");
  assert.equal(browserSummary(UA_SAFARI), "Safari 18 on macOS");
  assert.equal(browserSummary(UA_FIREFOX), "Firefox 132 on Linux");
  assert.equal(browserSummary(""), "an unknown browser on an unknown OS");
});

const ENV_DESKTOP = {
  hoverNone: false,
  coarsePointer: false,
  touchPoints: 0,
  standaloneMedia: false,
  navigatorStandalone: false,
  embedded: false,
  width: 1440,
  height: 900,
};
const ENV_MOBILE_PWA = {
  hoverNone: true,
  coarsePointer: true,
  touchPoints: 5,
  standaloneMedia: true,
  navigatorStandalone: false,
  embedded: false,
  width: 420,
  height: 912,
};

test("the environment rule names the platform, the launch mode and the orientation", () => {
  const { detectEnvironment } = ui.bugReport;
  const phone = detectEnvironment(ENV_MOBILE_PWA);
  assert.equal(phone.platform, "mobile");
  assert.equal(phone.label, "Mobile / Touch");
  assert.equal(phone.display, "standalone");
  assert.equal(phone.displayLabel, "Standalone PWA");
  assert.equal(phone.orientation, "Portrait");
  assert.equal(phone.badge, "DETECTED: MOBILE / PWA");
  assert.equal(phone.stamp, `${APP_VERSION} | Mobile / Touch | Standalone PWA | 420×912 Portrait`);

  const desktop = detectEnvironment(ENV_DESKTOP);
  assert.equal(desktop.platform, "desktop");
  assert.equal(desktop.displayLabel, "Direct Browser");
  assert.equal(desktop.orientation, "Landscape");
  assert.equal(desktop.badge, "DETECTED: DESKTOP");

  // iOS Safari's older standalone flag, and the itch iframe, are separate signals from the media query.
  const ios = detectEnvironment({ ...ENV_MOBILE_PWA, standaloneMedia: false, navigatorStandalone: true });
  assert.equal(ios.displayLabel, "Standalone PWA");
  const embed = detectEnvironment({ ...ENV_MOBILE_PWA, standaloneMedia: false, embedded: true });
  assert.equal(embed.displayLabel, "itch.io Embed");
  assert.equal(embed.badge, "DETECTED: MOBILE / EMBED");

  // A touch-screen laptop keeps a fine primary pointer, so it is still a desktop report.
  assert.equal(detectEnvironment({ ...ENV_DESKTOP, touchPoints: 10 }).platform, "desktop");
});

test("the diagnostics describe the run and the tab, and nothing personal", () => {
  const { diagnosticsLines, detectEnvironment } = ui.bugReport;
  const st = ui.startFromOrigin("usa", 7);
  const lines = diagnosticsLines({
    st,
    visibility: "hidden",
    viewport: { width: 1440, height: 900 },
    userAgent: UA_CHROME,
    environment: detectEnvironment(ENV_DESKTOP),
  });
  assert.ok(lines[0].startsWith("App: Pandemic: Evolved v1."), "the version leads");
  assert.ok(lines.includes("Mode: Pathogen"), "the chair is named");
  assert.ok(
    lines.some((line) => line.includes(`seed ${st.seed}`) && line.includes(`day ${st.day}`)),
    "the run is the seed and the day",
  );
  assert.ok(
    lines.some((line) => line.includes("origin United States")),
    "the origin is the country name",
  );
  assert.ok(lines.includes("Tab: hidden"), "the tab state travels");
  assert.ok(lines.includes("Viewport: 1440×900"), "the viewport is exact");
  assert.ok(lines.includes("Browser: Chrome 141 on Windows"), "the agent is summarised");
  assert.ok(
    lines.includes("Environment: Desktop · Direct Browser · 1440×900 Landscape"),
    "the detected platform travels with the rest",
  );
  // The privacy rule: the strain name and the raw agent never appear in a report.
  assert.ok(!lines.join("\n").includes("HARNESS"), "the player's strain name stays home");
  assert.ok(!lines.join("\n").includes("Mozilla"), "the raw user agent stays home");
});

test("the setup screen still has diagnostics, and says so", () => {
  const lines = ui.bugReport.diagnosticsLines({
    st: null,
    visibility: "visible",
    viewport: { width: 800, height: 600 },
    userAgent: UA_CHROME,
  });
  assert.ok(lines.includes("Mode: none — setup screen"));
  assert.ok(!lines.some((line) => line.startsWith("Run:")), "there is no run to describe");
});

test("the clipboard block is the category, the words and the diagnostics", () => {
  const text = ui.bugReport.bugReportMarkdown({
    category: "audio",
    description: "  Muting twice kills the music  ",
    diagnostics: ["App: Pandemic: Evolved v1.4", "Viewport: 1440×900"],
  });
  assert.ok(text.startsWith("**[DESKTOP] BUG LOG // AUDIO / CONTROLS**"));
  assert.ok(text.includes("Muting twice kills the music"), "the description is trimmed, not rewritten");
  assert.ok(text.includes("- App: Pandemic: Evolved v1.4"));
  assert.ok(text.includes("#bug-reports"), "the block says where it belongs");
  assert.ok(!text.includes("\n\n\n"), "no run of blank lines");

  const empty = ui.bugReport.bugReportMarkdown({ category: "other", description: "   ", diagnostics: [] });
  assert.ok(empty.includes("(no description)"), "an empty report is still usable");
});

test("the issue title leads with the platform prefix and keeps the sentence short", () => {
  const { bugReportTitle } = ui.bugReport;
  assert.equal(
    bugReportTitle({ category: "visual", description: "Map flickers", platform: "mobile" }),
    "[Mobile]: Visual / Map: Map flickers",
  );
  assert.equal(
    bugReportTitle({ category: "visual", description: "Map flickers" }),
    "[Desktop]: Visual / Map: Map flickers",
  );
  const long = bugReportTitle({ category: "gameplay", description: "x".repeat(200), platform: "mobile" });
  assert.ok(long.length < 90, "the title stays inside GitHub's comfort zone");
  assert.ok(long.endsWith("…"));
  assert.equal(bugReportTitle({ category: "other", description: "", platform: "mobile" }), "[Mobile]: Other");
});

test("the GitHub link picks the template for the detected platform", () => {
  const { bugReportUrl, diagnosticsLines, detectEnvironment } = ui.bugReport;
  const make = (environment) => {
    const diagnostics = diagnosticsLines({
      st: ui.startFromOrigin("usa", 7),
      visibility: "visible",
      viewport: { width: 1440, height: 900 },
      userAgent: UA_CHROME,
      environment,
    });
    return new URL(bugReportUrl({ category: "visual", description: "Rail jumps", diagnostics, environment }));
  };

  const desktop = make(detectEnvironment(ENV_DESKTOP));
  assert.equal(
    desktop.origin + desktop.pathname,
    "https://github.com/DrIamlegion/pandemic-evolved/issues/new",
  );
  assert.equal(desktop.searchParams.get("template"), "desktop-bug.yml");
  assert.equal(desktop.searchParams.get("title"), "[Desktop]: Visual / Map: Rail jumps");
  assert.ok(desktop.searchParams.get("body").includes(`- App: Pandemic: Evolved ${APP_VERSION}`));

  const mobile = make(detectEnvironment(ENV_MOBILE_PWA));
  assert.equal(mobile.searchParams.get("template"), "mobile-bug.yml");
  assert.equal(mobile.searchParams.get("title"), "[Mobile]: Visual / Map: Rail jumps");
  const body = mobile.searchParams.get("body");
  assert.ok(body.includes("**[MOBILE] BUG LOG"), "the copied block is tagged before it is pasted");
  assert.ok(
    body.includes("Environment: Mobile / Touch · Standalone PWA · 420×912 Portrait"),
    "the detected environment is pre-filled",
  );
});

test("the outcome reads from the chair that was played", () => {
  const { outcomeLabel } = ui.bugReport;
  const st = ui.startFromOrigin("usa", 7);
  st.phase = "won";
  assert.equal(outcomeLabel(st), "OUTBREAK COMPLETE");
  st.phase = "lost";
  assert.equal(outcomeLabel(st), "HUMANITY SURVIVES");

  st.mode = "cure";
  st.phase = "lost";
  st.ending = "cure";
  assert.equal(outcomeLabel(st), "CURE HOLDS");
  st.ending = "eradication";
  assert.equal(outcomeLabel(st), "OUTBREAK ERADICATED");
  st.phase = "won";
  st.ending = "burnout";
  assert.equal(outcomeLabel(st), "NOBODY ANSWERED");
  st.ending = "collapse";
  assert.equal(outcomeLabel(st), "THE PROGRAMME FAILED");
});

test("the after-action post closes on a playable challenge link", () => {
  const st = ui.startFromOrigin("usa", 7);
  st.phase = "won";
  const runUrl =
    "https://driamlegion.github.io/pandemic-evolved/?seed=7&origin=usa&pathogen=bacteria&difficulty=normal";
  const text = ui.bugReport.runSummaryMarkdown({
    st,
    runUrl,
    synergies: ["Clotting + Necrosis", "Airborne + Waterborne"],
  });
  assert.ok(text.startsWith(`**AFTER-ACTION REPORT // PANDEMIC: EVOLVED ${APP_VERSION}**`));
  assert.ok(text.includes("- Outcome: OUTBREAK COMPLETE"));
  assert.ok(text.includes("- Chair: Bacteria · Normal"), "the pathogen and the difficulty");
  assert.ok(text.includes(`- Origin: United States · ended day ${st.day}`));
  assert.ok(text.includes(`- Seed: ${st.seed}`));
  assert.ok(text.includes("- Synergies: Clotting + Necrosis · Airborne + Waterborne"));
  // The link is the block's last line and stands alone, so a pasted score unfurls as one card.
  assert.ok(text.includes("**▶ PLAY THIS RUN**"));
  assert.ok(text.endsWith(`\n${runUrl}`), "the challenge URL closes the post");
  assert.equal(text.split(runUrl).length - 1, 1, "the run is linked exactly once");

  const bare = ui.bugReport.runSummaryMarkdown({
    st: ui.startFromOrigin("usa", 7),
    runUrl: "",
    synergies: [],
  });
  assert.ok(bare.includes("- Synergies: none this run"));
  assert.ok(!bare.includes("PLAY THIS RUN"), "no link, no dangling heading");
});

test("the report card offers four categories, the diagnostics and both exits", () => {
  const st = ui.startFromOrigin("usa", 7);
  const html = ui.renderBugReport(st);
  for (const label of ["Visual / Map", "Gameplay / Balance", "Audio / Controls", "Other"]) {
    assert.ok(html.includes(label), `${label} is one of the choices`);
  }
  assert.ok(html.includes("RUN DIAGNOSTICS"), "the card says what it will send");
  assert.ok(html.includes(`seed ${st.seed}`), "the run travels with the report");
  assert.ok(html.includes("<textarea"), "there is somewhere to describe it");
  // The issue form: the repo's own template, with the title and body already filled in.
  assert.match(
    html,
    /href="https:\/\/github\.com\/DrIamlegion\/pandemic-evolved\/issues\/new\?template=desktop-bug\.yml&amp;title=/,
    "GitHub opens the desktop form when no browser is there to detect",
  );
  assert.ok(html.includes("DETECTED: DESKTOP"), "the card names the queue it will file into");
  assert.ok(html.includes("https://discord.gg/u98XR5qXaf"), "and the community link is the invite");
  assert.ok(html.includes("COPY REPORT FOR DISCORD"), "the clipboard path is on the card");
});

test("the report card has no run on the setup screen, and says so", () => {
  const html = ui.renderBugReport(null);
  assert.ok(html.includes("Mode: none — setup screen"));
  assert.ok(!html.includes("seed undefined"));
});

test("an award wears the helix and a field sample wears a vial, never `[DNA +n]`", () => {
  const html = ui.renderAwardMarkup();
  // The regression: the plate once drew a bubble and, one row under it, a bracketed `[DNA +3]` for
  // the field sample — two DNA callouts for two different awards, read as one award twice.
  assert.ok(!html.includes("[DNA"), "no bracketed DNA label is left on a marker");
  assert.ok(!/DNA\s?\+/.test(html), "and no DNA callout survives beside an amount");
  assert.equal((html.match(/class="bubble-helix"/g) ?? []).length, 1, "one award, one helix mark");
  assert.equal((html.match(/class="sample-vial"/g) ?? []).length, 1, "the sample has its own glyph");
  assert.ok(html.includes(">+3<") && html.includes(">+4<"), "both still print what they pay");
  // The marker bodies are the only place the plate writes that text, so the file itself is held too:
  // a sample re-declared inline with a bracket would otherwise slip past the component render.
  const source = readFileSync(new URL("../src/components/MapView.tsx", import.meta.url), "utf8");
  assert.ok(!source.includes("[DNA"), "no bracketed DNA label in the plate's own source");
});

test("Escape closes the report card, and nothing else does", () => {
  let closed = 0;
  const press = (key) => ({ key, preventDefault() {}, stopPropagation() {} });
  assert.equal(ui.handleDialogKey(press("Escape"), () => closed++), true);
  assert.equal(closed, 1, "Esc is the close key");
  assert.equal(ui.handleDialogKey(press("Enter"), () => closed++), false);
  assert.equal(ui.handleDialogKey(press("?"), () => closed++), false);
  assert.equal(closed, 1, "typing is not a close");
});

test("a crash is packaged with the chair, the day and the seed it broke on", () => {
  const st = ui.startFromOrigin("usa", 7);
  assert.deepEqual(ui.telemetry.runFacts(st), { chair: "pathogen", day: st.day, seed: st.seed });
  assert.equal(ui.telemetry.runFacts(null), null, "the setup screen has no run to name");

  const cure = ui.startFromOrigin("usa", 7);
  cure.mode = "cure";
  assert.equal(ui.telemetry.runFacts(cure).chair, "cure", "the world's chair is the cure");

  const record = {
    message: "Cannot read properties of undefined (reading 'regions')",
    signature: ui.telemetry.crashSignature("Cannot read properties of undefined (reading 'regions')"),
    stack: "TypeError: Cannot read properties of undefined\n    at stepDay (sim.ts:412:9)",
    kind: "error",
    at: "2026-12-06T03:00:00.000Z",
    browser: "Chrome 141 on Windows",
    run: ui.telemetry.runFacts(st),
  };
  const lines = ui.telemetry.crashDiagnostics(record);
  assert.ok(lines.includes(`App: Pandemic: Evolved ${APP_VERSION}`), "the version travels with it");
  assert.ok(lines.includes(`Run: day ${st.day} · seed ${st.seed}`), "the run travels with it");
  assert.ok(lines.includes("Chair: pathogen"));
  assert.ok(lines.includes("Browser: Chrome 141 on Windows"), "a summary, not the user agent");

  const setup = ui.telemetry.crashDiagnostics({ ...record, run: null });
  assert.ok(setup.includes("Run: none — setup screen"));
});

test("one crash has one signature, whatever numbers it carries", () => {
  const a = ui.telemetry.crashSignature("regions.usa holds 1200 people in a country of 1000");
  const b = ui.telemetry.crashSignature("regions.usa holds 3400 people in a country of 1200");
  assert.equal(a, b, "the same bug on two days is the same signature");
  assert.notEqual(a, ui.telemetry.crashSignature("dna = NaN"));
  assert.ok(ui.telemetry.crashSignature("x".repeat(400)).length <= 120, "a signature stays a key");
});

test("the crash card's link is a pre-filled, labelled issue", () => {
  const record = {
    message: "Cannot read properties of undefined (reading 'regions')",
    signature: ui.telemetry.crashSignature("Cannot read properties of undefined (reading 'regions')"),
    stack: "TypeError: Cannot read properties of undefined\n    at stepDay (sim.ts:412:9)",
    kind: "rejection",
    at: "2026-12-06T03:00:00.000Z",
    browser: "Chrome 141 on Windows",
    run: { chair: "pathogen", day: 12, seed: 4242 },
  };
  const url = ui.telemetry.crashIssueUrl(record);
  assert.ok(url.startsWith("https://github.com/DrIamlegion/pandemic-evolved/issues/new?"));
  const labels = decodeURIComponent(/[?&]labels=([^&]*)/.exec(url)[1]);
  assert.equal(
    labels,
    "bug,auto-bug,platform: desktop",
    "a crash joins the bug queue, the fuzzer's queue and the platform queue the tags read",
  );
  const body = decodeURIComponent(url.slice(url.indexOf("&body=") + "&body=".length));
  assert.ok(body.includes(`**Crash on Pandemic: Evolved ${APP_VERSION}**`));
  assert.ok(body.includes("- Run: day 12 · seed 4242"));
  assert.ok(body.includes("at stepDay (sim.ts:412:9)"), "the stack is in the report");
  assert.ok(body.includes(`<!-- crash-signature: ${record.signature} -->`), "the dedupe marker is there");
  assert.ok(!/mozilla\/5\.0/i.test(url), "no raw user agent leaves the tab");
});

test("a crash carries the platform label of the tab it came from", () => {
  // `discord-issues.yml` applies the forum tag from `platform: mobile` / `platform: desktop`, so the
  // label the two issue forms set is the one the crash link has to carry too.
  assert.equal(ui.telemetry.crashIssueLabels("mobile"), "bug,auto-bug,platform: mobile");
  assert.equal(ui.telemetry.crashIssueLabels("desktop"), "bug,auto-bug,platform: desktop");
});

test("what a promise rejected with still lands as one readable line", () => {
  assert.equal(ui.telemetry.crashMessage(new Error("boom\n    at something")), "boom");
  assert.equal(ui.telemetry.crashMessage("the intel fetch died"), "the intel fetch died");
  assert.equal(ui.telemetry.crashMessage(undefined), "an empty rejection");
  assert.ok(ui.telemetry.crashMessage("x".repeat(600)).length <= 240, "a message is a line");
});

test("the reporter installs nothing where there is no window, and hands back its uninstall", () => {
  const uninstall = ui.telemetry.installCrashReporter(() => null);
  assert.equal(typeof uninstall, "function");
  uninstall();
  assert.equal(ui.telemetry.lastCrash(), null, "no crash has been caught in the suite");
  ui.telemetry.dismissCrash();
  assert.equal(ui.telemetry.lastCrash(), null, "dismissing nothing is not a crash");
});
test("a throwing child is caught by the boundary and carded, not lost to a blank tab", () => {
  const html = ui.renderErrorBoundary(
    new Error("Cannot read properties of undefined (reading 'regions')"),
  );
  assert.ok(html.includes("SIMULATION HALTED"), "the tab says what happened");
  assert.ok(html.includes("RELOAD SIMULATION"), "there is a way back to the last autosave");
  assert.ok(html.includes("REPORT CRASH TO GITHUB"), "and a way to file it");
  assert.match(
    html,
    /href="https:\/\/github\.com\/DrIamlegion\/pandemic-evolved\/issues\/new\?labels=bug%2Cauto-bug%2Cplatform%3A%20desktop&amp;title=/,
    "the report opens pre-filled, in the fuzzer's own queue",
  );
  // The boundary feeds the reporter the window listeners feed, so the card it just drew has facts
  // and the same record is what the issue link carries.
  const record = ui.telemetry.lastCrash();
  assert.equal(record.kind, "render", "a render crash is filed as one");
  assert.ok(record.message.includes("reading 'regions'"));
  assert.ok(record.stack.includes("at Boom (boom.tsx:3:9)"), "React's component stack travels too");
  // The card prints the message; React escapes its apostrophes, so the prefix is what holds.
  assert.ok(html.includes("Cannot read properties of undefined"), "the card prints the error it caught");
});

test("first-time setup offers 1-click quick start, origin chips, and hides an empty service record", () => {
  const html = ui.renderStart();
  assert.ok(html.includes("QUICK START"), "quick start button is immediately available");
  assert.ok(html.includes("quick-start-btn"), "quick start button uses its primary class");
  assert.ok(html.includes("origin-chips"), "suggested origin chips are rendered");
  assert.ok(html.includes("STEP 1"), "map prompt clearly states step 1");
  assert.ok(!html.includes("SERVICE RECORD"), "empty 0-run service record is hidden for first-time players");
});

test("early pathogen rail shows the first-steps guide while keeping all five operations", () => {
  const html = ui.renderPathogenRail("actions");
  assert.ok(html.includes("FIRST STEPS"), "day-0 rail opens with clear first steps");
  assert.ok(html.includes("Collect DNA"), "mentions collecting map DNA");
  assert.ok(html.includes("Open Laboratory (L)"), "mentions opening the laboratory");
  assert.ok(html.includes("Watch Detection"), "mentions when operations unlock");
  assert.ok(html.includes("help-host"), "operations header carries an on-demand help tooltip");
});

test("status rail bars expose on-demand floating help tooltips in both chairs", () => {
  const pathogenHtml = ui.renderPathogenRail("status");
  assert.ok(pathogenHtml.includes("help-host"), "pathogen stat bars host on-demand tooltips");
  assert.ok(
    pathogenHtml.includes("how quickly cases multiply"),
    "infectivity tooltip explains the mechanic in plain English",
  );
  const cureHtml = ui.renderCureRail("status");
  assert.ok(cureHtml.includes("help-host"), "cure response rows host on-demand tooltips");
  assert.ok(
    cureHtml.includes("Research capacity: the world"),
    "research capacity tooltip explains the mechanic",
  );
});

test("start screen includes the BSL-4 Mastery Dossier toggle", () => {
  const html = ui.renderStart();
  assert.ok(html.includes("BSL-4 MASTERY"), "mastery dossier header is rendered");
  assert.ok(html.includes("/ 18 MEDALS"), "shows total medal goal across both chairs");
});
