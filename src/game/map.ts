import { geoNaturalEarth1, geoPath, geoGraticule10 } from "d3-geo";
import { feature, merge, neighbors } from "topojson-client";
import type { FeatureCollection } from "geojson";
// 1:50m rather than 1:110m: the coarse set has blunt coastlines and loses most
// islands, which is what made the map read as a diagram instead of a surface.
import topoData from "world-atlas/countries-50m.json";
import { NAME_TO_REGION, REGIONS } from "./regions";

export interface MapCountry {
  key: string;
  region: string | null;
  d: string;
}

const topo = topoData as any;
const collection = feature(topo, topo.objects.countries) as any;
/** Unfiltered features: index i lines up with topo.objects.countries.geometries[i]. */
const allFeatures: any[] = collection.features;
const HIDDEN = new Set(["Antarctica", "Fr. S. Antarctic Lands", "Falkland Is."]);
const features: any[] = allFeatures.filter((f) => !HIDDEN.has(f.properties?.name));

const isoToRegion = new Map<string, string>();
for (const region of REGIONS) {
  for (const code of region.members) isoToRegion.set(code, region.id);
}

function regionOf(f: any): string | null {
  if (f?.id != null) {
    const code = String(f.id).padStart(3, "0");
    const hit = isoToRegion.get(code);
    if (hit) return hit;
  }
  const byName = NAME_TO_REGION[f?.properties?.name as string];
  return byName ?? null;
}

const projection = geoNaturalEarth1().fitExtent(
  [
    [6, 2],
    [994, 512],
  ],
  { type: "FeatureCollection", features } as any,
);
const pathGen = geoPath(projection);

/** Shared so imagery and decorations can be placed on the country outlines. */
export const MAP_PROJECTION = projection;

export function projectLonLat(lonLat: [number, number]): [number, number] | null {
  const point = projection(lonLat);
  return point && Number.isFinite(point[0]) ? [point[0], point[1]] : null;
}

/**
 * Projected SVG path for a line of [lon, lat] points. Going through the d3 path
 * generator matters: it clips at the antimeridian, so a Pacific lane comes back
 * as two subpaths instead of one streak across the whole map.
 */
export function linePath(coords: [number, number][]): string {
  return pathGen({ type: "LineString", coordinates: coords } as any) ?? "";
}

export const COUNTRIES: MapCountry[] = features.map((f, i) => ({
  key: `${f.id ?? f.properties?.name ?? "x"}-${i}`,
  region: regionOf(f),
  d: pathGen(f) ?? "",
}));

export const COUNTRIES_BY_REGION: Record<string, MapCountry[]> = {};
for (const c of COUNTRIES) {
  if (!c.region) continue;
  (COUNTRIES_BY_REGION[c.region] ??= []).push(c);
}

export const REGION_CENTROID: Record<string, [number, number]> = {};
const lonLatInverse = (projection as any).invert as ((p: [number, number]) => [number, number] | null) | undefined;
export const REGION_LONLAT: Record<string, [number, number]> = {};
for (const region of REGIONS) {
  const members = features.filter((f) => regionOf(f) === region.id);
  if (!members.length) continue;
  const point = pathGen.centroid({ type: "FeatureCollection", features: members } as any);
  if (Number.isFinite(point[0]) && Number.isFinite(point[1])) {
    REGION_CENTROID[region.id] = [point[0], point[1]];
    const lonLat = lonLatInverse?.(point);
    if (lonLat && Number.isFinite(lonLat[0]) && Number.isFinite(lonLat[1])) {
      REGION_LONLAT[region.id] = lonLat;
    }
  }
}

/** The same country polygons the old SVG map drew, but native GeoJSON for MapLibre. */
export const COUNTRY_GEOJSON: FeatureCollection = {
  type: "FeatureCollection",
  features: features.map((f, i) => ({
    type: "Feature",
    id: f.id,
    properties: {
      key: `${f.id ?? f.properties?.name ?? "x"}-${i}`,
      name: f.properties?.name ?? "Unknown",
      region: regionOf(f) ?? "",
    },
    geometry: f.geometry,
  })),
} as FeatureCollection;

// Land borders derived from shared arcs in the shapefile.
const neighbourIndex = neighbors(topo.objects.countries.geometries) as number[][];
const adj = new Map<string, Set<string>>();

allFeatures.forEach((f, i) => {
  const from = regionOf(f);
  if (!from) return;
  for (const j of neighbourIndex[i] ?? []) {
    const to = regionOf(allFeatures[j]);
    if (!to || to === from) continue;
    if (!adj.has(from)) adj.set(from, new Set());
    if (!adj.has(to)) adj.set(to, new Set());
    adj.get(from)!.add(to);
    adj.get(to)!.add(from);
  }
});

export const ADJACENCY: Record<string, string[]> = Object.fromEntries(
  Array.from(adj.entries()).map(([k, v]) => [k, Array.from(v)]),
);

export const GRATICULE: string = pathGen(geoGraticule10()) ?? "";
export const SPHERE: string = pathGen({ type: "Sphere" } as any) ?? "";

/**
 * One merged landmass, drawn under the countries. It gives the surface its
 * relief and a coastline to light up, instead of a flat fill per country.
 */
const LAND_GEOMS = (topo.objects.countries.geometries as any[]).filter(
  (g) => !HIDDEN.has(g.properties?.name),
);
export const LAND: string = pathGen(merge(topo, LAND_GEOMS) as any) ?? "";
