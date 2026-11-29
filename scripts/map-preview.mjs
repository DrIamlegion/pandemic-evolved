// Authoring loop for the world map.
//
//   npm run map:data      (once)  fetch + simplify lakes and rivers
//   npm run map:relief    (once)  build the hillshade from elevation data
//   npm run map:preview           render the candidates to .map-studio/
//
// The preview draws with the game's own geometry code — the same projection and
// the same 1:50m countries — so what you judge here is what the map will be.
//
// There are four cards because only four questions are open: whether the added
// detail is worth it at all (today's map vs the relief map), and which palette
// the relief map should wear.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { geoArea, geoPath } from "d3-geo";
import { HEIGHT, WIDTH, countriesAt, projectionFor } from "./map-frame.mjs";

const CACHE = resolve(".map-cache");
const OUT = resolve(".map-studio");

const load = (path) => JSON.parse(readFileSync(path, "utf8"));

/* ---------------------------------------------------------------- data --- */

function cached(name) {
  const path = resolve(CACHE, `${name}.simplified.geojson`);
  return existsSync(path) ? load(path).features : null;
}

const lakes = cached("ne_50m_lakes");
const rivers = cached("ne_50m_rivers_lake_centerlines");

if (!lakes || !rivers) {
  console.error("missing .map-cache — run `npm run map:data` first");
  process.exit(1);
}

/**
 * Natural Earth polygons are not consistently wound, and a ring wound the wrong
 * way is read as the whole globe minus the shape — which draws the sphere
 * outline as a giant ellipse over the map. Flip any ring that covers more than
 * a hemisphere.
 */
function oriented(feature) {
  if (geoArea(feature) <= 2 * Math.PI) return feature;
  const flip = (rings) => rings.map((ring) => ring.slice().reverse());
  const geometry = { ...feature.geometry };
  if (geometry.type === "Polygon") geometry.coordinates = flip(geometry.coordinates);
  if (geometry.type === "MultiPolygon") geometry.coordinates = geometry.coordinates.map(flip);
  return { ...feature, geometry };
}

/**
 * One frame for every layer. Fitting lakes or rivers to their own extent scales
 * them to a different map and tears the picture apart.
 */
const countries = countriesAt("50m");
const path = geoPath(projectionFor(countries));
const shape = (list) => list.map((f) => path(f) ?? "").filter(Boolean);

const LAND = shape(countries);
const LAKES = shape(lakes.map(oriented));
const RIVERS = shape(rivers);

/* ---------------------------------------------------------------- looks --- */

const STYLES = {
  flat: {
    label: "Flat slate",
    sea: "#0a1b23",
    land: "#24343a",
    coast: "#6f9aa8",
    border: "#0a1216",
    river: "#5f8794",
  },
  ink: {
    label: "Ink on blue",
    sea: "#0b2536",
    land: "#1b3a4a",
    coast: "#8fe3ff",
    border: "#061019",
    river: "#7cc3dd",
  },
  paper: {
    label: "Paper",
    sea: "#cfdde2",
    land: "#efe7d4",
    coast: "#8a7a5c",
    border: "#8a7a5c",
    river: "#9c8f72",
  },
};

/* ------------------------------------------------------------- drawing --- */

/**
 * The cards are shown as <img>, and an SVG loaded that way may not fetch
 * external files — the relief has to travel inline as a data URI.
 */
const RELIEF_URI = (() => {
  const file = resolve(CACHE, "relief.png");
  return existsSync(file) ? `data:image/png;base64,${readFileSync(file).toString("base64")}` : null;
})();

const paths = (list, attrs) =>
  list.map((p) => `<path d="${p}"${attrs ? ` ${attrs}` : ""} />`).join("\n      ");

function render({ style, detail, relief }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" stroke-linejoin="round" stroke-linecap="round">
    <defs>
      <!--
        One copy of the land geometry, reused three times. The relief is clipped
        to it: the elevation raster also carries shelf bathymetry, so left
        unclipped its shading spills into the sea around every coast.
      -->
      <g id="landshape">${paths(LAND, "")}</g>
      <clipPath id="landclip"><use href="#landshape" /></clipPath>
    </defs>
    <rect width="${WIDTH}" height="${HEIGHT}" fill="${style.sea}" />
    <g class="land" fill="${style.land}">
      <use href="#landshape" />
    </g>
    <!--
      The shade sits between the fill and the coastline: painted over the fill so
      the terrain belongs to the land, redrawn coast on top so the outline stays
      crisp. There is deliberately no outer glow — a halo in the sea is what made
      the land read as hovering above the water.
    -->
    ${relief && RELIEF_URI ? `<g class="relief" clip-path="url(#landclip)"><image href="${RELIEF_URI}" x="0" y="0" width="${WIDTH}" height="${HEIGHT}" opacity="0.75" /></g>` : ""}
    <g class="coast" fill="none" stroke="${style.coast}" stroke-width="0.45">
      <use href="#landshape" />
    </g>
    ${detail ? `<g class="lakes">${paths(LAKES, `fill="${style.sea}" stroke="${style.coast}" stroke-width="0.3" opacity="0.95"`)}</g>
    <g class="rivers">${paths(RIVERS, `fill="none" stroke="${style.river}" stroke-width="0.35" opacity="0.5"`)}</g>` : ""}
    <g class="borders">${paths(LAND, `fill="none" stroke="${style.border}" stroke-width="0.35"`)}</g>
  </svg>
`;
}

/* ----------------------------------------------------------------- page --- */

const CARDS = [
  {
    name: "50m-flat",
    style: "flat",
    detail: false,
    relief: false,
    note: "today's map — no lakes, rivers or relief",
  },
  {
    name: "50m-relief-flat",
    style: "flat",
    detail: true,
    relief: true,
    note: "lakes, rivers, hillshade — flat slate",
  },
  {
    name: "50m-relief-ink",
    style: "ink",
    detail: true,
    relief: true,
    note: "lakes, rivers, hillshade — ink on blue",
  },
  {
    name: "50m-relief-paper",
    style: "paper",
    detail: true,
    relief: true,
    note: "lakes, rivers, hillshade — paper",
  },
];

function page(cards) {
  const figures = cards
    .map(
      (card) => `
  <figure>
    <div class="frame" style="background:${card.style.sea}">
      <img src="${card.name}.svg?v=${Date.now()}" alt="${card.name}" width="${WIDTH}" height="${HEIGHT}" />
    </div>
    <figcaption>${card.style.label} <code>${card.name}</code> — ${card.note}</figcaption>
  </figure>`,
    )
    .join("\n");

  return `<!doctype html>
<meta charset="utf-8" />
<title>World map studio</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 28px; background: #050b0e; color: #cfe3ea;
         font: 13px ui-monospace, "Cascadia Mono", Consolas, monospace; }
  h1 { font-size: 15px; letter-spacing: 0.18em; font-weight: 600; margin: 0 0 4px; }
  p { margin: 0 0 22px; color: #6f8b96; font-size: 11px; letter-spacing: 0.06em; }
  figure { margin: 0 0 26px; }
  .frame { border: 1px solid #16242b; border-radius: 12px; overflow: hidden; line-height: 0; }
  img { width: 100%; height: auto; display: block; }
  figcaption { margin-top: 8px; font-size: 10px; letter-spacing: 0.12em; color: #7f9aa5; text-transform: uppercase; }
  code { color: #8ee9ff; text-transform: none; letter-spacing: 0.04em; }
</style>
<h1>WORLD MAP STUDIO</h1>
<p>Natural Earth 1:50m &middot; d3-geo &middot; ${WIDTH}x${HEIGHT} &middot; first card is today, the rest answer it</p>
${figures}
`;
}

/* ----------------------------------------------------------------- run --- */

mkdirSync(OUT, { recursive: true });

if (!RELIEF_URI) {
  console.warn("no .map-cache/relief.png — run `npm run map:relief`; relief cards render without shade");
}

// Cards are named by hand, so drop last run's artwork instead of leaving orphans.
for (const file of readdirSync(OUT)) {
  if (file.endsWith(".svg")) rmSync(resolve(OUT, file));
}

const rendered = CARDS.map((card) => {
  const style = STYLES[card.style];
  const svg = render({ style, detail: card.detail, relief: card.relief });
  writeFileSync(resolve(OUT, `${card.name}.svg`), svg);
  return { ...card, style, kb: Math.round(svg.length / 1024) };
});

writeFileSync(resolve(OUT, "index.html"), page(rendered));

console.log(`wrote ${rendered.length} candidates to .map-studio/`);
for (const card of rendered) {
  console.log(`  ${card.name.padEnd(18)} ${String(card.kb).padStart(5)} KB  ${card.note}`);
}
