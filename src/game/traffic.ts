import { geoDistance, geoInterpolate } from "d3-geo";

/**
 * The world's real traffic, not invented placements.
 *
 * Air: airport pairs from OAG's 2025 schedule data — the ten busiest routes
 * worldwide by seats and the ten busiest international ones — plus each
 * continent's busiest pair, plus the long-haul services that stitch the
 * continents together (including the longest flight currently operating,
 * JFK–SIN). `volume` is 2025 annual two-way capacity where a published figure
 * exists; unranked trunk services use the `TRUNK` estimate.
 *
 * Sea: lanes between the top container ports by 2025 throughput (Lloyd's List),
 * following the real corridors — Malacca, Suez, Gibraltar, Panama, Cape of Good
 * Hope. Ships follow waypoint chains because a great circle between two ports
 * sails over continents.
 *
 * `routeIntensity` turns those volumes into a 0–1 weight, so the busiest lanes
 * carry the most aircraft and vessels and read strongest on the map.
 */

export type TrafficKind = "plane" | "ship";

export interface TrafficRoute {
  id: string;
  kind: TrafficKind;
  from: [number, number];
  to: [number, number];
  /** Annual seats (air) or lane TEU (sea), for density weighting. */
  volume: number;
  /** Intermediate open-water waypoints, in transit order (sea only). */
  via?: [number, number][];
}

/** Unranked long-haul trunk service: real, but below the published top ten. */
const TRUNK = 900_000;

/** [lon, lat] airports (IATA) and port approaches. */
const P: Record<string, [number, number]> = {
  // Airports
  CJU: [126.49, 33.51],
  GMP: [126.79, 37.56],
  CTS: [141.68, 42.78],
  HND: [139.78, 35.55],
  FUK: [130.45, 33.58],
  HAN: [105.8, 21.22],
  SGN: [106.65, 10.82],
  JED: [39.16, 21.68],
  RUH: [46.7, 24.96],
  MEL: [144.84, -37.67],
  SYD: [151.18, -33.95],
  OKA: [127.65, 26.2],
  BOM: [72.87, 19.09],
  DEL: [77.1, 28.56],
  PEK: [116.59, 40.08],
  SHA: [121.34, 31.2],
  SZX: [113.81, 22.64],
  HKG: [113.91, 22.31],
  TPE: [121.23, 25.08],
  CAI: [31.41, 30.11],
  KUL: [101.71, 2.75],
  SIN: [103.99, 1.36],
  ICN: [126.45, 37.46],
  NRT: [140.39, 35.77],
  KIX: [135.24, 34.43],
  CGK: [106.66, -6.13],
  DXB: [55.36, 25.25],
  BKK: [100.75, 13.69],
  JFK: [-73.78, 40.64],
  LHR: [-0.45, 51.47],
  CPT: [18.6, -33.97],
  JNB: [28.25, -26.14],
  BOG: [-74.15, 4.7],
  MDE: [-75.59, 6.16],
  BCN: [2.08, 41.3],
  PMI: [2.74, 39.55],
  LAX: [-118.41, 33.94],
  PER: [115.97, -31.94],
  AKL: [174.79, -37.01],
  DFW: [-97.04, 32.9],
  CDG: [2.55, 49.01],
  DOH: [51.61, 25.27],
  GRU: [-46.47, -23.44],
  FRA: [8.56, 50.03],
  PVG: [121.8, 31.14],
  AMS: [4.76, 52.31],
  SFO: [-122.38, 37.62],
  // Port approaches
  CNSHA: [122.1, 30.8],
  CNNGB: [122.2, 29.8],
  CNSZX: [114.2, 22.2],
  CNQDG: [120.5, 35.9],
  CNTSN: [118.1, 38.8],
  CNXMN: [118.3, 24.3],
  KRPUS: [129.2, 35.0],
  SGSIN: [103.9, 1.2],
  MYPKG: [101.3, 2.7],
  AEJEA: [55.0, 25.1],
  NLRTM: [3.5, 52.2],
  BEANR: [2.8, 51.6],
  DEHAM: [8.0, 54.0],
  HKGHK: [114.2, 22.2],
  MATNG: [-5.5, 35.9],
  THLCH: [100.9, 13.1],
  USLAX: [-118.3, 33.6],
  USLGB: [-118.2, 33.65],
  USNYC: [-73.9, 40.5],
  BRSSZ: [-46.3, -24.1],
  ZADUR: [31.2, -29.9],
  AUSYD: [151.25, -33.95],
  NGAPP: [3.4, 6.4],
};

/** Named ocean points, so lanes share the same verified corridors. */
const W = {
  channel: [-2.5, 49.6],
  // Clear of Brittany: the Channel-to-Biscay chord clips the French coast.
  offBrittany: [-7.5, 47.5],
  biscay: [-11.0, 44.0],
  offLisbon: [-10.5, 38.5],
  gibraltar: [-6.0, 35.7],
  medWest: [3.0, 37.2],
  medEast: [20.0, 34.0],
  egypt: [30.5, 31.6],
  suezGulf: [32.6, 29.5],
  redSeaNorth: [35.0, 25.0],
  redSeaMid: [38.5, 19.5],
  redSeaSouth: [41.5, 14.5],
  babElMandeb: [43.5, 12.6],
  aden: [47.0, 12.2],
  arabian: [65.0, 17.0],
  hormuz: [56.4, 26.4],
  gulf: [55.6, 26.0],
  colombo: [78.0, 5.0],
  malaccaNorth: [94.0, 6.0],
  malacca: [98.5, 4.5],
  singaporeStrait: [103.5, 1.4],
  scsSouth: [108.0, 5.0],
  scsMid: [113.0, 11.0],
  scsNorth: [117.0, 18.0],
  formosaEast: [122.5, 23.0],
  eastChinaSea: [123.0, 29.0],
  shanghaiApproach: [122.5, 31.0],
  atlanticN: [-30.0, 48.0],
  atlanticW: [-55.0, 40.0],
  caribbean: [-72.0, 18.0],
  panamaApproach: [-78.0, 11.0],
  panamaAtlantic: [-79.5, 10.5],
  nyApproach: [-72.0, 38.5],
  santosApproach: [-42.0, -22.0],
  westAfricaN: [-19.0, 28.0],
  westAfricaMid: [-20.0, 12.0],
  gulfOfGuinea: [-14.0, 0.0],
  lagosApproach: [-4.0, 4.0],
  angola: [-8.0, -16.0],
  namibia: [0.0, -26.0],
  capeWest: [12.0, -36.0],
  capeApproach: [17.5, -37.5],
  capeSouth: [20.0, -37.0],
  durbanApproach: [33.5, -31.5],
  mexicoOffshore: [-92.0, 9.0],
  bajaWest: [-110.0, 20.0],
  californiaOffshore: [-119.0, 29.0],
  pacificMid: [165.0, 36.0],
  pacificEast: [-165.0, 39.0],
  pacificNE: [-140.0, 36.0],
  javaSea: [107.0, -3.0],
  southOfJava: [112.0, -6.0],
  lombok: [117.0, -10.0],
  // Round the WA coast well offshore: a straight run south from Lombok crosses
  // the Pilbara, and a lane at -31° is overland near Albany.
  indianOceanNW: [112.0, -16.0],
  indianOceanW: [107.0, -34.0],
  indianOceanWA: [112.0, -40.0],
  // South of the Bight: at -36° a lane from 132°E to 152°E runs inland.
  southOfAustralia: [132.0, -40.0],
  tasmanSea: [150.0, -38.0],
  sydneyApproach: [152.0, -35.0],
} satisfies Record<string, [number, number]>;

/** Europe → Red Sea → Gulf of Aden. */
const SUEZ_EAST: [number, number][] = [
  W.channel,
  W.offBrittany,
  W.biscay,
  W.offLisbon,
  W.gibraltar,
  W.medWest,
  W.medEast,
  W.egypt,
  W.suezGulf,
  W.redSeaNorth,
  W.redSeaMid,
  W.redSeaSouth,
  W.babElMandeb,
  W.aden,
];

/** Gulf of Aden → Malacca → Singapore Strait. */
const MALACCA_EAST: [number, number][] = [W.arabian, W.colombo, W.malaccaNorth, W.malacca, W.singaporeStrait];

/** The same corridors travelled the other way, for Asia → Europe lanes. */
const SUEZ_WEST = [...SUEZ_EAST].reverse();
const MALACCA_WEST = [...MALACCA_EAST].reverse();

/** Down the African west coast and round the Cape. */
const AROUND_CAPE: [number, number][] = [
  W.westAfricaN,
  W.westAfricaMid,
  W.gulfOfGuinea,
  W.angola,
  W.namibia,
  W.capeWest,
  W.capeApproach,
];

/** Busiest routes worldwide, 2025 (OAG, two-way seats). */
const AIR_TOP: [string, string, number][] = [
  ["CJU", "GMP", 14_384_766],
  ["CTS", "HND", 12_099_499],
  ["FUK", "HND", 11_496_706],
  ["HAN", "SGN", 11_078_775],
  ["JED", "RUH", 9_819_558],
  ["MEL", "SYD", 8_951_497],
  ["HND", "OKA", 8_052_864],
  ["BOM", "DEL", 7_642_016],
  ["PEK", "SHA", 7_454_950],
  ["SHA", "SZX", 7_138_673],
];

/** Busiest international routes, 2025 (OAG, two-way seats), plus regional leaders. */
const AIR_INTL: [string, string, number][] = [
  ["HKG", "TPE", 6_832_683],
  ["CAI", "JED", 5_753_491],
  ["KUL", "SIN", 5_574_409],
  ["ICN", "NRT", 5_069_779],
  ["ICN", "KIX", 4_959_596],
  ["CGK", "SIN", 4_619_323],
  ["DXB", "RUH", 4_465_632],
  ["BKK", "HKG", 4_169_125],
  ["NRT", "TPE", 4_021_181],
  ["JFK", "LHR", 3_971_000],
  ["BOG", "MDE", 3_500_000],
  ["CPT", "JNB", 3_400_000],
  ["BCN", "PMI", 2_100_000],
];

/** Long-haul services linking the continents (real, below the ranked top ten). */
const AIR_LONG_HAUL: [string, string][] = [
  ["JFK", "SIN"],
  ["PER", "LHR"],
  ["JFK", "AKL"],
  ["DFW", "MEL"],
  ["PER", "CDG"],
  ["LHR", "DXB"],
  ["LHR", "DOH"],
  ["LAX", "SYD"],
  ["LAX", "NRT"],
  ["LAX", "LHR"],
  ["FRA", "SIN"],
  ["JFK", "GRU"],
  ["JNB", "LHR"],
  ["SIN", "SYD"],
  ["DXB", "SIN"],
  ["DXB", "SYD"],
  ["LHR", "HKG"],
  ["LHR", "SIN"],
  ["LHR", "BOM"],
  ["FRA", "PEK"],
  ["CDG", "PVG"],
  ["AMS", "PVG"],
  ["CDG", "JFK"],
  ["LAX", "HKG"],
  ["SFO", "NRT"],
  ["JFK", "NRT"],
];

interface SeaLane {
  from: string;
  to: string;
  via: [number, number][];
}

/** Lanes between the top container ports, on the real corridors. */
const SEA: SeaLane[] = [
  // Asia → North Europe via Malacca and Suez.
  { from: "CNSHA", to: "NLRTM", via: [W.formosaEast, W.scsNorth, W.scsMid, W.scsSouth, ...MALACCA_WEST, ...SUEZ_WEST] },
  { from: "CNNGB", to: "BEANR", via: [W.eastChinaSea, W.formosaEast, W.scsNorth, W.scsMid, W.scsSouth, ...MALACCA_WEST, ...SUEZ_WEST] },
  { from: "CNSZX", to: "DEHAM", via: [W.scsSouth, ...MALACCA_WEST, ...SUEZ_WEST] },
  // Asia → US west coast. Each lane gets its own track past Japan: sharing one
  // waypoint merged four lanes into a single line with their ships stacked on
  // top of each other off Honshu.
  {
    from: "CNSHA",
    to: "USLAX",
    via: [[126.0, 27.5], [133.0, 30.5], [152.0, 34.0], [176.0, 37.0], [-168.0, 39.5], [-148.0, 37.0], [-130.0, 33.0], W.californiaOffshore],
  },
  {
    from: "CNNGB",
    to: "USLGB",
    via: [[128.0, 25.5], [137.0, 31.5], [157.0, 35.0], [-178.0, 38.0], [-162.0, 39.5], [-142.0, 36.5], W.californiaOffshore],
  },
  {
    from: "KRPUS",
    to: "USLAX",
    via: [[134.0, 32.0], [143.0, 37.0], [165.0, 39.0], [-172.0, 41.0], [-152.0, 38.0], [-133.0, 34.0], W.californiaOffshore],
  },
  // Asia → US east coast via Panama, on its own track south of Japan.
  {
    from: "CNSZX",
    to: "USNYC",
    via: [
      W.scsMid,
      W.scsNorth,
      W.formosaEast,
      [128.0, 24.0],
      [140.0, 30.0],
      [160.0, 34.0],
      [-175.0, 37.0],
      [-158.0, 38.0],
      [-140.0, 34.0],
      [-118.0, 18.0],
      [-105.0, 10.0],
      W.mexicoOffshore,
      W.panamaApproach,
      W.panamaAtlantic,
      W.caribbean,
      W.nyApproach,
    ],
  },
  // Asia → Middle East and intra-Asia.
  {
    from: "CNSHA",
    to: "AEJEA",
    via: [W.formosaEast, W.scsNorth, W.scsMid, W.scsSouth, W.singaporeStrait, W.malacca, W.malaccaNorth, W.colombo, W.arabian, W.hormuz, W.gulf],
  },
  { from: "SGSIN", to: "AEJEA", via: [W.malacca, W.malaccaNorth, W.colombo, W.arabian, W.hormuz, W.gulf] },
  { from: "CNSHA", to: "KRPUS", via: [[124.5, 32.5]] },
  { from: "CNSZX", to: "MYPKG", via: [W.scsSouth, W.singaporeStrait, [102.0, 2.0]] },
  { from: "SGSIN", to: "THLCH", via: [[104.5, 3.0], [103.5, 7.0], [102.5, 10.0], [101.5, 12.0]] },
  { from: "HKGHK", to: "CNXMN", via: [[116.5, 22.0], [117.5, 23.5]] },
  // Transatlantic.
  { from: "NLRTM", to: "USNYC", via: [W.channel, W.atlanticN, W.atlanticW, W.nyApproach] },
  { from: "BEANR", to: "USNYC", via: [[1.0, 51.5], W.channel, W.atlanticN, W.atlanticW, W.nyApproach] },
  // Mediterranean hub → Asia.
  {
    from: "MATNG",
    to: "SGSIN",
    via: [W.medWest, W.medEast, W.egypt, W.suezGulf, W.redSeaNorth, W.redSeaMid, W.redSeaSouth, W.babElMandeb, ...MALACCA_EAST],
  },
  // Asia → South America east coast, around the Cape.
  {
    from: "CNSHA",
    to: "BRSSZ",
    via: [W.formosaEast, W.scsNorth, W.scsMid, W.scsSouth, ...MALACCA_WEST, [60.0, -10.0], [40.0, -25.0], [25.0, -36.0], [-15.0, -35.0], W.santosApproach],
  },
  // Africa and Oceania.
  { from: "NLRTM", to: "ZADUR", via: [W.channel, W.offBrittany, W.biscay, W.offLisbon, ...AROUND_CAPE, [25.0, -35.0], W.durbanApproach] },
  { from: "CNSHA", to: "ZADUR", via: [W.formosaEast, W.scsNorth, W.scsMid, W.scsSouth, ...MALACCA_WEST, [60.0, -10.0], [45.0, -25.0], W.durbanApproach] },
  {
    from: "NLRTM",
    to: "NGAPP",
    via: [W.channel, W.offBrittany, W.biscay, W.offLisbon, W.westAfricaN, W.westAfricaMid, [-15.0, 6.0], [-8.0, 4.0], [0.0, 3.0], W.lagosApproach],
  },
  {
    from: "SGSIN",
    to: "AUSYD",
    via: [W.javaSea, W.southOfJava, W.lombok, W.indianOceanNW, W.indianOceanW, W.indianOceanWA, W.southOfAustralia, W.tasmanSea, W.sydneyApproach],
  },
];

/** 2025 port throughput in TEU (Lloyd's List); lane weight is the smaller port. */
const PORT_TEU: Record<string, number> = {
  CNSHA: 55_062_500,
  SGSIN: 44_660_000,
  CNNGB: 43_872_000,
  CNSZX: 35_408_400,
  CNQDG: 32_893_000,
  KRPUS: 24_881_000,
  CNTSN: 24_032_900,
  AEJEA: 15_552_000,
  MYPKG: 15_138_772,
  NLRTM: 14_245_000,
  BEANR: 13_630_000,
  HKGHK: 12_995_000,
  CNXMN: 12_507_700,
  MATNG: 11_100_000,
  THLCH: 10_450_000,
  USLAX: 10_230_000,
  USLGB: 9_600_000,
  // US east coast gateway: approximate, as Lloyd's lists LA/Long Beach combined.
  USNYC: 9_500_000,
  BRSSZ: 4_200_000,
  ZADUR: 3_100_000,
  AUSYD: 2_700_000,
  NGAPP: 1_900_000,
};

export const ROUTES: TrafficRoute[] = [
  ...[...AIR_TOP, ...AIR_INTL].map(([from, to, volume], i) => ({
    id: `air-${i}`,
    kind: "plane" as const,
    from: P[from],
    to: P[to],
    volume,
  })),
  ...AIR_LONG_HAUL.map(([from, to], i) => ({
    id: `air-long-${i}`,
    kind: "plane" as const,
    from: P[from],
    to: P[to],
    volume: TRUNK,
  })),
  ...SEA.map((lane, i) => ({
    id: `sea-${i}`,
    kind: "ship" as const,
    from: P[lane.from],
    to: P[lane.to],
    volume: Math.min(PORT_TEU[lane.from] ?? 0, PORT_TEU[lane.to] ?? 0),
    via: lane.via,
  })),
];

const MAX_AIR = 14_384_766;
const MAX_SEA = 55_062_500;

/**
 * Lane weight, 0–1. Log-scaled: the gap between 55M TEU and 2M TEU is real, but
 * a linear scale would erase every lane outside the Chinese hubs.
 */
export function routeIntensity(route: TrafficRoute): number {
  const max = route.kind === "plane" ? MAX_AIR : MAX_SEA;
  return Math.min(1, Math.log10(1 + route.volume) / Math.log10(1 + max));
}

/** Every vertex the route passes through, endpoints included. */
export function routeVertices(route: TrafficRoute): [number, number][] {
  return [route.from, ...(route.via ?? []), route.to];
}

/**
 * Points along the whole route in [lon, lat]. Each leg is sampled in proportion
 * to its length, so a long ocean hop is not drawn as a single flat chord.
 */
export function routePoints(route: TrafficRoute): [number, number][] {
  const vertices = routeVertices(route).filter((v): v is [number, number] => Array.isArray(v));
  const points: [number, number][] = [];
  for (let leg = 0; leg < vertices.length - 1; leg++) {
    const a = vertices[leg];
    const b = vertices[leg + 1];
    const steps = Math.max(2, Math.min(64, Math.round((geoDistance(a, b) / Math.PI) * 96)));
    const interpolate = geoInterpolate(a, b);
    for (let i = 0; i < steps; i++) points.push(interpolate(i / steps));
  }
  if (vertices.length > 0) points.push(vertices[vertices.length - 1]);
  return points;
}

/** Total route length in radians. */
function routeLength(route: TrafficRoute): number {
  const vertices = routeVertices(route).filter((v): v is [number, number] => Array.isArray(v));
  let total = 0;
  for (let i = 0; i < vertices.length - 1; i++) total += geoDistance(vertices[i], vertices[i + 1]);
  return total;
}

/** Route length as a fraction of the globe's half-circumference (0–1). */
export function routeSpan(route: TrafficRoute): number {
  return routeLength(route) / Math.PI;
}

/**
 * Travel time in seconds. Aircraft cross in a couple of game hours, ships take
 * days — the ratio is the point: a ship should visibly crawl next to a plane.
 */
export function routeDuration(route: TrafficRoute): number {
  const span = routeLength(route) / Math.PI;
  return route.kind === "plane" ? 14 + 26 * span : 70 + 90 * span;
}
