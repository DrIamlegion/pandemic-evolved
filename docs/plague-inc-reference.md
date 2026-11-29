# Plague Inc: Evolved — the numbers we borrow

A short reference for `COMPLEXITY_PER_TRAIT` in `src/game/evolution.ts` and the gene table in
`src/game/genes.ts`: what Ndemic's game does on the two axes we tune, and where our scale sits.

This is a description of published facts with sources, not a copy of their data. The wiki's extracted
game files (`genes #56804.txt`, `govactions_standard.txt`, PC build 1.18.1.0) are no longer downloadable:
the Google Drive links return 404 and the Wayback Machine kept only the Drive viewer page, without the
file body. The numbers below therefore come from the wiki pages transcribed from those files, plus the
one surviving export (a Pastebin dump of Neurax Worm global variables, which shows the format:
`key:value` lines under a `# Global Var Data Export` header). Nothing from their game is stored here.

## Their trait economy

- Every trait evolved in a section (transmission, symptoms, abilities) makes the *other traits in that
  section* cost 1 DNA more. Devolving one lowers it by 1. Mutations do not count.
  ([DNA Points](https://plagueinc.wiki.gg/wiki/DNA_Points))
- Base symptom prices run from 2 to 47 DNA; evolving all 32 symptoms costs **779 DNA**, or **283** with
  the Sympto-Stasis gene — the tax is larger than the content it taxes.
  ([Symptoms](https://plagueinc.wiki.gg/wiki/Symptoms))
- Mega Brutal adds genetic drift: symptom prices rise with the number of infected even when nothing is
  evolved. ([Difficulty](https://plagueinc.wiki.gg/wiki/Difficulty))

## Their genes

- 25 standard genes in 5 categories, **5 slots**, one random gene unlocked per won game, loadout fixed
  once the run starts. ([Genetic Code](https://plagueinc.wiki.gg/wiki/Genetic_Code))
- Magnitudes: ATP Boost **+8 starting DNA**; Metabolic Jump about **+1 on 6 of 13** biohazard bubbles;
  Darwinist **+0.4** mutation chance; environment genes **+0.5** infectivity in one environment,
  Extremophile **+0.2** everywhere.
- The three Stasis genes remove the +1 tax in one section and charge for it: **−0.1 infectivity in every
  environment**, and **−0.10 / −0.11 / −0.125 cure requirement** depending on the gene.
- So a gene is a single-digit DNA effect or a 5-10% stat shift with a real downside — never a
  multiplicative bonus to income.

## Our scale

- 70 traits, base prices **4-30 DNA** (average 14.25, base total 912).
- `COMPLEXITY_PER_TRAIT`: bacteria **0.6**, fungus **0.75**, virus **1.0**, applied to **every** trait
  bought, not per section. The surcharge is re-derived from the count of traits already owned, so the k-th
  purchase (k = 0 for the first) costs `base + round(mul * k)` and a plan of N traits pays
  `Σ(k = 0…N−1) round(mul * k)` in total; a devolve lowers k again, so the refund follows the same rule.
- Devolving refunds against the reduced complexity (`refundFor` in `src/game/sim.ts`), which is the same
  rule Ndemic uses.
- 8 genes (after cytochrome and metabolic were cut because neither effect can be made small), 5 slots,
  every gene available from
  the first run, each measured at **1-4 points of win rate** on the reference cell; the reference loadout
  adds 13.2 points on normal bacteria.

Both tree figures are the arithmetic of each rule over that tree, not a run: ours is
`s = 0; for (let k = 0; k < 70; k++) s += Math.round(0.6 * k)` → 1449 on a base of 912 (159%; fungus
0.75 → 1820, virus 1.0 → 2415), and theirs is 0+1+…+31 = 496 on 283 (175%). Repeat either with
`node -e` and the loop above.

## Side by side

| | Plague Inc: Evolved | this game |
|---|---|---|
| tax rule | +1 per trait, in that section only | +round(0.6 k) … +round(1.0 k), globally |
| tax on a 10-trait plan | up to +45 DNA (all ten in one section) | +27 (bacteria) / +45 (virus) |
| tax on the whole tree | +496 on 283 base (+175%) | +1449 on 912 (+159%) bacteria, +1820 (+200%) fungus, +2415 (+265%) virus |
| tax relative to an average trait | ~11% (1 on 8.8) | 4-7% (0.6-1.0 on 14.25) |
| can the player remove it | yes: one Stasis gene, at −0.1 infectivity | no |
| genes | 25, 5 slots, unlocked by winning, single-digit DNA effects | 8, 5 slots, all available, 1-4 win-rate points |

## The geometry, measured

`--tax` in `scripts/gap-sweep.mjs` prices the same three arms under both rules, so the question "does the
scope change what waiting is worth" is a number rather than an argument. Two origins, 200 seeds, both difficulties, gene-free, shipped lapse, under the shipped priority cure:

```
npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa --seeds=200 --tax=global,section
```

The same 22-trait build (`GOOD_BUILD`) pays this much tax over its lifetime:

| pathogen | global tax | section tax |
|---|---|---|
| bacteria | 139 | 45 |
| virus | 231 | 74 |
| fungus | 176 | 58 |

So the per-section rule is not a different shape of the same tax: it is a third of it, 94-157 DNA cheaper
on a build that costs 292. What that does to the game, rates as global / section:

| cell | precise | cadence | cadence − precise | shift |
|---|---|---|---|---|
| bacteria normal | 58.8 / 100.0 | 71.3 / 100.0 | +12.5 / 0.0 | +41.2 |
| virus normal | 59.8 / 84.8 | 58.0 / 83.0 | −1.8 / −1.8 | +25.0 |
| fungus normal | 47.5 / 100.0 | 53.8 / 100.0 | +6.3 / 0.0 | +52.5 |
| bacteria brutal | 93.3 / 100.0 | 95.5 / 100.0 | +2.3 / 0.0 | +6.7 |
| virus brutal | 87.3 / 100.0 | 88.0 / 100.0 | +0.8 / 0.0 | +12.7 |
| fungus brutal | 95.8 / 100.0 | 97.0 / 100.0 | +1.3 / 0.0 | +4.2 |

Every section cell but normal virus sits at 100%, so only that column can still say anything about
waiting — and there the arms stay tied (−1.8, p=0.49 under the section tax, −1.8, p=0.56 under the global
one).

Read plainly: **the scope is a difficulty lever, not a waiting lever.** Scoping the tax away lifts five
cells to 100% — fungus on normal by 52.5 points, bacteria on normal by 41.2, virus on brutal by 12.7 —
and the one cell it does not saturate loses its cadence payoff with it. The waiting payoff the global tax
shows (+12.5 / +6.3 / +2.3 on bacteria normal, fungus normal and bacteria brutal) exists because that tax
is *large*, and a per-section tax is a small one. It also says nothing about which rule a
player would prefer: 100% is not a cell, it is a ceiling, so the section rows cannot be read as a level.

## What that means

1. **The size is the difference, not the geometry.** The two rules are the same arithmetic, but scoping it
   cuts a real build's tax to a third, and that third is worth up to 52.5 win-rate points — an order of
   magnitude more than the geometry could ever be worth as a design detail.
2. **Their tax is small because their game charges for waiting elsewhere.** In Plague Inc. the clock
   charges for waiting — the cure advances and DNA sits in bubbles that must be clicked — so a +1 can be
   modest and still bind. Here DNA arrives on its own each day, so the tax is the only clock, and making
   it small does not make waiting cheap: it makes the game easy.
3. **What is worth borrowing is a gene, not the rule.** A Stasis-shaped gene (remove the global tax, pay
   in infectivity) is the one part of their model that translates without moving the level by tens of
   points: it is opt-in, it costs something else, and it changes a price the bot already pays, so its
   effect is measurable. Do not copy the per-section scope as a shipped rule on the strength of this
   comparison; on a small tax the sweeps cannot even tell the arms apart.
4. **What is not worth borrowing** is their gene magnitudes scaled up: our genes were worth up to +38
   win-rate points at launch and are now 1-4, and a multiplicative income gene cannot be made small at
   all (see the note above `GENES`).

## Sources checked

| source | what it holds | usable |
|---|---|---|
| `CaptGyrfalcon/Plague-Inc-Mathematical-Model-Digging` | decompiled C from `PlagueExternal.dll` (`DiseaseUpdate`, `AirTransfer`, `LandTransfer`, `SeaTransfer`, `LocalDiseaseUpdate`, `GetGeneticDriftCost`) plus `MemoryOffset/*.csv` struct layouts | **yes** for formulas, as facts; the repo has no licence, so no code is copied |
| `LittleYe233/PIStatsOverlay` (also Nexus mods #14) | patches reading the game's trait and disease fields (`TechDescPatch`, `DiseaseStatsPatch`, `CureProgressPatch`): the field names the game itself exposes (INF/SEV/LET, cure effect, transmission rates) | yes, as a map of their schema |
| `tkon99/plague-dash` | live dashboard mod: DNA per day, trait timeline with costs, cure race. Their version of what our sweeps do | yes, for what is measurable at all |
| `sschr15/plaguechanges` | Unity Mod Manager toggles (`AutoPopAll`, `AllowThings`, `DiseasePatches`): which knobs exist | yes, as an index |
| `9thCore/SCPlus`, `Andromeda606/plague-cli` | scenario-creator format: per-trait cost, effects, `requires`, `grid_position` | yes, if their trait tables are ever imported |
| `en.namu.wiki` (Genetic Code, infection paths) | the densest numeric trait tables found: cost plus effect per trait (e.g. Bird 1: +3 infectivity, +9 land, +1 mutation, 12 DNA) | yes, though Korean and unversioned |
| Steam "Ultimate Normal Guide", "advanced scenarios" guide | gene magnitudes (ATP +8, Darwinist ±0,4, Genetic Mimic +15% cure requirement, Base Oxidisation −0,1/−5%, Stasis −0,1 infectivity/−12,5% cure requirement) and engine scale (Air 1 = +9, Air 2 = +99, bioaerosol +20) | yes, as confirmation of the tables above |
| wiki.gg `?action=dbdata` | machine-readable page data per article | yes, for the wiki tables |
| `Reeyuki/PlagueIncEvolved` | a web build of the game (`Build/*.data.part00…14` plus wasm), not text data | no: a binary blob, and redistributing it is not ours to do |
| `danroxn/plague_vita` | PS Vita port of the Android build; needs your own APK | no |
| the wiki's `genes`/`govactions` Drive links | the original text dumps | no: 404, and the Wayback copy is only the viewer page |

The decompiled `GetGeneticDriftCost` is worth recording because it settles what Mega Brutal does and
nobody's prose states it: with genetic drift switched on, a trait costs

```
floor(((infected% + zombie%)² + 1) · cost · geneticDriftMax)
```

so the drift is **quadratic in the infected share**, not the linear ramp the wiki implies, and it is the
only cost rule in their game that depends on the state of the world rather than on what the player bought.
We model no drift at all: our surcharge is a function of the trait count alone (`complexitySurcharge`),
which is also why the `section` arm above measured a constant tax and not a curve.

## Their spread and cure, against ours

Taken from the two decompiled functions. `AirTransfer` is the seeding gate; `LocalDiseaseUpdate` does not
create infections itself (that is `DiseaseUpdate`) — it composes each country's infectiousness, applies the
border penalty and computes the research *priority* the cure is driven by. Read as formulae, not code.

**Air seeding.** They seed a country when

```
(source infected share × 100) · globalAirRate · airTransmission · rand · K  ≥  max(12 − targetInfectiousness/10, 1)
```

with `K = 1` on most days, `100` on 5% of days and `5000` on 1% of days (1%/100/5000 with different
breakpoints for one special plague). Ours, in `stepDay`:

```
airChance = targetAirport · (0.02 + 0.6 · worldShare^0.7) · (0.55 + air · 0.4) · (closedBorders ? 0.3 : 1) · travelDecay · vigilance
```

plus a sea term, rolled once per clean country per day. The differences that matter:

1. **Whose prevalence drives it.** Theirs reads the *source* country's infected share; ours reads the
   *world* share. So in their game a deep local outbreak exports, while here one well-infected country
   opens the world — the same asymmetry that makes our late game a race rather than a set of fires.
2. **Shape.** Theirs is a gate with heavy-tailed multipliers: usually impossible, occasionally
   certain. Ours is a smooth probability of roughly 0.02-0.12 a day per hub, so seeding starts as soon as
   the world has cases and never spikes. Their jackpot branches are what produce the "it jumped to
   Greenland on day 60" stories.
3. **The threshold moves with the strain.** `12 − targetInfectiousness/10` means a more infectious plague
   lowers its own entry bar, on top of the trait multiplier. Ours has one multiplier (`0.55 + air·0.4`)
   and no bar to lower.
4. **Borders.** Their function sets a border factor of 1.0 or 0.05 from a per-country flag and lets one
   trait multiply the 0.05 by three (15%); the flag's name is all the decompiled output gives, so which
   side is "closed" is an inference, but the 1 : 20 ratio and the trait's 3× are exact. Ours applies 0.3
   to the air gate alone and leaves internal contagion to the alert penalty (0.15 · alert/100) — a border
   closure here never touches the contagion curve itself.

**Infectiousness.** Both games assemble it per country, and both let the environment pick it apart: theirs
is `(global + local government bonuses) × average environmental effectiveness`, where that average is
taken over *every flag the country carries* (wealthy, poverty, urban, rural, hot, cold, humid, arid) with
weights 30/3/2/2/10/10/2/2. Ours multiplies one climate factor — `0.7 + 0.2·cold` or `0.68 + 0.21·heat`,
plus `0.05·env` — and a humidity term (air or water × 0.045). Theirs averages, ours picks; theirs
punishes a country that is both rich and cold twice, ours only once.

**The cure.** This is the largest structural difference of the three. They have no global clock: each
country computes a priority

```
min(100, (((infectedShare² · 1.5 · (S/(S+30))²) + S²/1e5 + rand · deadShare·3/(deadShare+0.3)) · importance) · (96 + difficultyVariable) + bonus)
```

so research is quadratic in the *local* infected share, quadratic in a severity ratio, saturating in the
dead share, and multiplied by how important the country is; one plague type carries 86 there instead of
96, a ~10% slower cure by priority alone. Ours is one clock that detection starts,
`rate = (0.0015 + 0·severity) · ramp(day/220) · (0.24 + 0.9·capacityStock) · effort · drugFactor ·
cureSpeed · cureResist`, where `effort` is the world average of the same per-country priority (floor
0.4) rather than 1, and the difficulty lever is `cureSpeed` **0.7 / 4.85 / 8.4** — a factor of twelve
between casual and brutal. Theirs puts difficulty inside a 96-point priority constant, so its levels are a nudge
by comparison. And `RESEARCH.severity` is **0** in the shipped build: severity buys nothing against the
cure here, while there it is the second-largest term.

What that implies for our tables: our difficulty is carried mostly by the cure clock, theirs by spread and
priorities; and our research does not care how bad the disease looks, so a severity-heavy build pays the
spread and alert costs without ever speeding the cure.

### Measured: per-region priority as a cure driver

Built first as an arm (`--cure=priority`, now the shipped default in `priorityFactor` in `sim.ts`), with
the region score taken from the formula above and the world figure weighted by wealth times healthy population — the same weight the
capacity stock already uses, so 50 is the neutral point. Two floors, because the floor and the shape turn
out to be different questions:

```
npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa --seeds=200 --cure=global,priority --research-base=0.0006
npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa --seeds=200 --cure=global,priority --research-base=0.0006 --cure-floor=1
```

| cell | global precise / cadence | priority, floor 0.4 | priority, floor 1.0 | cadence − precise: global / 0.4 / 1.0 |
|---|---|---|---|---|
| bacteria normal | 60.3 / 72.3 | 100.0 | 59.5 | +12.0 / +0.0 / +12.0 |
| virus normal | 60.8 / 58.8 | 100.0 | 60.3 | −2.0 / +0.0 / −2.0 |
| fungus normal | 49.8 / 56.5 | 100.0 | 48.5 | +6.8 / +0.0 / +6.5 |
| bacteria brutal | 94.0 / 96.0 | 100.0 | 93.5 | +2.0 / +0.0 / +2.3 |
| virus brutal | 89.8 / 89.5 | 100.0 | 88.5 | −0.3 / +0.0 / +0.5 |
| fungus brutal | 96.8 / 97.8 | 100.0 | 96.5 | +1.0 / +0.0 / +1.0 |

The 0.4 floor is the faithful reading — a world that has not noticed the outbreak funds research at 40%
of the stock — and it is not a shape change at all: it is a clock about 2.5× slower, which lifts five cells
to 100% (+3.3 to +50.2, all p<0.001) and zeroes the waiting payoff by saturation, exactly as the section
tax did. With the floor at 1 the arm only ever *adds* effort once a region is badly hit, and then the shape
is nearly a no-op: levels move by −0.3 to −1.5 points (only fungus normal is significant, p=0.03) and the
cadence payoff moves by −0.3 to +0.8, every cell noise.

That is not a failed measurement, it is the reason the quadratic matters. Their priority is squared in the
local infected share, so it stays near the neutral point until a country is well past half infected — which
in our runs happens after the cure is already decided, so the world average barely leaves 1.05-1.2. Their
model feels like research accelerating because the budget is spread over countries with their own cure
requirement, not because that quadratic surprises a player late.

So: per-region priority is worth adopting only if we also want the "40% until the world notices" brake, and
that is a level decision that needs the base rate re-tuned underneath it — not a free realism upgrade. As a
pure reallocation of effort it buys between −1.5 and +0.8 points. The re-derivation is below.

### Re-calibrated: keeping the brake and buying the table back

Turning the cure knob to compensate is not a dial. `RESEARCH.base` moves the whole clock, so a ladder at 40
seeds (two origins, genes, floor 0.4) with the shipped `cure.speed` shows a cliff:

| base | normal precise bacteria / virus / fungus | brutal precise bacteria / virus / fungus |
|---|---|---|
| 0.0012 (×2) | 93.3 / 81.7 / 92.5 | 100 / 100 / 100 |
| **0.0015 (×2.5)** | **73.8 / 62.5 / 55.0** | **91.3 / 96.3 / 93.8** |
| 0.0018 (×3) | 33.8 / 25.0 / 0.0 | 48.8 / 22.5 / 66.3 |
| 0.0021 (×3.5) | 6.3 / 7.5 / 0.0 | 12.5 / 0.0 / 0.0 |

`TABLE` is 73.5 / 59.5 / 55.8 and 95.3 / 89.8 / 95.3, so ×2.5 is the calibration and ±20% around it is a
40-point error. The brake costs exactly its inverse: a clock that runs at 40% until the world notices needs
a base 2.5× larger to reach the same level, and there is no slack in between.

`cure.speed` must **not** move with it, and that is a measurement, not a preference. Two variants at the
same base, 40 seeds, normal precise bacteria / virus / fungus: `5.2 / 8.0` gives 57.5 / 46.3 / 25.0 (its
normal column overshoots by 16-31 points) and `4.6 / 8.8` gives 78.8 / 67.5 / 63.7 (brutal drops to
86.3 / 87.5 / 90.0). The shipped 4.85 / 8.4 is the only pair that leaves both columns where they belong, so
the re-derivation is one constant: `RESEARCH.base` 0.0006 → 0.0015.

At 200 seeds per origin with the reference genes, the calibrated priority arm against `TABLE` (precise),
`PLAY` (cadence) and the shipped human column:

| cell | precise (TABLE) | cadence (PLAY) | human (shipped) |
|---|---|---|---|
| bacteria normal | 72.8 (73.5) | 75.0 (76.8) | 59.5 (61.0) |
| virus normal | 58.0 (59.5) | 55.8 (56.5) | 50.0 (50.5) |
| fungus normal | 53.8 (55.8) | 61.5 (64.0) | 60.8 (63.2) |
| bacteria brutal | 94.5 (95.3) | 97.3 (98.0) | 97.0 (98.0) |
| virus brutal | 88.8 (89.8) | 92.0 (92.3) | 93.8 (95.3) |
| fungus brutal | 94.5 (95.3) | 95.5 (96.5) | 89.0 (91.0) |

Every cell is within 2.5 points of both references, and the human column stays a handicap where it was one
(normal bacteria −15.5 against cadence, p<0.001; brutal fungus −6.5, p<0.001). **The cadence payoff
survives**: +2.3 / −2.3 / +7.8 on normal and +2.8 / +3.3 / +1.0 on brutal, against +3.3 / −3.0 / +8.2 and
+2.7 / +2.5 / +1.2 under the flat stock. The payoff was never gone; at the flat stock's base rate the
*level* had run to 100% and the two arms could no longer disagree. Only the significance thins: normal
bacteria's +2.3 is p=0.45 where the flat stock's +3.3 was p<0.001.

The cure axis itself still works underneath: `npm run balance:treatment -- --axis=rescue --muls=1,0.95,0.9
--cure-mode=priority --research-base=0.0015 --genes=atp,teracyte,aerocyte,aquacyte` reproduces the shipped
shape — normal fungus +11.7 at ×0.95 and +23.3 at ×0.9 against bacteria's +8.3 and virus's +3.3, brutal
flat — so treatment is still the lever that moves fungus most.

**Shipped.** The model buys realism (research waits for the outbreak) at the price of a knife-edge
calibration — one constant, 2.5× the flat stock's, with ±20% being a 40-point error — and it makes the cure
respond to prevalence, which is a feedback loop no sweep has yet stress-tested under a gene loadout other
than the reference one. So `RESEARCH.base` is 0.0015 and `cureMode` defaults to `priority`, and the rows
above are what `TABLE`, `PLAY` and `MEASURED` in `scripts/lib/table.mjs` now record:

```
npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa --seeds=200 --genes=atp,teracyte,aerocyte,aquacyte
```

needs no flag for the shipped rule; `--cure=global --research-base=0.0006` is the flat stock every earlier
section of this document was measured under.

### The knife edge is the clock, not the genes

The calibration was chosen against `TABLE`, which is recorded with `REFERENCE_GENES`, so the obvious
objection is that 0.0015 is fitted to one loadout. The same ladder without genes, 200 seeds over westafrica
and usa, priority cure at floor 0.4, precise arm (`npm run balance:gap -- --difficulty=normal,brutal
--origins=westafrica,usa --seeds=200 --cure=priority --cure-floor=0.4 --research-base=<base>`, no `--genes`):

| base | normal bacteria / virus / fungus | brutal bacteria / virus / fungus |
|---|---|---|
| 0.0012 | 90.8 / 81.8 / 91.0 | 100 / 99.5 / 100 |
| **0.0015** | **58.8 / 59.8 / 47.5** | **93.3 / 87.3 / 95.8** |
| 0.0018 | 23.3 / 28.0 / 26.0 | 42.8 / 22.8 / 55.8 |

Two things follow. First, the fit is not a gene artefact: at 0.0015 the gene-free cells sit within five points
of the gene-free table (63.5 / 59.0 / 48.8 and 91.5 / 88.5 / 94.8, the pre-gene targets `table.mjs` still
records), in the same direction as with genes. Second, the slope does not soften without genes. On normal the
±20% window spans 67.5 / 53.8 / 65.0 points, and on brutal 57.2 / 76.7 / 40.7 — against roughly 60 / 55 / 92
and 40 / 37 / 55 with the reference loadout at 40 seeds. The edge belongs to `RESEARCH.base` and the 0.4
floor, not to the gene loadout, so a gene unlock that shifts the level by five points does not buy slack
here; it moves the whole column off the table instead.

The cadence payoff survives the loadout change too, and is larger on normal bacteria: +12.5 (p<0.001) against
+2.3 with genes, then −1.8 and +6.3 on normal, and +2.3 / +0.8 / +1.3 on brutal. The human column is still a
handicap in the cells that were one (normal bacteria −11.3, brutal fungus −8.8, both p<0.001). At 0.0018 the
gene-free human row collapses to 0.0 / 0.3 / 0.5 on normal — the ladder's floor, and another reason the ±20%
upper end is not a safe operating point.
