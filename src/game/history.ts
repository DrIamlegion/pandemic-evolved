/**
 * Real outbreak history, for context rather than simulation. Figures are the
 * official totals reported to WHO/CDC; archive entries fire once per run at the
 * moment the real world faced the same problem.
 */

export interface RealOutbreak {
  name: string;
  span: string;
  deaths: number;
  note: string;
}

export const REAL_OUTBREAKS: RealOutbreak[] = [
  {
    name: "COVID-19",
    span: "2019–2025",
    deaths: 7_100_000,
    note: "779M reported cases, 7.1M reported deaths (WHO, 2025).",
  },
  {
    name: "Ebola, West Africa",
    span: "2014–2016",
    deaths: 11_325,
    note: "28,652 cases — the largest Ebola outbreak on record.",
  },
  {
    name: "Ebola, DR Congo",
    span: "2018–2020",
    deaths: 2_287,
    note: "3,470 cases; 66% of the infected died.",
  },
];

export type ArchiveKey =
  | "detected"
  | "borders"
  | "cure25"
  | "cure50"
  | "cure75"
  | "shock"
  | "variant"
  | "millionDead"
  | "everyone";

export const ARCHIVE: Record<ArchiveKey, string> = {
  detected:
    "ARCHIVE · COVID-19 was reported to WHO on 31 Dec 2019, and declared a pandemic 71 days later.",
  borders:
    "ARCHIVE · In March 2020 country after country shut its borders — months after the virus had already gone worldwide.",
  cure25:
    "ARCHIVE · The first COVID-19 vaccine was authorised on 2 Dec 2020, eleven months after the outbreak was reported.",
  cure50:
    "ARCHIVE · Ebola's 2014–16 West Africa outbreak was fought with ring vaccination, later licensed as Ervebo (2019).",
  cure75:
    "ARCHIVE · Smallpox, eradicated in 1980, is the only human disease ever wiped out by a vaccine campaign.",
  shock:
    "ARCHIVE · Ebola haemorrhagic fever was named in 1976 after the Ebola River; the Zaire strain killed up to 90% of those infected.",
  variant:
    "ARCHIVE · COVID-19's waves were driven by variants: Alpha (Sep 2020), Delta (Oct 2020), Omicron (Nov 2021).",
  millionDead:
    "ARCHIVE · COVID-19 passed one million reported deaths at the end of September 2020, about nine months in.",
  everyone:
    "ARCHIVE · Measles is the most contagious virus known, and even it never infected every human — herd immunity breaks the chain.",
};
