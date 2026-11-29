import { REGION_LONLAT } from "./game/map";

/**
 * A country can be picked in two places — the plate itself and the setup's country list — and both
 * have to leave the plate looking the same, or the list reads as a form field beside a map that
 * ignores it. The rule lives here once: the pointer wins while it is over a country, the list stands
 * in for it while it is elsewhere, and the country the run has already picked is not ringed twice.
 */
export function mapHighlight(input: {
  /** The region the run (or the setup) has picked; it carries its own ring. */
  selected: string | null;
  /** The region under the pointer, or null when the pointer is off the plate. */
  hover: string | null;
  /** The region the setup list is pointing at; the stand-in for the pointer. */
  preview: string | null;
}): string | null {
  const region = input.hover ?? input.preview ?? null;
  if (!region || region === input.selected) return null;
  return REGION_LONLAT[region] ? region : null;
}

/**
 * Where the camera goes for a country. Both ways in use this, so browsing the list walks the plate
 * to the same coordinates a click on the country does, and a fixture origin still lands nowhere.
 */
export function cameraTargetFor(region: string | null): [number, number] | null {
  if (!region) return null;
  return REGION_LONLAT[region] ?? null;
}

/** The zoom a picked country is framed at; the floor a country in the middle of the world gets. */
export const PICK_ZOOM = 2.35;

/**
 * MapLibre will not let the plate's edge leave `maxBounds`, so a country near the dateline cannot be
 * centred at `PICK_ZOOM`: the camera slides west until the world fits and the country ends up beside
 * the middle — picking Japan showed central China. A narrower view leaves room around the country,
 * so the zoom that allows the centre is the one whose half-width fits the shorter side of the world.
 */
export function focusZoomFor(input: {
  /** Longitude of the country; the centre the camera asks for. */
  lon: number;
  /** Plate width in CSS pixels: a wider plate sees more degrees at the same zoom. */
  width: number;
  west: number;
  east: number;
}): number {
  const room = Math.min(input.east - input.lon, input.lon - input.west);
  if (!(room > 0) || !(input.width > 0)) return PICK_ZOOM;
  // The plate shows `width * 360 / (512 * 2^zoom)` degrees of longitude, and it has to fit inside
  // twice the room the country leaves on its shorter side.
  const needed = Math.log2((input.width * 360) / (1024 * room));
  // A country pinned against the edge would ask for an absurd zoom; the cap keeps the plate a map.
  return Math.min(Math.max(PICK_ZOOM, needed), 5);
}
