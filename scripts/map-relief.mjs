// Build a shaded-relief overlay for the world map.
//
//   npm run map:relief          -> .map-cache/relief.png
//
// Source: the NASA-derived global topology/bump map shipped with three-globe
// (public domain, 2048x1024 equirectangular, 378 KB). Ocean is black, land is
// luminance-coded elevation, which is exactly what a hillshade needs.
//
// The shade is computed in geographic space (real metres per pixel, so high
// latitudes are not over-lit), then reprojected into the game's Natural Earth
// frame by inverting the projection per output pixel. Output alpha is the
// deviation from flat: dark on north-west-facing shadows, light on sunlit
// slopes. Ocean and ice stay fully transparent. The studio clips the result to
// the land shape, because the raster also carries shelf bathymetry.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PNG } from "pngjs";
import { HEIGHT, WIDTH, countriesAt, projectionFor } from "./map-frame.mjs";
const SCALE = 2; // supersample: the PNG is downscaled by the browser
const CACHE = resolve(".map-cache");
const SOURCE = resolve(CACHE, "elevation-src.png");
const OUT = resolve(CACHE, "relief.png");
const SOURCE_URL = "https://unpkg.com/three-globe/example/img/earth-topology.png";

/** Sun: north-west, 45° up — the cartographic default. */
const AZIMUTH = (315 * Math.PI) / 180;
const ZENITH = (45 * Math.PI) / 180;
/**
 * What flat ground shades to: cos(zenith), ~0.707. Relief has to be measured
 * against this, not against 0.5, or every plain reads as sunlit and only a
 * sliver of the land ever casts a shadow.
 */
const FLAT = Math.cos(ZENITH);
/**
 * Two-tone relief: shadowed slopes darken, sunlit slopes catch a little light.
 * Both stay low enough that flat ground is nearly transparent, so the land fill
 * still reads as one solid shape; absolute shading (not a high-pass) keeps the
 * relief smooth instead of turning every ridge into a contour scribble.
 */
const SHADOW_STRENGTH = 2.2;
const SHADOW_MAX = 0.4;
const LIGHT_STRENGTH = 0.9;
const LIGHT_MAX = 0.13;
const BLUR_RADIUS = 11;
const EARTH_R = 6_371_000;
const MAX_ELEVATION = 8848;

// Same frame as the studio and the game — not fitted to the raw Natural Earth
// file, which still carries Antarctica and would shift everything north.
const projection = projectionFor(countriesAt("50m"));

if (!existsSync(SOURCE)) {
  throw new Error(`missing ${SOURCE} — run \`npm run map:data\` first (it fetches ${SOURCE_URL})`);
}

const src = PNG.sync.read(readFileSync(SOURCE));
const { width: SW, height: SH, data } = src;
const height = new Float32Array(SW * SH);
for (let i = 0, p = 0; i < height.length; i++, p += 4) {
  height[i] = (data[p] / 255) * MAX_ELEVATION;
}

/* ------------------------------------------------------------- hillshade --- */

const shade = new Float32Array(SW * SH);
const dLon = (2 * Math.PI) / SW;
const dLat = Math.PI / SH;

for (let y = 0; y < SH; y++) {
  const lat = Math.PI / 2 - (y + 0.5) * dLat;
  const cos = Math.max(Math.cos(lat), 1e-6);
  const dx = EARTH_R * cos * dLon;
  const dy = EARTH_R * dLat;
  const yPrev = Math.max(0, y - 1);
  const yNext = Math.min(SH - 1, y + 1);

  for (let x = 0; x < SW; x++) {
    const xPrev = (x - 1 + SW) % SW;
    const xNext = (x + 1) % SW;
    const centre = height[y * SW + x];
    if (centre <= 0) {
      shade[y * SW + x] = 0.5;
      continue;
    }
    const dzdx = (height[y * SW + xNext] - height[y * SW + xPrev]) / (2 * dx);
    // Rows run north -> south, so a positive row delta is a southern drop.
    const dzdy = (height[yPrev * SW + x] - height[yNext * SW + x]) / (2 * dy);
    const slope = Math.atan(Math.hypot(dzdx, dzdy));
    const aspect = Math.atan2(dzdy, -dzdx);
    shade[y * SW + x] =
      Math.cos(ZENITH) * Math.cos(slope) +
      Math.sin(ZENITH) * Math.sin(slope) * Math.cos(AZIMUTH - aspect);
  }
}

/** Separable box blur: the source grid is coarse and reads as noise otherwise. */
function blurGrid(src, radius) {
  const tmp = new Float32Array(SW * SH);
  const outGrid = new Float32Array(SW * SH);
  const span = radius * 2 + 1;
  for (let y = 0; y < SH; y++) {
    for (let x = 0; x < SW; x++) {
      let sum = 0;
      for (let o = -radius; o <= radius; o++) sum += src[y * SW + ((x + o + SW) % SW)];
      tmp[y * SW + x] = sum / span;
    }
  }
  for (let y = 0; y < SH; y++) {
    for (let x = 0; x < SW; x++) {
      let sum = 0;
      for (let o = -radius; o <= radius; o++) {
        const yy = Math.min(SH - 1, Math.max(0, y + o));
        sum += tmp[yy * SW + x];
      }
      outGrid[y * SW + x] = sum / span;
    }
  }
  return outGrid;
}

const smooth = blurGrid(blurGrid(shade, BLUR_RADIUS), BLUR_RADIUS);

/* ---------------------------------------------------------------- output --- */

const W = WIDTH * SCALE;
const H = HEIGHT * SCALE;
const out = new PNG({ width: W, height: H });
const sample = (lon, lat) => {
  const fx = ((((lon + 180) / 360) * SW - 0.5) % SW + SW) % SW;
  const fy = Math.min(SH - 1, Math.max(0, ((90 - lat) / 180) * SH - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const x1 = (x0 + 1) % SW;
  const y1 = Math.min(SH - 1, y0 + 1);
  const at = (grid) =>
    grid[y0 * SW + x0] * (1 - tx) * (1 - ty) +
    grid[y0 * SW + x1] * tx * (1 - ty) +
    grid[y1 * SW + x0] * (1 - tx) * ty +
    grid[y1 * SW + x1] * tx * ty;
  return { elev: at(height), s: at(smooth) };
};

for (let py = 0; py < H; py++) {
  for (let px = 0; px < W; px++) {
    const p = (py * W + px) << 2;
    const point = projection.invert([(px + 0.5) / SCALE, (py + 0.5) / SCALE]);
    if (!point || !Number.isFinite(point[0])) {
      out.data[p + 3] = 0;
      continue;
    }
    // No ice: Antarctica and the polar shelves stay bare.
    if (point[1] < -55) {
      out.data[p + 3] = 0;
      continue;
    }
    const { elev, s } = sample(point[0], point[1]);
    if (elev <= 0) {
      out.data[p + 3] = 0;
      continue;
    }
    const delta = s - FLAT;
    const shadow = delta < 0;
    const alpha = shadow
      ? Math.min(SHADOW_MAX, -delta * SHADOW_STRENGTH)
      : Math.min(LIGHT_MAX, delta * LIGHT_STRENGTH);
    const value = shadow ? 0 : 255;
    out.data[p] = value;
    out.data[p + 1] = value;
    out.data[p + 2] = value;
    out.data[p + 3] = Math.round(alpha * 255);
  }
}

mkdirSync(CACHE, { recursive: true });
writeFileSync(OUT, PNG.sync.write(out));
console.log(`wrote .map-cache/relief.png  ${W}x${H}  ${Math.round(statSync(OUT).size / 1024)} KB`);
