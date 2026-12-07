import { useEffect, useMemo, useRef, useState } from "react";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
// MapLibre v6 is ESM-only and locates its parsing worker from the imported
// module's URL. Vite moves that module during pre-bundling, so the worker URL
// has to be handed to it explicitly or the map hangs on a blank worker.
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { GeoJSONSource, LngLatLike, Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { COUNTRY_GEOJSON, REGION_LONLAT } from "../game/map";
import { REGION_BY_ID } from "../game/regions";
import { fmtCount } from "../game/format";
import { everInfected } from "../game/sim";
import { ROUTES, routeDuration, routeIntensity, routePoints, routeSpan, routeVertices } from "../game/traffic";
import { groupAwards } from "../game/awards";
import type { MapEcho } from "../game/echo";
import type { Bubble, FieldSample, RegionDef, RegionState } from "../game/types";

/**
 * The DNA mark on a collection bubble. It is the same double strand the HUD and the lab header draw,
 * cut down to two bezier strands and four rungs so it still reads as a helix at map-glyph size.
 * The amount sits beside it as text: an icon alone would not say how much a bubble is worth.
 */
function DnaMark() {
  return (
    <svg className="bubble-helix" viewBox="0 0 12 18" aria-hidden="true" focusable="false">
      <path d="M2.5 1.5c7 3.2 0 6.3 7 9.5s0 4.6-7 5.5" />
      <path d="M9.5 1.5c-7 3.2 0 6.3-7 9.5s0 4.6 7 5.5" />
      <path d="M3 4.5h6M3 7.5h6M3 11h6M3 14h6" />
    </svg>
  );
}
/**
 * A field sample's mark: a capped vial. It is deliberately not the helix — a sample and an award
 * both pay DNA, and two helix pills stacked under one country read as one award drawn twice.
 */
function SampleMark() {
  return (
    <svg className="sample-vial" viewBox="0 0 12 18" aria-hidden="true" focusable="false">
      <path d="M4.2 1.5h3.6" />
      <path d="M4.8 1.5v10.6a2.2 2.2 0 0 0 4.4 0V1.5" />
      <path d="M4.8 9.4h4.4" />
    </svg>
  );
}

/**
 * An award's contents: the helix and what it pays. Exported markup, so the suite can mount the exact
 * pair the plate draws instead of a second copy written for the test.
 */
export function AwardBody({ amount }: { amount: number }) {
  return (
    <>
      <DnaMark />
      <b className="bubble-amount">{`+${amount}`}</b>
    </>
  );
}

/** A field sample's contents: its vial and its amount. No brackets, no `DNA` — see `SampleMark`. */
export function SampleBody({ amount }: { amount: number }) {
  return (
    <>
      <SampleMark />
      <b className="bubble-amount">{`+${amount}`}</b>
    </>
  );
}

import { cameraTargetFor, focusZoomFor, mapHighlight } from "../mapFocus";
import { tooltipLines } from "../tooltipLines";
import { useReducedMotion } from "../useReducedMotion";

const WORLD_BOUNDS: [[number, number], [number, number]] = [
  [-179, -56],
  [179.5, 83.5],
];
const WORLD_CENTER: [number, number] = [0.25, 13.75];
const WORLD_ZOOM = 0.7;

/** The zoom at which the 512px world exactly fills `width`, less a hair.
 *
 *  A portrait phone is 360-430px wide and needs about -0.38 to show the whole world; the desk's
 *  0.65 floor clamped `fitBounds` there and cropped the Americas off the plate, leaving the
 *  origin label at x=-154px on a 393px screen. A desk still gets 0.65, so its framing is
 *  unchanged. */
const minZoomForWidth = (width: number) =>
  Math.min(0.65, Math.max(-1, Math.log2(Math.max(1, width) / 512) - 0.02));

/** The vertical letterbox that turns any plate into the 16:9 world chart it draws.
 *
 *  The padding is not decoration: MapLibre clamps the camera so the viewport never leaves the
 *  world box, which on a tall plate floors the zoom at the height where the world fills the plate
 *  and crops the longitude. Padding the viewport to a 16:9 band lifts that floor, so the whole
 *  world fits the width of a 393px phone (zoom -0.38) instead of being cropped at 0.96. */
const worldPlatePadding = (width: number, height: number) => {
  if (width <= 0 || height <= 0) return { top: 0, bottom: 0, left: 0, right: 0 };
  const plateH = Math.min(height, width / (16 / 9));
  const padY = Math.max(0, Math.round((height - plateH) / 2));
  return { top: padY, bottom: padY, left: 0, right: 0 };
};
/** How long the plate waits for a frame before it says the render is paused rather than loading. */
const MAP_STALL_MS = 2000;

/**
 * Walk the camera to a country. Both ways into a choice — a click on the plate and the setup's list —
 * go through this, so the two cannot frame the country differently. `focusZoomFor` picks the zoom:
 * MapLibre keeps the plate inside `maxBounds`, and at the pick zoom an edge country cannot be
 * centred, so the view has to narrow until it can be.
 */
function flyToRegion(map: MapLibreMap, region: string, reducedMotion: boolean) {
  const point = cameraTargetFor(region);
  if (!point) return;
  map.flyTo({
    center: point as LngLatLike,
    zoom: Math.max(
      focusZoomFor({
        lon: point[0],
        width: map.getContainer().clientWidth,
        west: WORLD_BOUNDS[0][0],
        east: WORLD_BOUNDS[1][0],
      }),
      map.getZoom(),
    ),
    duration: reducedMotion ? 0 : 850,
    essential: true,
  });
}

interface BorderProps {
  name: string;
  region: string;
}

type BorderCollection = FeatureCollection<LineString, BorderProps>;

/**
 * Country polygons carry antimeridian rings for Russia and Fiji. Drawing those
 * rings as one line in Mercator creates a bright seam across the entire plate.
 * Split each ring where it jumps the dateline; the borders stay complete while
 * the seam disappears.
 */
const BORDER_GEOJSON: BorderCollection = (() => {
  const lines: Array<Feature<LineString, BorderProps>> = [];
  for (const country of COUNTRY_GEOJSON.features) {
    const geometry = country.geometry;
    if (!geometry) continue;
    const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
    for (const polygon of polygons) {
      for (const ring of polygon) {
        let run: [number, number][] = [];
        const flush = () => {
          if (run.length > 1) {
            lines.push({
              type: "Feature",
              properties: {
                name: String(country.properties?.name ?? "Unknown"),
                region: String(country.properties?.region ?? ""),
              },
              geometry: { type: "LineString", coordinates: run },
            });
          }
          run = [];
        };
        for (let i = 1; i < ring.length; i++) {
          const a = ring[i - 1];
          const b = ring[i];
          if (Math.abs(b[0] - a[0]) > 180) {
            flush();
            run = [[b[0], b[1]]];
            continue;
          }
          if (!run.length) run.push([a[0], a[1]]);
          run.push([b[0], b[1]]);
        }
        flush();
      }
    }
  }
  return { type: "FeatureCollection", features: lines };
})();

const PLANET_STYLE: StyleSpecification = {
  version: 8,
  name: "pandemic-war-room",
  sources: {
    satellite: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 18,
      attribution: "Esri World Imagery",
    },
    bathymetry: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 13,
      attribution: "Esri Ocean Basemap",
    },
    relief: {
      type: "raster-dem",
      tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 15,
      encoding: "terrarium",
      attribution: "Mapzen Terrarium",
    },
    countries: {
      type: "geojson",
      data: COUNTRY_GEOJSON,
      promoteId: "key",
    },
    borderlines: {
      type: "geojson",
      data: BORDER_GEOJSON,
    },
    hubs: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    lanes: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    labs: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
    curelanes: {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    },
  },
  layers: [
    {
      id: "space",
      type: "background",
      paint: { "background-color": "#02060a" },
    },
    {
      id: "bathymetry",
      type: "raster",
      source: "bathymetry",
      paint: {
        "raster-opacity": 0.62,
        "raster-brightness-max": 0.72,
        "raster-saturation": -0.15,
        "raster-contrast": 0.18,
      },
    },
    {
      id: "satellite",
      type: "raster",
      source: "satellite",
      paint: {
        "raster-opacity": 0.9,
        "raster-brightness-max": 0.72,
        "raster-saturation": -0.15,
        "raster-contrast": 0.18,
        "raster-fade-duration": 0,
      },
    },
    {
      id: "hillshade",
      type: "hillshade",
      source: "relief",
      paint: {
        "hillshade-exaggeration": 0.42,
        "hillshade-shadow-color": "#02070b",
        "hillshade-highlight-color": "rgba(142, 176, 184, 0.32)",
        "hillshade-accent-color": "#0b2029",
      },
    },
    {
      id: "city-lights",
      type: "circle",
      source: "hubs",
      filter: [
        "all",
        ["==", ["get", "kind"], "core"],
        ["<", ["coalesce", ["get", "heat"], 0], 0.16],
      ],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 2.4, 3, 4, 6, 6.5],
        "circle-color": "#fcd34d",
        "circle-opacity": ["interpolate", ["linear"], ["get", "heat"], 0, 0.35, 0.1, 0.2, 0.16, 0],
        "circle-blur": 0.8,
      },
    },
    {
      id: "infection-heat",
      type: "heatmap",
      source: "hubs",
      filter: [">", ["coalesce", ["get", "heat"], 0], 0.0001],
      paint: {
        "heatmap-weight": [
          "+",
          0.4,
          ["*", 0.6, ["coalesce", ["get", "heat"], 0]],
        ],
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 1.2, 4, 2, 8, 2.8, 12, 3.4],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 18, 4, 32, 8, 52, 12, 76],
        "heatmap-color": [
          "interpolate",
          ["linear"],
          ["heatmap-density"],
          0,
          "rgba(0, 0, 0, 0)",
          0.08,
          "rgba(240, 176, 102, 0.16)",
          0.24,
          "rgba(230, 140, 74, 0.42)",
          0.44,
          "rgba(214, 104, 54, 0.62)",
          0.64,
          "rgba(186, 58, 42, 0.76)",
          0.84,
          "rgba(150, 25, 26, 0.86)",
          1,
          "rgba(255, 196, 128, 0.95)",
        ],
        "heatmap-opacity": 0.9,
      },
    },
    /* A wide crimson bed beneath the amber haze: the heatmap says where the outbreak is, this says
       how far its light reaches, so a saturated hub reads as a fire instead of a dot. */
    {
      id: "infection-ember",
      type: "circle",
      source: "hubs",
      filter: [">", ["coalesce", ["get", "heat"], 0], 0.04],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 18, 4, 42, 8, 78, 12, 112],
        "circle-color": "#b8302a",
        "circle-blur": 1,
        "circle-opacity": ["interpolate", ["linear"], ["get", "heat"], 0, 0.05, 0.4, 0.17, 1, 0.32],
      },
    },
    {
      id: "infection-glow",
      type: "circle",
      source: "hubs",
      filter: [">", ["coalesce", ["get", "heat"], 0], 0.01],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 12, 4, 28, 8, 54, 12, 82],
        // Amber where the outbreak is young, crimson where it is saturated, and a little hotter at
        // the core: the same ramp the heatmap uses, so the halo and the plate agree.
        "circle-color": [
          "interpolate",
          ["linear"],
          ["get", "heat"],
          0,
          "#f4b183",
          0.45,
          "#e08244",
          0.75,
          "#c8392e",
          1,
          "#a81f24",
        ],
        "circle-blur": 1,
        "circle-opacity": ["interpolate", ["linear"], ["get", "heat"], 0, 0.12, 0.3, 0.3, 1, 0.46],
      },
    },
    {
      id: "infection-cores",
      type: "circle",
      source: "hubs",
      filter: [">", ["coalesce", ["get", "heat"], 0], 0.015],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["get", "heat"], 0, 3, 1, 10],
        "circle-color": "rgba(239, 160, 96, 0.9)",
        "circle-blur": 0.5,
        "circle-opacity": ["interpolate", ["linear"], ["get", "heat"], 0, 0.5, 1, 0.9],
      },
    },
    {
      id: "countries-fill",
      type: "fill",
      source: "countries",
      paint: { "fill-color": "#0d141b", "fill-opacity": 0 },
    },
    {
      id: "borders",
      type: "line",
      source: "borderlines",
      layout: { "line-join": "round" },
      paint: {
        "line-color": "rgba(203, 213, 225, 0.22)",
        "line-width": 0.7,
      },
    },
    {
      id: "coast-glow",
      type: "line",
      source: "borderlines",
      layout: { "line-join": "round" },
      paint: {
        "line-color": "rgba(56, 189, 248, 0.2)",
        "line-width": 2.6,
        "line-opacity": 0.9,
        "line-blur": 2.2,
      },
    },
    {
      id: "borders-sealed",
      type: "line",
      source: "borderlines",
      filter: ["==", ["get", "region"], "__none__"],
      layout: { "line-join": "round" },
      paint: {
        "line-color": "#e08244",
        "line-width": 1.15,
        "line-opacity": 0.9,
      },
    },
    {
      id: "borders-hover",
      type: "line",
      source: "borderlines",
      filter: ["==", ["get", "region"], "__none__"],
      layout: { "line-join": "round" },
      paint: {
        "line-color": "#cbe7ff",
        "line-width": 1.05,
        "line-opacity": 0.78,
      },
    },
    {
      id: "borders-selected",
      type: "line",
      source: "borderlines",
      filter: ["==", ["get", "region"], "__none__"],
      layout: { "line-join": "round" },
      paint: {
        "line-color": "#8ee9ff",
        "line-width": 1.9,
        "line-opacity": 1,
      },
    },
    {
      id: "hub-open",
      type: "circle",
      source: "hubs",
      filter: [
        "all",
        ["==", ["get", "closed"], false],
        ["!=", ["get", "kind"], "core"],
      ],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 1.8, 4, 2.8, 8, 4],
        "circle-color": "#e7fbff",
        "circle-opacity": 0.78,
        "circle-stroke-color": "rgba(56, 189, 248, 0.7)",
        "circle-stroke-width": 0.55,
      },
    },
    {
      id: "hub-closed",
      type: "circle",
      source: "hubs",
      filter: ["all", ["==", ["get", "closed"], true], ["!=", ["get", "kind"], "core"]],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 1.8, 4, 2.8, 8, 4],
        "circle-color": "#ff5a4f",
        "circle-opacity": 0.92,
        "circle-stroke-color": "rgba(255, 180, 120, 0.65)",
        "circle-stroke-width": 0.55,
      },
    },
    {
      id: "lanes-glow",
      type: "line",
      source: "lanes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#6dc7df",
        "line-width": 3.2,
        "line-opacity": 0.11,
        "line-blur": 2,
      },
    },
    {
      id: "lanes",
      type: "line",
      source: "lanes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#a7e9f7",
        "line-width": 0.8,
        "line-opacity": 0.52,
        "line-dasharray": [2, 5],
      },
    },
    /* The cure race: a cold blue network laid over the orange outbreak. Both layers read
       only the `labs`/`curelanes` sources the component fills from live state, so an
       untouched run (cure 0) draws nothing at all. */
    {
      id: "cure-lanes",
      type: "line",
      source: "curelanes",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#38bdf8",
        "line-width": 0.7,
        "line-opacity": 0.26,
        "line-dasharray": [1.5, 4],
      },
    },
    {
      id: "cure-lab-halo",
      type: "circle",
      source: "labs",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 20, 4, 34, 8, 58],
        "circle-color": "#0ea5e9",
        "circle-blur": 1,
        "circle-opacity": ["get", "alpha"],
      },
    },
    {
      id: "cure-lab-core",
      type: "circle",
      source: "labs",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 2, 4, 3.2, 8, 4.6],
        "circle-color": "#38bdf8",
        "circle-stroke-color": "rgba(224, 246, 255, 0.9)",
        "circle-stroke-width": 0.6,
        "circle-opacity": ["min", 1, ["*", ["get", "alpha"], 2.2]],
      },
    },
    {
      id: "regions-hit",
      type: "fill",
      source: "countries",
      paint: { "fill-color": "#000000", "fill-opacity": 0 },
    },
  ],
  projection: { type: "mercator" },
};

type HubKind = "core" | "plane" | "ship";

interface HubProps {
  region: string;
  kind: HubKind;
  weight: number;
  heat?: number;
  closed?: boolean;
}

type HubCollection = FeatureCollection<Point, HubProps>;

interface LaneProps {
  a: string;
  b: string;
  kind: "plane" | "ship";
  route: string;
}

type LaneCollection = FeatureCollection<LineString, LaneProps>;

interface Lane {
  route: (typeof ROUTES)[number];
  a: string | null;
  b: string | null;
  start: [number, number];
  end: [number, number];
  points: [number, number][];
  duration: number;
  intensity: number;
  span: number;
  /** Where in the lap this lane starts, 0-1. */
  phase: number;
  /** 0.65x-1.35x: its own clock against the route's nominal duration. */
  pace: number;
  /** The lane's own arc, bowed away from its neighbours' path. */
  path: [number, number][];
}

/**
 * A stable 0-1 hash of an id. The map has to look alive without `Math.random`: the same
 * link must replay the same animation, so every wobble below is derived from the id.
 */
function seedOf(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100003) / 100003;
}

/** 0.65x-1.35x: no two routes keep the same pace, so their blips drift apart for good. */
function lanePace(key: string): number {
  return 0.65 + seedOf(`${key}:pace`) * 0.7;
}

/** Up to ±1.6° of extra bow, so two aircraft on one corridor fly different arcs. */
function bowedPath(points: [number, number][], bend: number): [number, number][] {
  if (!bend || points.length < 3) return points;
  return points.map(([lon, lat], i) => {
    const t = i / (points.length - 1);
    return [lon, lat + Math.sin(Math.PI * t) * bend];
  });
}

/** One mark's own breathing: a period and a negative delay that starts it mid-cycle. */
function pulseTiming(key: string, base: number, spread: number) {
  const period = base + seedOf(`${key}:period`) * spread;
  return { period, delay: -seedOf(`${key}:phase`) * period };
}

function wrappedLonDelta(from: number, to: number) {
  return ((to - from + 540) % 360) - 180;
}

/** The region a lane lands in: the nearest centroid in longitude/latitude. */
function nearestRegionTo(lonLat: [number, number]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const [id, c] of Object.entries(REGION_LONLAT)) {
    const dLon = wrappedLonDelta(c[0], lonLat[0]) * Math.cos((c[1] * Math.PI) / 180);
    const d = dLon * dLon + (c[1] - lonLat[1]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

const LANES: Lane[] = ROUTES.map((route) => {
  const vertices = routeVertices(route);
  const start = vertices[0];
  const end = vertices[vertices.length - 1];
  const points = routePoints(route);
  return {
    route,
    a: nearestRegionTo(start),
    b: nearestRegionTo(end),
    start,
    end,
    points,
    duration: routeDuration(route),
    intensity: routeIntensity(route),
    span: routeSpan(route),
    phase: seedOf(route.id),
    pace: lanePace(route.id),
    path: bowedPath(points, (seedOf(`${route.id}:bow`) - 0.5) * 3.2),
  };
});

const REGION_HUBS: HubCollection = (() => {
  const features: Array<Feature<Point, HubProps>> = [];
  const seen = new Set<string>();
  const add = (region: string, lonLat: [number, number], kind: HubKind, weight: number) => {
    const key = `${region}:${kind}:${lonLat[0].toFixed(1)}:${lonLat[1].toFixed(1)}`;
    if (seen.has(key)) return;
    seen.add(key);
    features.push({
      type: "Feature",
      properties: { region, kind, weight },
      geometry: { type: "Point", coordinates: lonLat },
    });
  };
  for (const [id, lonLat] of Object.entries(REGION_LONLAT)) add(id, lonLat, "core", 1);
  for (const lane of LANES) {
    if (lane.a) add(lane.a, lane.start, lane.route.kind, lane.route.kind === "ship" ? 0.95 : 0.8);
    if (lane.b) add(lane.b, lane.end, lane.route.kind, lane.route.kind === "ship" ? 0.95 : 0.8);
  }
  return { type: "FeatureCollection", features };
})();

function heatFor(def: RegionDef, rs: RegionState | undefined): number {
  if (!rs) return 0;
  const ever = everInfected(rs);
  if (ever <= 0) return 0;
  return Math.pow(Math.min(1, ever / def.pop), 0.34);
}

function hubData(states: Record<string, RegionState> | null): HubCollection {
  return {
    type: "FeatureCollection",
    features: REGION_HUBS.features.map((f) => ({
      ...f,
      properties: {
        ...f.properties,
        heat: states ? heatFor(REGION_BY_ID[f.properties.region], states[f.properties.region]) : 0,
        closed: Boolean(states?.[f.properties.region]?.bordersClosed),
      },
    })),
  };
}

interface LabProps {
  region: string;
  strength: number;
  alpha: number;
}

type LabCollection = FeatureCollection<Point, LabProps>;

interface LabSite {
  id: string;
  point: [number, number];
  strength: number;
}

interface LabFlight {
  id: string;
  a: LabSite;
  b: LabSite;
  points: [number, number][];
  duration: number;
  /** Its own start in the lap and its own pace, so the corridor never moves in step. */
  phase: number;
  pace: number;
}

/** A region that has lost almost everyone can neither staff a lab nor receive a flight. */
function collapsedRegion(def: RegionDef, rs: RegionState | undefined): boolean {
  if (!rs) return false;
  const lost = (rs.dead + rs.infected) / def.pop;
  const alive = def.pop - rs.dead - rs.infected - rs.immune;
  return lost >= 0.82 || alive < def.pop * 0.12;
}

/**
 * The science nodes of the cure race. A region hosts a hub once the programme is running
 * (`cure > 0`), it still has people to work with, its healthcare system is strong enough to
 * matter, and its own outbreak is what makes the world fund it — the same fields
 * `priorityFactor` reads (`wealth`, population, the region's case load), never a new one.
 * The strongest few are drawn; the rest of the world stays dark.
 */
function cureLabs(
  states: Record<string, RegionState> | null,
  cure: number,
  capacity: number,
): LabSite[] {
  if (!states || cure <= 0) return [];
  const funded = Math.min(1, Math.max(0, capacity) / 100);
  const sites: LabSite[] = [];
  for (const [id, point] of Object.entries(REGION_LONLAT)) {
    const def = REGION_BY_ID[id];
    const rs = states[id];
    if (!def || !rs || collapsedRegion(def, rs)) continue;
    const heat = heatFor(def, rs);
    // No science base, or nothing to research yet: no hub either way.
    if (def.wealth < 0.55 || heat <= 0.02) continue;
    const strength = Math.min(1, def.wealth * (0.45 + 0.55 * heat) * (0.55 + 0.45 * funded));
    if (strength < 0.36) continue;
    sites.push({ id, point, strength });
  }
  sites.sort((a, b) => b.strength - a.strength || a.id.localeCompare(b.id));
  return sites.slice(0, 7);
}

/** A gentle arc between two hubs, sampled densely enough for the blips to ride. */
function labArc(a: [number, number], b: [number, number], bow = 1): [number, number][] {
  const dLon = wrappedLonDelta(a[0], b[0]);
  const dLat = b[1] - a[1];
  const lift = Math.min(9, Math.hypot(dLon * Math.cos((a[1] * Math.PI) / 180), dLat) * 0.14 * bow);
  const points: [number, number][] = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    points.push([
      ((a[0] + dLon * t + 540) % 360) - 180,
      a[1] + dLat * t + Math.sin(Math.PI * t) * lift,
    ]);
  }
  return points;
}

/**
 * WHO flights tour the active hubs in longitude order, so the corridor reads as one
 * research circuit rather than a star of chords. They ignore ordinary border closures:
 * a sealed country still takes vaccine flights; only a collapsed one drops out (it is not
 * a lab site any more).
 */
function labFlights(sites: LabSite[]): LabFlight[] {
  if (sites.length < 2) return [];
  const ring = [...sites].sort((a, b) => a.point[0] - b.point[0]);
  const flights: LabFlight[] = [];
  for (let i = 0; i < ring.length && flights.length < 5; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    if (a.id === b.id) continue;
    const id = `${a.id}-${b.id}`;
    const points = labArc(a.point, b.point, 0.6 + seedOf(`${id}:bow`) * 0.9);
    const span = Math.abs(wrappedLonDelta(a.point[0], b.point[0]));
    flights.push({
      id,
      a,
      b,
      points,
      duration: 26 + span * 0.85,
      phase: seedOf(id),
      pace: lanePace(id),
    });
  }
  return flights;
}

function labData(sites: LabSite[], cure: number): LabCollection {
  const progress = Math.min(1, Math.max(0, cure) / 100);
  return {
    type: "FeatureCollection",
    features: sites.map((site) => ({
      type: "Feature" as const,
      properties: {
        region: site.id,
        strength: site.strength,
        // The programme's own progress, not the outbreak's: an early race is a hint of blue,
        // a late one is unmistakable against the orange.
        alpha: Math.min(0.64, (0.2 + 0.46 * progress) * (0.55 + 0.45 * site.strength)),
      },
      geometry: { type: "Point" as const, coordinates: site.point },
    })),
  };
}

/** Split a route at the ±180° seam so Mercator never draws a chord across the world. */
function splitAtAntimeridian(points: [number, number][]): [number, number][][] {
  const segments: [number, number][][] = [];
  let run: [number, number][] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (Math.abs(b[0] - a[0]) > 180) {
      const crossing = a[0] > 0 ? 180 : -180;
      const unwrappedB = a[0] > 0 ? b[0] + 360 : b[0] - 360;
      const t = Math.max(0, Math.min(1, (crossing - a[0]) / (unwrappedB - a[0])));
      const crossingLat = a[1] + (b[1] - a[1]) * t;
      run.push([crossing, crossingLat]);
      if (run.length > 1) segments.push(run);
      run = [[-crossing, crossingLat], [b[0], b[1]]];
      continue;
    }
    if (!run.length) run.push([a[0], a[1]]);
    run.push([b[0], b[1]]);
  }
  if (run.length > 1) segments.push(run);
  return segments;
}

function laneData(lanes: Lane[]): LaneCollection {
  return {
    type: "FeatureCollection",
    features: lanes.flatMap((lane) => {
      if (!lane.a || !lane.b) return [];
      return splitAtAntimeridian(lane.points).map((coordinates) => ({
        type: "Feature" as const,
        properties: {
          a: lane.a!, // the guard above narrows this for the current lane
          b: lane.b!,
          kind: lane.route.kind,
          route: lane.route.id,
        },
        geometry: { type: "LineString" as const, coordinates },
      }));
    }),
  };
}

function pointAlong(points: [number, number][], t: number): [number, number] {
  if (!points.length) return [0, 0];
  if (points.length === 1) return points[0];
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = wrappedLonDelta(points[i - 1][0], points[i][0]) * Math.cos((points[i - 1][1] * Math.PI) / 180);
    const dy = points[i][1] - points[i - 1][1];
    const d = Math.hypot(dx, dy);
    lengths.push(d);
    total += d;
  }
  let target = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < lengths.length; i++) {
    if (target <= lengths[i]) {
      const u = lengths[i] === 0 ? 0 : target / lengths[i];
      const lon = points[i][0] + wrappedLonDelta(points[i][0], points[i + 1][0]) * u;
      return [
        ((lon + 540) % 360) - 180,
        points[i][1] + (points[i + 1][1] - points[i][1]) * u,
      ];
    }
    target -= lengths[i];
  }
  return points[points.length - 1];
}

function regionLabel(def: RegionDef, rs: RegionState | undefined, mode: "setup" | "game"): string {
  if (mode === "setup") return `${def.name}: ${fmtCount(def.pop)} people, ${def.climate} ${def.humidity}`;
  const alert = rs ? `alert ${Math.round(rs.alert)}%` : "alert unknown";
  const social = rs
    ? [
        rs.riotActive ? "riots" : "",
        rs.smugglingActive ? "smuggling" : "",
        (rs.dormantReservoir ?? 0) > 20 && rs.infected < 1 ? "dormant cases" : "",
      ].filter(Boolean)
    : [];
  const marks = social.length ? `, ${social.join(", ")}` : "";
  if (!rs || everInfected(rs) <= 0) return `${def.name}: no cases, ${alert}${marks}`;
  const sealed = rs.bordersClosed ? ", borders sealed" : "";
  return `${def.name}: ${fmtCount(rs.infected)} infected, ${fmtCount(rs.dead)} dead, ${alert}${sealed}${marks}`;
}

function nearestRegion(from: string, key: string): string | null {
  const origin = REGION_LONLAT[from];
  if (!origin) return null;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  if (!horizontal && key !== "ArrowUp" && key !== "ArrowDown") return null;

  let best: string | null = null;
  let bestScore = Infinity;
  for (const [id, point] of Object.entries(REGION_LONLAT)) {
    if (id === from) continue;
    const dx = wrappedLonDelta(origin[0], point[0]) * Math.cos((origin[1] * Math.PI) / 180);
    const dy = point[1] - origin[1];
    const forward = horizontal ? (key === "ArrowRight" ? dx : -dx) : key === "ArrowDown" ? dy : -dy;
    const sideways = horizontal ? Math.abs(dy) : Math.abs(dx);
    if (forward < 0.35 || forward <= sideways) continue;
    const score = forward + sideways * 2;
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

interface Props {
  states: Record<string, RegionState> | null;
  selected: string | null;
  origin?: string | null;
  mode: "setup" | "game";
  bubbles?: Bubble[];
  /** Unharvested field samples, drawn as vial badges under their region. */
  fieldSamples?: FieldSample[];
  onSample?: (id: string) => void;
  /** The last order the player gave, drawn once as a ripple and a readout. */
  echo?: MapEcho | null;
  travel?: number;
  titan?: unknown;
  day?: number;
  /** Global cure progress, 0-100. Zero keeps the research layer dark. */
  cure?: number;
  /** The world's built research capacity, 0-100; a collapsed programme thins the lab net. */
  researchCapacity?: number;
  /**
   * The country the setup's list is pointing at. It rings as if the pointer were on it, and a change
   * walks the camera there — the feedback a click on that country gives, without a pointer.
   */
  preview?: string | null;
  onSelect: (id: string) => void;
  onBubble?: (id: number) => void;
}

export function MapView({
  states,
  selected,
  origin,
  mode,
  bubbles,
  fieldSamples,
  onSample,
  echo,
  travel,
  day,
  cure,
  researchCapacity,
  preview,
  onSelect,
  onBubble,
}: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const [roving, setRoving] = useState<string>(Object.keys(REGION_BY_ID)[0]);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  // A hidden document is never painted, so it never receives an animation frame. The plate is
  // built only once the tab is looked at (`MAP_STALL_MS` covers the tab that is visible and still
  // not painting), and `mapStalled` is what the plate says while it waits.
  const [tabVisible, setTabVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState !== "hidden",
  );
  // What the plate *says* follows the tab's visibility as it is now, not as it was at mount: a tab
  // the player is looking at must never be told to focus itself. `tabVisible` above stays a one-way
  // latch on purpose — building is a one-time decision, this note is not.
  const [tabHidden, setTabHidden] = useState(
    () => typeof document !== "undefined" && document.visibilityState === "hidden",
  );
  const [mapStalled, setMapStalled] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [, setViewTick] = useState(0);
  const reducedMotion = useReducedMotion();
  const mapHostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const flowRef = useRef<HTMLCanvasElement | null>(null);
  const ambientRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const labRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const hitRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onBubbleRef = useRef(onBubble);
  onBubbleRef.current = onBubble;
  const onSampleRef = useRef(onSample);
  onSampleRef.current = onSample;
  // A fixture-provided origin is not a camera request: the first view must stay
  // at the whole-world plate. Only a region picked from this map asks for a fly-to.
  const focusOnSelectRef = useRef(false);
  // The last country the setup list walked the camera to, so a re-render does not re-fly there.
  const appliedPreviewRef = useRef<string | null>(null);
  const chooseRegion = (id: string) => {
    focusOnSelectRef.current = true;
    onSelectRef.current(id);
  };

  // Nothing in a hidden tab is painted, so nothing there gets an animation frame — and MapLibre
  // defers `style.load` to one (`browser.frameAsync`), which parks a map built in the background on
  // a frame that never comes: no style, no `mapReady`, and no error of its own to report. Carry the
  // tab's visibility into the build instead of constructing into that silence.
  useEffect(() => {
    const onVisibility = () => {
      const hidden = document.visibilityState === "hidden";
      setTabHidden(hidden);
      if (!hidden) setTabVisible(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  // MapLibre is loaded only in the browser: the SSR UI harness renders this component,
  // and importing WebGL at module scope would take the harness down with it.
  useEffect(() => {
    const host = mapHostRef.current;
    if (!host || !tabVisible) return;
    let disposed = false;
    let map: MapLibreMap | null = null;

    void import("maplibre-gl")
      .then((mod) => {
        if (disposed) return;
        if (import.meta.env.DEV) mod.setWorkerUrl(new URL(maplibreWorkerUrl, window.location.href).href);
        map = new mod.Map({
          container: host,
          style: PLANET_STYLE,
          center: WORLD_CENTER,
          zoom: WORLD_ZOOM,
          minZoom: minZoomForWidth(host.clientWidth),
          maxZoom: 8,
          maxBounds: WORLD_BOUNDS,
          pitch: 0,
          bearing: 0,
          maxPitch: 0,
          dragRotate: false,
          pitchWithRotate: false,
          renderWorldCopies: false,
          attributionControl: false,
        });
        mapRef.current = map;
        let fitted = false;
        const fitWorld = () => {
          if (disposed || !map || fitted) return;
          fitted = true;
          map.resize();
          // MapLibre v6.20 only knows mercator, globe, vertical-perspective and CRS names
          // registered with addProjection: there is no equirectangular or naturalEarth type,
          // and the satellite tiles under the vectors are mercator, so warping the world in
          // software would tear the imagery off the borders it belongs to. The framing is
          // therefore the one the brief allows instead: the inhabited box
          // [[-179,-56],[179.5,83.5]] fitted into a 16:9 window and letterboxed with even
          // margins, so the plate is a widescreen world chart rather than a tall one that
          // pushes Greenland into the ceiling.
          const width = map.getContainer().clientWidth;
          const height = map.getContainer().clientHeight;
          // The padding is what makes the letterbox real: without it MapLibre floors the camera at
          // the zoom where the world fills the plate's height, which crops the longitude.
          map.setPadding(worldPlatePadding(width, height));
          map.fitBounds(WORLD_BOUNDS, {
            maxZoom: 1.8,
            duration: 0,
          });
        };
        const ready = () => {
          if (disposed || !map) return;
          fitWorld();
          setMapReady(true);
        };
        // `style.load` is enough for the overlays to mount; `load` waits for every
        // source and can lag behind a slow external tile or worker in production.
        map.on("style.load", ready);
        map.on("load", ready);
        map.on("error", (event) => {
          // A missing tile or DEM is not fatal: the rest of the flat map keeps rendering.
          if (event?.error) console.warn("MapLibre:", event.error.message);
        });
      })
      .catch((error: unknown) => {
        if (!disposed) setMapError(error instanceof Error ? error.message : "WebGL map unavailable");
      });

    const observer = new ResizeObserver(() => {
      const rect = host.getBoundingClientRect();
      setContainerSize({ width: rect.width, height: rect.height });
      const live = mapRef.current;
      if (live) {
        // A rotation or a window resize changes both the letterbox and the zoom floor the fit was
        // allowed: the plate has to keep them, or the world jumps out of frame.
        live.setPadding(worldPlatePadding(rect.width, rect.height));
        live.setMinZoom(minZoomForWidth(rect.width));
        live.resize();
      }
    });
    observer.observe(host);

    return () => {
      disposed = true;
      observer.disconnect();
      map?.remove();
      mapRef.current = null;
      // A rebuilt plate comes back at the world view, so the list's country may fly again.
      appliedPreviewRef.current = null;
      setMapReady(false);
    };
  }, [tabVisible]);

  // A visible tab can still fail to paint: a webview with paused compositing or a stalled WebGL
  // context leaves `style.load` waiting with no error of its own, and an empty plate that never
  // explains itself is what reads as "the game will not start". Say it once, calmly, and take the
  // note back the moment the map does arrive.
  useEffect(() => {
    if (mapReady || mapError) {
      setMapStalled(false);
      return;
    }
    const timer = setTimeout(() => setMapStalled(true), MAP_STALL_MS);
    return () => clearTimeout(timer);
  }, [mapReady, mapError]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;

    const onHover = (event: { point: { x: number; y: number } }) => {
      const features = map.queryRenderedFeatures([event.point.x, event.point.y], { layers: ["regions-hit"] });
      const region = features.find((f) => typeof f.properties?.region === "string")?.properties?.region;
      const id = typeof region === "string" && REGION_BY_ID[region] ? region : null;
      setHover(id);
      map.getCanvas().style.cursor = id ? "pointer" : "";
    };
    const onClick = (event: { point: { x: number; y: number } }) => {
      const features = map.queryRenderedFeatures([event.point.x, event.point.y], { layers: ["regions-hit"] });
      const region = features.find((f) => typeof f.properties?.region === "string")?.properties?.region;
      if (typeof region === "string" && REGION_BY_ID[region]) chooseRegion(region);
    };
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        setViewTick((tick) => tick + 1);
      });
    };

    // Leaving the plate hands the ring back to whatever else is pointing at a country (the setup
    // list); a pointer that has walked off the canvas is no longer hovering anything.
    const onLeave = () => {
      setHover(null);
      map.getCanvas().style.cursor = "";
    };

    map.on("mousemove", onHover);
    map.on("mouseout", onLeave);
    map.on("click", onClick);
    map.on("move", schedule);
    map.on("zoom", schedule);
    map.on("rotate", schedule);
    map.on("pitch", schedule);
    map.on("resize", schedule);
    schedule();

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      map.off("mousemove", onHover);
      map.off("mouseout", onLeave);
      map.off("click", onClick);
      map.off("move", schedule);
      map.off("zoom", schedule);
      map.off("rotate", schedule);
      map.off("pitch", schedule);
      map.off("resize", schedule);
      map.getCanvas().style.cursor = "";
    };
  }, [mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    (map.getSource("hubs") as GeoJSONSource | undefined)?.setData(hubData(states));
  }, [states, day, mode, mapReady]);

  const focusRegion = mode === "game" ? (selected ?? hover) : null;
  // One ring for both ways into the same choice: the country under the pointer, or the one the
  // setup list is on while the pointer is elsewhere. `mapHighlight` owns that precedence.
  const litRegion = mapHighlight({ selected, hover, preview: preview ?? null });
  const openLanes = useMemo(
    () =>
      LANES.filter(
        (lane) =>
          lane.a &&
          lane.b &&
          !states?.[lane.a]?.bordersClosed &&
          !states?.[lane.b]?.bordersClosed,
      ),
    [states, day],
  );
  // Which lanes carry traffic right now. A route's draw is its own size and holiday, the
  // day's rotation and how many people are still alive at both ends; closed borders have
  // already taken theirs out of `openLanes`. That is what lets the traffic picture change
  // over a run instead of replaying one fixed set of eight.
  const ambientLanes = useMemo(() => {
    const aliveShare = (id: string | null) => {
      if (!id) return 0;
      const def = REGION_BY_ID[id];
      const rs = states?.[id];
      if (!def || !rs) return 1;
      return Math.max(0, Math.min(1, (def.pop - rs.dead - rs.infected - rs.immune) / def.pop));
    };
    const rotation = (day ?? 0) * 0.41;
    const demand = (lane: Lane) =>
      lane.span *
      lane.intensity *
      (0.5 + 0.5 * Math.sin(rotation + seedOf(lane.route.id) * Math.PI * 2)) *
      (0.45 + 0.275 * (aliveShare(lane.a) + aliveShare(lane.b)));
    const busiest = (kind: "plane" | "ship", take: number) =>
      openLanes
        .filter((lane) => lane.route.kind === kind)
        .sort((a, b) => demand(b) - demand(a) || a.route.id.localeCompare(b.route.id))
        .slice(0, take);
    return [...busiest("plane", 8), ...busiest("ship", 4)];
  }, [openLanes, states, day]);
  const focusLanes = focusRegion
    ? openLanes.filter((lane) => lane.a === focusRegion || lane.b === focusRegion)
    : [];

  // The cure programme's map layer: active science hubs and the flights between them.
  // It is derived from the same state the simulation already exposes, so it can only ever
  // show what the run is actually doing.
  const labs = useMemo(
    () => cureLabs(states, cure ?? 0, researchCapacity ?? 0),
    [states, cure, researchCapacity, day],
  );
  const labFlightRoutes = useMemo(() => labFlights(labs), [labs]);
  const cureStrength = Math.min(1, Math.max(0, cure ?? 0) / 100);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    (map.getSource("lanes") as GeoJSONSource | undefined)?.setData(laneData(focusLanes));
  }, [focusLanes, mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    (map.getSource("labs") as GeoJSONSource | undefined)?.setData(labData(labs, cure ?? 0));
    (map.getSource("curelanes") as GeoJSONSource | undefined)?.setData({
      type: "FeatureCollection",
      features: labFlightRoutes.flatMap((flight) =>
        splitAtAntimeridian(flight.points).map((coordinates) => ({
          type: "Feature" as const,
          properties: { route: flight.id },
          geometry: { type: "LineString" as const, coordinates },
        })),
      ),
    });
  }, [labs, labFlightRoutes, cure, mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    const selectedFilter = selected
      ? (["==", ["get", "region"], selected] as const)
      : (["==", ["get", "region"], "__none__"] as const);
    const hoverFilter = litRegion
      ? (["==", ["get", "region"], litRegion] as const)
      : (["==", ["get", "region"], "__none__"] as const);
    const sealed = states
      ? Object.keys(states).filter((id) => states[id]?.bordersClosed)
      : [];
    const sealedFilter = sealed.length
      ? (["in", ["get", "region"], ["literal", sealed]] as const)
      : (["==", ["get", "region"], "__none__"] as const);
    map.setFilter("borders-selected", selectedFilter as never);
    map.setFilter("borders-hover", hoverFilter as never);
    map.setFilter("borders-sealed", sealedFilter as never);
  }, [selected, litRegion, states, day, mapReady]);

  // Selecting a region is also the camera's cue: move the flat map over it
  // without throwing away the user's current zoom. Only a map selection
  // requests this; an origin supplied by a fixture stays at the world view.
  useEffect(() => {
    if (!mapReady || !selected) {
      focusOnSelectRef.current = false;
      return;
    }
    if (!focusOnSelectRef.current) return;
    focusOnSelectRef.current = false;
    const map = mapRef.current;
    if (!map) return;
    flyToRegion(map, selected, reducedMotion);
  }, [selected, mapReady, reducedMotion]);

  // The setup list is a camera cue too: browsing the country list walks the plate to each country,
  // the same motion a click on that country gives. It waits for the map to exist, so a pick made
  // while the globe is still coming up is honoured the moment it arrives.
  useEffect(() => {
    if (!mapReady) return;
    const next = preview ?? null;
    if (next === appliedPreviewRef.current) return;
    appliedPreviewRef.current = next;
    if (!next) return;
    const map = mapRef.current;
    if (!map) return;
    flyToRegion(map, next, reducedMotion);
  }, [preview, mapReady, reducedMotion]);

  // Ambient traffic: twelve quiet blips moving along open air/sea lanes. A lane whose
  // endpoint closes its border drops out of openLanes, so its blip disappears at once.
  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    let raf = 0;
    const draw = (now: number) => {
      const width = map.getContainer().clientWidth;
      const height = map.getContainer().clientHeight;
      for (let i = 0; i < ambientLanes.length; i++) {
        const lane = ambientLanes[i];
        const el = ambientRefs.current[lane.route.id];
        if (!el) continue;
        const cycle =
          (lane.route.kind === "plane" ? lane.duration * 1.8 : lane.duration * 1.05) / lane.pace;
        // Its own phase and pace: two lanes only coincide by coincidence, and a paused
        // plate still spreads them along their routes instead of stacking them mid-way.
        const progress = reducedMotion
          ? lane.phase
          : ((now / 1000 + lane.phase * cycle) % cycle) / cycle;
        const [lon, lat] = pointAlong(lane.path, progress);
        const p = map.project([lon, lat]);
        const visible = p.x > -12 && p.x < width + 12 && p.y > -12 && p.y < height + 12;
        el.style.display = visible ? "block" : "none";
        el.style.left = `${p.x}px`;
        el.style.top = `${p.y}px`;
        el.style.opacity = String(0.34 + Math.min(0.24, lane.intensity * 0.24));
      }
      if (!reducedMotion) raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [ambientLanes, mapReady, reducedMotion]);

  // WHO research flights: the same blip mechanism as the passenger traffic, on the cure's own
  // corridors. They run slowly and always at full strength, which is what separates a vaccine
  // flight from a merely busy airway.
  useEffect(() => {
    if (!mapReady) return;
    const map = mapRef.current;
    if (!map) return;
    let raf = 0;
    const draw = (now: number) => {
      const width = map.getContainer().clientWidth;
      const height = map.getContainer().clientHeight;
      for (let i = 0; i < labFlightRoutes.length; i++) {
        const flight = labFlightRoutes[i];
        const el = labRefs.current[flight.id];
        if (!el) continue;
        const cycle = flight.duration / flight.pace;
        const progress = reducedMotion
          ? flight.phase
          : ((now / 1000 + flight.phase * cycle) % cycle) / cycle;
        const [lon, lat] = pointAlong(flight.points, progress);
        const p = map.project([lon, lat]);
        const visible = p.x > -12 && p.x < width + 12 && p.y > -12 && p.y < height + 12;
        el.style.display = visible ? "block" : "none";
        el.style.left = `${p.x}px`;
        el.style.top = `${p.y}px`;
      }
      if (!reducedMotion) raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, [labFlightRoutes, mapReady, reducedMotion]);

  // A light canvas weather sheet over the WebGL map. It is deliberately not a
  // simulation: wind crosses the whole disc and currents run as broad ocean strokes.
  useEffect(() => {
    const canvas = flowRef.current;
    const host = mapHostRef.current;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let width = host.clientWidth;
    let height = host.clientHeight;
    const resize = () => {
      width = host.clientWidth;
      height = host.clientHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    const seeded = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
      return x - Math.floor(x);
    };
    const make = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        x: seeded(i * 3 + 1) * width,
        y: seeded(i * 3 + 2) * height,
        phase: seeded(i * 3 + 3) * Math.PI * 2,
        speed: 8 + seeded(i * 3 + 4) * 16,
      }));
    const wind = make(130);
    const currents = make(76);
    const wrap = (p: { x: number; y: number }) => {
      if (p.x < -24) p.x = width + 24;
      else if (p.x > width + 24) p.x = -24;
      if (p.y < -18) p.y = height + 18;
      else if (p.y > height + 18) p.y = -18;
    };
    const draw = (dt: number, animate: boolean) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";
      ctx.globalCompositeOperation = "screen";

      ctx.strokeStyle = "rgba(102, 166, 207, 0.55)";
      ctx.lineWidth = 0.9;
      for (const p of currents) {
        const angle = Math.sin(p.x * 0.0045 + p.y * 0.008 + p.phase) * 0.5 + 0.1;
        const vx = Math.cos(angle) * p.speed * 0.68;
        const vy = Math.sin(angle) * p.speed * 0.44;
        if (animate) {
          p.x += vx * dt;
          p.y += vy * dt;
          wrap(p);
        }
        ctx.beginPath();
        ctx.moveTo(p.x - vx * 3.1, p.y - vy * 3.1);
        ctx.lineTo(p.x + vx * 1.15, p.y + vy * 1.15);
        ctx.stroke();
      }

      ctx.strokeStyle = "rgba(214, 236, 248, 0.6)";
      ctx.lineWidth = 0.55;
      for (const p of wind) {
        const angle =
          Math.sin(p.x * 0.012 + p.y * 0.0065 + p.phase) * 1.05 +
          Math.cos(p.x * 0.0035 - p.y * 0.011) * 0.36;
        const vx = Math.cos(angle) * p.speed;
        const vy = Math.sin(angle) * p.speed * 0.62;
        if (animate) {
          p.x += vx * dt;
          p.y += vy * dt;
          wrap(p);
        }
        ctx.beginPath();
        ctx.moveTo(p.x - vx * 2.2, p.y - vy * 2.2);
        ctx.lineTo(p.x + vx * 1.35, p.y + vy * 1.35);
        ctx.stroke();
      }
    };

    if (reducedMotion) {
      draw(0, false);
      return () => observer.disconnect();
    }
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      draw(dt, true);
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(raf);
    };
  }, [reducedMotion]);

  const project = (lonLat: [number, number]): { x: number; y: number } | null => {
    const map = mapRef.current;
    if (!map) return null;
    try {
      const p = map.project(lonLat as LngLatLike);
      return { x: p.x, y: p.y };
    } catch {
      return null;
    }
  };

  const tipDef = hover ? REGION_BY_ID[hover] : null;
  const tipPoint = hover ? REGION_LONLAT[hover] : null;
  const tipState = hover && states ? states[hover] : null;
  const compact = containerSize.width > 0 && containerSize.width < 620;
  const tipParts = (() => {
    if (!tipDef) return [] as string[];
    if (mode === "setup") return [`${fmtCount(tipDef.pop)} people`, `${tipDef.climate} ${tipDef.humidity}`];
    const alert = tipState ? `alert ${Math.round(tipState.alert)}%` : "alert unknown";
    if (!tipState || everInfected(tipState) <= 0) {
      const parts = ["No cases", alert];
      if (travel !== undefined && travel < 0.999) parts.push(`seeding ${Math.round(travel * 100)}%`);
      return parts;
    }
    return [`${fmtCount(tipState.infected)} infected`, `${fmtCount(tipState.dead)} dead`, alert];
  })();
  const shownLines = tooltipLines(tipParts, compact);
  const tip = tipPoint ? project(tipPoint) : null;

  const zoom = mapRef.current?.getZoom() ?? 0;
  // A flat map has no far hemisphere: once the reader has zoomed past the
  // world overview, every region can carry its label. At the overview only the
  // active places are named, so the plate stays readable.
  // Hovered regions already display their name inside `.map-tip`, so we do not add
  // a second pill for hover alone — that avoids duplicate names and keeps standalone
  // DNA bubbles anchored under the pointer instead of jumping sideways on hover.
  const labelIds = Object.keys(REGION_LONLAT).filter(
    (id) => id === selected || id === preview || id === origin || zoom >= 1.65,
  );
  // One badge per country: awards spawn per region per day and live for two or three days, so a
  // country routinely holds two at once. Keyed by region, the newest used to hide the older one
  // until it expired — visible as one pill and one collectable award where there were two.
  const awards = groupAwards(bubbles ?? []);
  const awardByRegion = new Map(awards.map((group) => [group.regionId, group]));
  const standaloneAwards = awards.filter((group) => !labelIds.includes(group.regionId));
  const tipHasAward = Boolean(tipDef && awardByRegion.has(tipDef.id));
  const tipHasSample = Boolean(tipDef && (fieldSamples ?? []).some((s) => s.iso === tipDef.id));
  const tipBelow = Boolean(tip && tip.y < 88);
  const hotspots =
    mode === "game" && states
      ? Object.entries(REGION_LONLAT).flatMap(([id, point]) => {
          const def = REGION_BY_ID[id];
          if (!def) return [];
          const heat = heatFor(def, states[id]);
          return heat > 0.12 ? [{ id, point, heat }] : [];
        })
      : [];

  return (
    <div
      className="map-svg"
      data-view={mapReady ? "maplibre" : "loading"}
      data-focus={litRegion ?? undefined}
      role="group"
      aria-label="World map of infection. Press Tab to enter the map, arrow keys to move between regions, Enter to open one."
    >
      <div ref={mapHostRef} className="map-satellite map-canvas" />
      <div className="map-atmosphere" aria-hidden="true" />
      <canvas ref={flowRef} className="map-flow" aria-hidden="true" />
      <div className="map-vignette" aria-hidden="true" />
      {!mapReady && !mapError && !mapStalled && (
        <div className="map-loading">LOADING WAR ROOM · SATELLITE LINK</div>
      )}
      {!mapReady && !mapError && mapStalled && (
        <div className="map-stalled" role="status">
          {tabHidden
            ? "MAP RENDER PAUSED // FOCUS TAB TO ACTIVATE LIVE GLOBE — USE COUNTRY SELECTOR BELOW TO START"
            : "MAP STILL STARTING // THE GLOBE IS TAKING LONGER THAN USUAL — USE COUNTRY SELECTOR BELOW TO START"}
        </div>
      )}
      {mapError && <div className="map-error">WEBGL MAP UNAVAILABLE</div>}

      <div className="map-overlays">
        {hotspots.map((spot) => {
          const point = project(spot.point);
          if (!point) return null;
          // Every hot city breathes on its own clock: one shared 4.2s loop made the whole
          // world throb as a single organ.
          const beat = pulseTiming(spot.id, 3.4, 3.2);
          return (
            <span
              key={`hotspot-${spot.id}`}
              className={`map-hotspot${spot.heat > 0.45 ? " is-heavy" : ""}`}
              style={{
                left: point.x,
                top: point.y,
                animationDuration: `${beat.period.toFixed(2)}s`,
                animationDelay: `${beat.delay.toFixed(2)}s`,
              }}
              aria-hidden="true"
            />
          );
        })}

        {/* The cure race, under the labels: blue lab pulses on the hubs the programme is
            actually funding, and the slow WHO flights that tour them. */}
        {mode === "game" &&
          labs.map((lab) => {
            const point = project(lab.point);
            if (!point) return null;
            // The lab's own slow breath, independent of every hotspot and of its neighbours.
            const beat = pulseTiming(lab.id, 2.9, 2.4);
            return (
              <span
                key={`lab-${lab.id}`}
                className="map-lab-pulse"
                style={{
                  left: point.x,
                  top: point.y,
                  opacity: (0.35 + 0.65 * cureStrength) * lab.strength,
                }}
                aria-hidden="true"
              >
                <i
                  style={{
                    animationDuration: `${beat.period.toFixed(2)}s`,
                    animationDelay: `${beat.delay.toFixed(2)}s`,
                  }}
                />
              </span>
            );
          })}

        {mode === "game" &&
          labFlightRoutes.map((flight) => (
            <span
              key={`research-${flight.id}`}
              ref={(el) => {
                labRefs.current[flight.id] = el;
              }}
              className="map-research-flight"
              style={{ opacity: 0.55 + 0.4 * cureStrength }}
              aria-hidden="true"
            />
          ))}

        {labelIds.map((id) => {
          const def = REGION_BY_ID[id];
          const point = project(REGION_LONLAT[id]);
          if (!def || !point) return null;
          const award = awardByRegion.get(id);
          // When `.map-tip` is already showing this region's name + readout above it,
          // hide the redundant name pill so the country is never labelled twice.
          const hideDuplicateLabel = Boolean(tipDef && tip && tipDef.id === id);
          if (hideDuplicateLabel && !award) return null;
          return (
            <div
              key={`label-${id}`}
              className="region-label-cluster"
              style={{ left: point.x, top: point.y }}
            >
              {!hideDuplicateLabel && (
                <button
                  type="button"
                  className={`region-label${id === selected ? " is-selected" : ""}${
                    id === litRegion ? " is-hover" : ""
                  }`}
                  onClick={() => chooseRegion(id)}
                  onMouseEnter={() => setHover(id)}
                  onMouseLeave={() => setHover((current) => (current === id ? null : current))}
                  aria-pressed={id === selected}
                >
                  {def.name}
                </button>
              )}
              {award && (
                <button
                  type="button"
                  className="map-bubble is-inline"
                  aria-label={`Collect ${award.amount} DNA`}
                  onMouseEnter={() => setHover(id)}
                  onMouseLeave={() => setHover((current) => (current === id ? null : current))}
                  onClick={() => award.ids.forEach((bubbleId) => onBubbleRef.current?.(bubbleId))}
                >
                  <AwardBody amount={award.amount} />
                </button>
              )}
            </div>
          );
        })}

        {(() => {
          // One marker for both ways of picking a country: the setup's origin and the region a game
          // click selects. The key is what restarts the sweep, so every new choice pings again.
          const pinged = mode === "setup" ? origin : selected;
          const point = pinged && REGION_LONLAT[pinged] ? project(REGION_LONLAT[pinged]) : null;
          if (!pinged || !point) return null;
          return (
            <div
              key={`ping-${pinged}`}
              className={`map-origin${mode === "game" ? " is-game" : ""}`}
              style={{ left: point.x, top: point.y }}
              aria-hidden="true"
            >
              <span />
              <b className="map-origin-radar" />
              <i />
            </div>
          );
        })()}

        {mode === "game" &&
          standaloneAwards.map((award) => {
            const point = REGION_LONLAT[award.regionId] ? project(REGION_LONLAT[award.regionId]) : null;
            if (!point) return null;
            return (
              <button
                key={award.regionId}
                type="button"
                className="map-bubble"
                style={{ left: point.x, top: point.y }}
                aria-label={`Collect ${award.amount} DNA`}
                onClick={() => award.ids.forEach((bubbleId) => onBubbleRef.current?.(bubbleId))}
              >
                <AwardBody amount={award.amount} />
              </button>
            );
          })}

        {/* The action's echo: a ripple where the order landed, and — for an order that spends on the
            whole world, like funding the labs — at the plate's centre, because no country owns it. */}
        {echo &&
          (() => {
            const point = echo.regionId ? project(REGION_LONLAT[echo.regionId]) : null;
            const x = point ? point.x : containerSize.width / 2;
            const y = point ? point.y : containerSize.height / 2;
            if (!x || !y) return null;
            return (
              <div
                key={`echo-${echo.id}`}
                className={`map-echo is-${echo.tone}`}
                style={{ left: x, top: y }}
                aria-hidden="true"
              >
                <span className="map-echo-ring" />
                <span className="map-echo-ring is-late" />
                <span className="map-echo-core" />
              </div>
            );
          })()}

        {echo && (
          <div key={`echo-readout-${echo.id}`} className={`action-echo is-${echo.tone}`} role="status">
            <span className="action-echo-tag">BSL-4 ACTION ECHO</span>
            <b>{echo.label}</b>
            {echo.detail && <span className="action-echo-detail">{echo.detail}</span>}
          </div>
        )}

        {/* Field samples: the clinical markers a player harvests. They sit one row below the region's
            own centroid so they never cover its name or its DNA bubble, in both layouts. */}
        {(fieldSamples ?? []).map((sample) => {
          const def = REGION_BY_ID[sample.iso];
          const point = REGION_LONLAT[sample.iso] ? project(REGION_LONLAT[sample.iso]) : null;
          if (!def || !point) return null;
          return (
            <button
              key={`sample-${sample.id}`}
              type="button"
              className={`map-sample${sample.daysLeft <= 1 ? " is-fading" : ""}`}
              style={{ left: point.x, top: point.y + 27 }}
              aria-label={`Harvest field sample in ${def.name}: ${sample.dna} DNA, ${sample.daysLeft} ${
                sample.daysLeft === 1 ? "day" : "days"
              } left`}
              title={`${sample.dna} DNA · spoils in ${sample.daysLeft} ${
                sample.daysLeft === 1 ? "day" : "days"
              }`}
              onMouseEnter={() => setHover(sample.iso)}
              onMouseLeave={() => setHover((current) => (current === sample.iso ? null : current))}
              onClick={() => onSampleRef.current?.(sample.id)}
            >
              <SampleBody amount={sample.dna} />
            </button>
          );
        })}

        {ambientLanes.map((lane) => (
          <div
            key={`ambient-${lane.route.id}`}
            ref={(el) => {
              ambientRefs.current[lane.route.id] = el;
            }}
            className={`ambient-node is-${lane.route.kind}`}
            style={{ opacity: 0.38 + Math.min(0.24, lane.intensity * 0.24) }}
            aria-hidden="true"
          />
        ))}

        {tipDef && tip && (
          <div
            className={`map-tip${tipBelow ? " is-below" : ""}`}
            style={{
              left: tip.x,
              top: tipBelow
                ? tip.y + (tipHasSample ? 50 : tipHasAward ? 32 : 20)
                : tip.y - (tipHasAward ? 34 : 22),
            }}
            role="tooltip"
            aria-hidden="true"
          >
            <div className="map-tip-name">{tipDef.name}</div>
            {shownLines.map((line, index) => (
              <div key={index} className="map-tip-line">
                {line}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="region-a11y">
        {Object.values(REGION_BY_ID).map((def) => {
          const point = REGION_LONLAT[def.id] ? project(REGION_LONLAT[def.id]) : null;
          return (
            <button
              key={`hit-${def.id}`}
              ref={(el) => {
                hitRefs.current[def.id] = el;
              }}
              type="button"
              className="region-hit"
              data-region={def.id}
              style={point ? { left: point.x, top: point.y } : undefined}
              aria-label={regionLabel(def, states?.[def.id], mode)}
              aria-pressed={def.id === selected}
              tabIndex={def.id === roving ? 0 : -1}
              onFocus={() => setRoving(def.id)}
              onClick={() => chooseRegion(def.id)}
              onMouseEnter={() => setHover(def.id)}
              onMouseLeave={() => setHover((current) => (current === def.id ? null : current))}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  chooseRegion(def.id);
                  return;
                }
                const next = nearestRegion(def.id, event.key);
                if (!next) return;
                event.preventDefault();
                setRoving(next);
                hitRefs.current[next]?.focus();
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

/**
 * The world's three readings in one bar at the foot of the rail: the programme, the protected and the
 * ill. It is what the floating SPREAD card used to say, said in one line and out of the map's way, so
 * the world sheet keeps the whole left column.
 */
export function WorldSummary({
  cure,
  immune,
  infected,
}: {
  cure: number;
  immune: number;
  infected: number;
}) {
  const share = (v: number) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(1)}%`;
  return (
    <div className="world-summary" aria-label="World summary">
      <span className="ws-kicker">WORLD SUMMARY</span>
      <span className="ws-row">
        <b>{share(cure / 100)}</b> Cured
      </span>
      <span className="ws-sep" aria-hidden="true">
        |
      </span>
      <span className="ws-row">
        <b>{share(immune)}</b> Immune
      </span>
      <span className="ws-sep" aria-hidden="true">
        |
      </span>
      <span className="ws-row">
        <b>{share(infected)}</b> Infected
      </span>
    </div>
  );
}
