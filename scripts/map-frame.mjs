// One definition of the map frame, shared by the studio and the relief builder.
//
// Both scripts must project with the *same* fitted projection or the relief
// drifts against the country outlines — which is what happens when one of them
// fits to a data set that still contains Antarctica.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { geoBounds, geoNaturalEarth1 } from "d3-geo";
import { feature } from "topojson-client";

export const WIDTH = 1000;
export const HEIGHT = 520;
export const EXTENT = [
  [6, 2],
  [994, 512],
];

/** Antarctica and its neighbours: the map has no ice. */
export const NO_ICE = new Set([
  "Antarctica",
  "Fr. S. Antarctic Lands",
  "Falkland Is.",
  "Falkland Islands",
]);

const load = (path) => JSON.parse(readFileSync(path, "utf8"));

/**
 * Countries at a given resolution from world-atlas. Its TopoJSON is already cut
 * at the antimeridian, which raw Natural Earth GeoJSON is not.
 */
export function countriesAt(res) {
  const topo = load(resolve(`node_modules/world-atlas/countries-${res}.json`));
  return feature(topo, topo.objects.countries).features.filter((f) => {
    if (NO_ICE.has(f.properties?.name)) return false;
    // A few small Pacific states are a single ring wrapped right around the
    // globe; uncut they drag fitExtent out to the whole sphere.
    const [[west], [east]] = geoBounds(f);
    return east - west <= 350;
  });
}

/** The projection every layer of the map is drawn with. */
export function projectionFor(countries) {
  return geoNaturalEarth1().fitExtent(EXTENT, {
    type: "FeatureCollection",
    features: countries,
  });
}
