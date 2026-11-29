// Fetch + simplify everything the map studio needs.
//
//   npm run map:data
//
// Sources are Natural Earth 1:50m vectors (public domain) from the
// nvkelso/natural-earth-vector mirror, simplified to the size the map is
// actually drawn at (1000x520) with mapshaper, run on demand via npx — it is
// deliberately not an installed dependency — plus the grayscale elevation
// raster that `npm run map:relief` turns into a hillshade.
//
// Output lands in .map-cache/ and is reproducible: delete the folder and re-run
// this, then `npm run map:relief` and `npm run map:preview`.

import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { resolve } from "node:path";

const CACHE = resolve(".map-cache");
/**
 * mapshaper runs through npx. It has to go through a shell: since Node 20.12
 * execFile refuses to launch the `.cmd` shim that `npx` is on Windows.
 */
const NPX = process.platform === "win32" ? "npx.cmd" : "npx";
const BASE =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/";

/**
 * Only the layers world-atlas does not ship. Countries come from
 * `world-atlas/countries-50m.json` (already cut at the antimeridian), so there
 * is nothing to download or simplify for them.
 */
const LAYERS = ["ne_50m_lakes", "ne_50m_rivers_lake_centerlines"];

/**
 * The hillshade source: NASA-derived global topology, already 8-bit grayscale
 * and equirectangular, so it needs no simplification — just a download.
 */
const RASTER = {
  file: "elevation-src.png",
  url: "https://unpkg.com/three-globe/example/img/earth-topology.png",
};

/** Simplification tolerance, in output pixels. The map is 1000px wide. */
const RESOLUTION = 1100;

mkdirSync(CACHE, { recursive: true });

for (const name of LAYERS) {
  const raw = resolve(CACHE, `${name}.geojson`);
  const out = resolve(CACHE, `${name}.simplified.geojson`);

  if (!existsSync(raw)) {
    process.stdout.write(`  downloading ${name} … `);
    execFileSync("curl", ["-fsSL", "--max-time", "180", "-o", raw, `${BASE}${name}.geojson`]);
    console.log("done");
  }

  if (!existsSync(out)) {
    try {
      execSync(
        `${NPX} --yes mapshaper "${raw}" -simplify resolution=${RESOLUTION} keep-shapes -o "${out}" format=geojson`,
        { stdio: "pipe" },
      );
    } catch (error) {
      const detail = error.stderr?.toString().trim() || error.message;
      throw new Error(`mapshaper failed on ${name}:\n${detail}`);
    }
  }

  const kb = Math.round(statSync(out).size / 1024);
  console.log(`  ${name.padEnd(34)} ${String(kb).padStart(5)} KB  -> .map-cache/`);
}

const raster = resolve(CACHE, RASTER.file);
if (!existsSync(raster)) {
  process.stdout.write(`  downloading ${RASTER.file} … `);
  execFileSync("curl", ["-fsSL", "--max-time", "180", "-o", raster, RASTER.url]);
  console.log("done");
}
const rasterKb = Math.round(statSync(raster).size / 1024);
console.log(`  ${RASTER.file.padEnd(34)} ${String(rasterKb).padStart(5)} KB  -> .map-cache/`);
