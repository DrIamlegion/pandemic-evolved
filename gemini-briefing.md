# pandemic-evolved — briefing voor Gemini

Dit is één uploadbaar bestand met de context die nodig is om over dit project te
praten zonder de repository te lezen. Het bestaat uit drie delen:

1. **Stand van zaken** — waar het project nu staat, met de gemeten balanscijfers
   van beide stoelen (pathogeen en wereld), de regels die ze vasthouden, en de
   UI-ronde die sinds de vorige versie is afgerond.
2. **Projectcontract** (`AGENTS.md`) — opdrachten, werkwijze, conventies,
   inclusief de freeze-regel op de balans. Letterlijk gekopieerd.
3. **UI-status** (`docs/ui-status.md`) — schermen, componenten, stijl, spelregels
   voor de UI, de cure-modus en de punten die nog openstaan. Letterlijk
   gekopieerd.

Geef dit bestand als context mee en zeg erbij welke vraag je hebt. De delen 2 en 3
zijn letterlijk uit de repo gekopieerd; deel 1 is de samenvatting daarvan plus de
sweep-uitkomsten.

Status: 27 november 2026, na de tweede tactische pass. Alles groen: `npm run check`
exit 0 (**120/120** tests, `tsc -b` + build, gate **222/288** met elke cel `ok`), en
`npm run balance:cure` exit 0 met `idle` 0/24 in alle negen rijen en geen timeouts.
Start, open theatre, laboratorium en de uitslagkaarten zijn op 1024x640 en 1440x900
in Chromium gerenderd; `__uiAudit()` geeft `pass: true` op beide maten (geen
collisions, geen fails) en de nieuwsdesk meet 469/469 in zijn netwerkbalk.

## Wat er in deze versie veranderd is

- **De tweede tactische pass is afgerond.** Waar de eerste ronde de HUD, de
  kaart en de classic rail vlakte, trekt deze ronde dezelfde vormgeving door naar
  álles wat er nog stond: startscherm, theatre-chrome, laboratorium met de
  genenboom, nieuwsdesk en uitslagkaart. Overal één matte `--panel`-kaart,
  `1px solid var(--line)`, 6px radius, koper voor de ziekte, staal voor de wereld
  en de selectie, zonder glow, glas of hoekbeugels.
- **Startscherm is een briefing geworden.** De keuze voor de stoel staat nu
  bovenaan als twee kaarten met eigen accent (koper *The pathogen*, staal *The
  world*), pathogen- en difficulty-keuzes zijn kaarten met 16px padding, en er is
  precies één gevulde knop (*Begin Outbreak* / *Launch Response*) in een sticky
  voet. De kaart rechts is dezelfde vectorplaat, met de verkeerslanes uit en de
  kust één stap lichter omdat de plaat op briefingschaal staat.
- **De rest van de chrome is mat.** Hoekclusters, layout-/view-toggles,
  speed-chips, intel-pil en RESPONSE-strip delen dezelfde kaartstijl en de
  11px-labelvloer; de nieuwsdesk staat in de open layout nu boven de pauzebadge
  in plaats van eroverheen.
- **Lab en genenboom** hebben matte tegels: koper voor betaalbaar en gekocht,
  staal voor de geselecteerde cel, slate hairlines als prerequisite, en een
  dossier met 16px padding.
- **Nieuwsdesk en uitslagkaart** zijn nieuwskaart en resultaatkaart geworden:
  LIVE/DEVELOPING- en BREAKING-badges in staal of karmijn, een echte sluitknop,
  inkt-titel in plaats van de pathogenkleur, `--panel-2`-statblokken, rustige
  1.4px-sparklines en één gevulde actieknop met een sticky voet op korte
  vensters.
- **De balans is niet aangeraakt.** Gate nog steeds **222/288** en de
  cure-sweep identiek; de ronde raakte alleen `src/styles.css`,
  `src/components/*` en `docs/ui-status.md`. De suite staat op **120 tests** en
  blijft groen.
- **De live nieuwsdesk is nagemeten en één fout gerepareerd.** Beide paden zijn
  in de preview bewezen: een echte `200` van `gemini-3.5-flash` die de kop in de
  desk zette, en een echte `204` die netjes terugviel op de lokale bulletins.
  Daarbij bleek `useIntel` de edge te verbruiken op de render waarin er nog geen
  bulletin stond, waardoor de desk nooit vroeg om het verhaal dat in beeld was;
  dat is gerepareerd (§“De live nieuwsdesk” hieronder).
- **Deel 2 is ongewijzigd** (AGENTS.md is niet aangepast); **deel 3 is
  opnieuw letterlijk gekopieerd**: §3 heeft er een sectie “De tweede tactische
  pass” bij, de responsive-tabel een regel voor korte vensters, en §5 een punt 8
  met de nametingen.

---

# Deel 1 — Stand van zaken

## Wat het spel is

Een Plague Inc–achtig browserspel in React 19 + TypeScript + Vite, zonder backend.
De simulatie draait in de tab. Er zijn twee stoelen:

- **pathogeen-modus** (`mode === "pathogen"`): de speler is de ziekte, koopt
  traits met DNA, verspreidt en doodt; de wereld researcht tegen.
- **cure-modus** (`mode === "cure"`): de speler is de wereld, koopt laboratoria,
  vaccinatie en lockdowns met geld; de ziekte wordt door de klok gespeeld
  (`autoEvolve`).

Dezelfde simulatie bedient beide kanten: elke cure-hendel schrijft alleen naar
getallen die `stepDay` al leest (researchcapaciteit, immuniteit per land,
grensstatus). Er is geen tweede model.

## De harde grens: de pathogeen-gate

`npm run balance` (onderdeel van `npm run check`) vergelijkt elke cel met het
niveau dat diezelfde arm haalt (`GATE` in `scripts/lib/table.mjs`) en faalt alleen
onder de band van dat niveau. Stand, origin westafrica, 22-node build:

```
DIFFICULTY  PATHOGEN  WINS   DAYS      CURE AT WIN  LOST AT       GATE
casual      bacteria  40/40  237-325   4-7%         -             ok
casual      virus     40/40  183-277   4-6%         -             ok
casual      fungus    40/40  230-323   4-6%         -             ok
normal      bacteria  20/40  284-993   38-88%       93.06-94.99%  ok
normal      virus     20/40  209-535   51-82%       90.66-94.99%  ok
normal      fungus    17/40  290-1020  34-45%       92.05-94.97%  ok
brutal      bacteria  15/16  242-343   77-96%       94.82%        ok
brutal      virus     14/16  202-285   80-100%      83.86-94.98%  ok
brutal      fungus   16/16  260-339   71-95%       -             ok

222/288 runs won
Every cell is at or above its calibrated floor: losses inside the band are the
level, not a defect.
```

Die 222/288 is de gekalibreerde uitkomst, geen streefgetal: verliezen binnen de
band zijn het niveau. Elke wijziging voor de cure-kant staat daarom achter
`mode === "cure"` (de ziekte-AI, de passive klok, de nieuwe afloop), zodat dit pad
exact blijft zoals het is.

## De cure-balans, definitief

`npm run balance:cure`: 2 origins x 12 seeds = 24 runs per cel, 4 policies,
day cap 2000, de ziekte gespeeld door `autoEvolve`. Cijfers zijn
`WINS . gemiddelde dagen . gemiddelde dodentol`.

| difficulty | pathogen | idle | labs | vaccinate | mixed |
|---|---|---|---|---|---|
| casual | bacteria | 0/24 . 652d . 25% | 24/24 . 483d . 0% | 24/24 . 282d . 0% | 24/24 . 168d . 0% |
| casual | virus | 0/24 . 200d . 26% | 24/24 . 229d . 47% | 24/24 . 404d . 79% | 24/24 . 184d . 11% |
| casual | fungus | 0/24 . 466d . 25% | 24/24 . 386d . 0% | 24/24 . 283d . 0% | 24/24 . 178d . 0% |
| normal | bacteria | 0/24 . 652d . 25% | 24/24 . 458d . 0% | 24/24 . 239d . 0% | 24/24 . 143d . 0% |
| normal | virus | 0/24 . 201d . 26% | 24/24 . 123d . 0% | 24/24 . 170d . 8% | 24/24 . 96d . 0% |
| normal | fungus | 0/24 . 466d . 25% | 24/24 . 366d . 0% | 24/24 . 252d . 0% | 24/24 . 161d . 0% |
| brutal | bacteria | 0/24 . 625d . 25% | 24/24 . 394d . 0% | 24/24 . 928d . 10% | 24/24 . 234d . 0% |
| brutal | virus | 0/24 . 195d . 26% | 24/24 . 107d . 0% | 24/24 . 538d . 81% | 24/24 . 276d . 89% |
| brutal | fungus | 0/24 . 443d . 25% | 24/24 . 299d . 0% | 24/24 . 1068d . 41% | 24/24 . 255d . 8% |

- **`idle` wint nergens** en elke run is binnen 652 dagen beslist.
- **Geen enkele cel eindigt onbeslist op dag 2000** (TIMEOUT overal 0).
- **Elke gefinancierde policy wint overal 24/24.** De moeilijkheid zit in de
  prijs, niet in de uitkomst: casual stopt de golf bij 0-11% doden, brutal betaalt
  41% (vaccinatie op fungus) tot 89% (`mixed` op virus).
- De drie armen hebben elk een eigen karakter: `labs` is de snelle
  onderzoekslijn, `vaccinate` de langzame insluitlijn die op `eradication`
  afrondt, `mixed` de gebalanceerde.

## De vijf regels achter die tabel

Alle vijf staan in `src/game/sim.ts` / `src/game/cure.ts` en gelden alleen in
cure-modus.

1. **De ziekte speelt een plan, niet een prijslijst** (`autoEvolve`,
   `AUTO_REACH`/`AUTO_LETHAL`): eerst bereik, daarna de letale ladder. De klok
   spaart DNA voor de volgende trede in plaats van het aan vul-symptomen uit te
   geven.
2. **Een voorraad is geen programma** (`CURE_WORLD.passiveShare = 0.05`, gelezen
   via `GameState.responseSpent`): zonder een besteed miljoen loopt de klok op 5%.
3. **Uitbranden is geen overwinning** (`ERADICATION` vereist
   `responseSpent > 0`).
4. **Wie nooit antwoordt, heeft verloren** (`BURNOUT.deadShare = 0.25`): een
   wereld die niets uitgeeft en 25% doden laat vallen krijgt de kaart
   "Nobody answered".
5. **De last mile** (`CURE.latePush { afterCure: 75, share: 0.08, boost: 4 }`):
   zodra de kuur bestaat reikt dezelfde voorraad 4x verder.

## De UI: twee tactische passes

De interface is in twee rondes van "donker sci-fi dashboard" naar een rustig,
tactisch strategiescherm gegaan. De simulatie is daarbij niet aangeraakt; alleen
`src/styles.css`, `src/components/*`, de UI-harness/tests en `docs/ui-status.md`
zijn gewijzigd. De eerste ronde deed de HUD, de kaart en de classic rail; de
tweede deed de rest (start, theatre, lab, nieuws, uitslag) — die staat verderop
als **De tweede pass**.

**Palet en vorm.** `--bg #101317`, `--panel #171c22`, `--panel-2 #1e242c`,
`--line #2a323d`, `--line-soft #212832`, `--ink #f0f4f8`, `--muted #9aa7b4`,
`--t3 #6c7a89`, `--dna #e08244` (koper), `--holo #4b96e6` (staalblauw),
`--cure #3b82f6`, `--sev #e59a3c`, `--let #dc4c4c`, plus `--inf #5b9e7f` en
`--radius 6px`. Hoekbeugels, neon-glow, `backdrop-filter`, de cyaan regel onder de
HUD, het instrumentenraster op de labpagina en de
rollende scanlijn over de nieuwsinsert zijn weg. Panelen hebben één 1px-rand,
6px radius en 14-18px padding; labels hebben een 11px-ondergrens (de HUD houdt
zijn eigen compacte maten, want daar past 11px precies).

**De rail is drie kamers.** Bovenin een tablist Status / Actions / Region, daaronder
`.side-body` als enige scrollende laag. De rail opent op **Actions** — een run is
een operatie, niet een readout. Een run zet zijn origin meteen als `pickedRegion`
(de kaart tekent die selectie), maar dat is spelstaat en geen leesopdracht: de
autoswitch volgt alleen een klik die de speler daarna zelf doet en zet dan de
Region-tab met het dossier open.

| tab | pathogeen | wereld |
|---|---|---|
| Status | ziektekaart (stats, fear, compacte `BodyScan`, GENOME, labdeur) | Global Response met drie platte balken |
| Actions | OPERATIONS (vijf knoppen) + spore-knop | RESPONSE met de drie orders |
| Region | dossier van het gekozen land, of de hint dat je er een moet kiezen | idem |

**De drie orders.** Elke cure-hefboom is één solide kaart: de opdracht groot
(`FUND PROTOCOL`, `ROLL OUT DOSES`, `ENFORCE LOCKDOWN`), de rekening ernaast
(`$6.0M` / `$5.0M` / `$4.0M`), de boekingsregel (`FUND THE LABS`,
`VACCINATE TARGET`, `CLOSE BORDERS`) en wat het koopt (`+10 CAPACITY`,
`TARGET <land>`). Een geblokkeerde order is een mat paneel met de reden in amber.
Dezelfde woorden staan in de strip van de open layout, uit één module
(`src/components/cureCopy.ts`), zodat rail en theatre niet uit elkaar kunnen
lopen. Kosten en gates komen uit `CURE_ACTIONS`/`cureBlocked`; alleen de bewoording
woont in die module.

**De kaart is een vectorplaat.** Oceaan: radiaal verloop `#141b24` → `#0d1116`
met een graticule-patroon op `opacity: 0.06`. Land: `#1b222a` met een `#2c3642`
rand van 0.7px. Twee SVG-filters dragen de diepte: `#continentDepth`
(`feDropShadow` onder de kust plus een lichte binnenrand uit
`feMorphology`-erosie) en `#terrainRelief` (`feTurbulence`,
`baseFrequency 0.032`, vier octaven, belicht door een `feDistantLight` op
315°/52°) dat als `.map-terrain` met `soft-light` op `opacity: 0.15` over het land
ligt en door `#landClip` op dezelfde `LAND`-vorm wordt gesneden. Besmetting loopt
via `tintFor()` van koper `#e08244` naar gedempt karmijn `#dc4c4c` (doden trekken
de kleur sneller over dan besmettingen); selectie en hover blijven `#4b96e6`.
Lucht- en zeeroutes zijn haarlijnen van 0.8px met eigen `stroke-dasharray`, op
0.18 basisinkt, helderder waar verkeer of besmetting echt langs de lijn zit, en
een lane waarvan een eindpunt zijn grenzen sluit verdwijnt in zijn geheel.

**De tweede pass: de rest van de schermen.** Zelfde recept, vijf schermen:

- **Start.** Eén matte briefing (`--panel`, 26/24px padding, groepen op 16px).
  **Side** staat bovenaan als twee kaarten met eigen accent (koper `--dna` voor
  *The pathogen*, staal `--holo` voor *The world*; actief tekent het accent als
  inset-balk en kleurt de kop, zodat de kaart niet verspringt). Pathogen- en
  difficulty-keuzes zijn kaarten met 16px padding en `--radius`; scenario's en
  genen zijn matte chips. Er is precies één gevulde knop — **Begin Outbreak** in
  koper of **Launch Response** in `--cure` — in een sticky voet
  (`.setup-actions`, `position: sticky; bottom: -20px` met eigen
  `--panel`-vlak en hairline), zodat hij op 1024x640 in beeld blijft terwijl de
  briefing scrolt. De kaart rechts is dezelfde `MapView`; voor de briefing staan
  alleen de verkeerslanes uit (`.setup-map .traffic`) en is de kust één stap
  lichter (`#39434f`), omdat de plaat hier op ~600px staat. Hoveren kleurt het
  land koper: de klik is hier een keuze, geen dossier.
- **Theatre.** `.tc-card`, de layout-/view-toggles, de speed-chips en de
  intel-pil zijn één matte kaart (`--panel`, `1px solid var(--line)`, 6px, geen
  schaduw of doorkijk); `tc-strain-meta` en `tc-door-label` staan op de
  11px-vloer. De RESPONSE-strip houdt zijn hiërarchie (order, rekening,
  boekingsregel) met matte knoppen op `--panel-2` en een live order in
  `#1c3253`/`--cure`.
- **Laboratorium.** Pagina, kop en kloonbank zijn `--panel` met een hairline. De
  hexen zijn matte tegels (`#2a323d` rand, `--panel-2` binnenkant): betaalbaar
  koper met warme tegel, gekocht koper met warme gradient, geselecteerd staal
  (`--holo`) — dezelfde betekenis als op de kaart. Prerequisites zijn slate
  hairlines van 1.4px (gekoppeld koper, dood karmijn); de cyan gloed is weg. Het
  dossier is een paneel met 16px padding, 10px ritme en 11-11.5px tekst.
- **Nieuwsdesk.** Een nieuwskaart (`--panel`, `--radius`, `1px solid
  var(--line)`, `border-top: 2px solid var(--cure)`, bij breaking `--let`):
  netwerkbalk op `--panel-2` met een LIVE-badge (staal, bij breaking karmijn),
  een BREAKING/DEVELOPING-strap plus "WORLD DESK", een echte 26px-sluitknop en
  11px meta. De ring om de live-dot en de scanbaan zijn weg. In de open layout
  staat de desk op `bottom: calc(--tc-edge + --speed-btn + 43px)`, boven de
  pauzebadge en de speed-chips; eerst staken er twee amber randjes onderuit.
- **Uitslagkaart.** Neutraal scrim, één `--panel` met `--radius` en een hairline
  die de afloop draagt (koper bij winst, blauw bij verlies). De titel staat in
  inkt — de kleur van het pathogen kleurde de wereldwinst groen. De zes
  statblokken zijn `--panel-2`-cellen met 11px-labels en 18px-cijfers, de
  sparklines 1.4px rustige lijnen met een 11px-legenda, de acties matte panelen
  en er is één gevulde knop (**New outbreak**, koper of blauw). Op een kort
  venster scrollt de kaart maar de voet niet: `.end-foot` is sticky en houdt de
  knop in beeld. Er staan geen hoekbeugels op de kaart.

**Er is geen bitmapreliëf.** Er is kort een `public/world-relief.jpg` als
textuur onder de landvlakken gelegd; die is op verzoek volledig verwijderd
(bestand, `<image>`, clip en CSS). De kaart is nu 100% vector: geen externe
afbeelding, geen netwerkafhankelijkheid, en de reliëfstructuur komt uit het
SVG-filter hierboven.

**Meten in plaats van kijken.** `src/dev/uiAudit.ts` hangt in dev builds de
globals `__uiAudit()`, `__uiAuditClips()`, `__uiTooltips()`, `__uiAuditAll()`,
`__uiChromeSweep()`, `__uiClipSweep()`, `__uiHeights()`, `__uiTransition()` en
`__uiSelfTest()` aan het window. Daarmee zijn de
rail-indeling, de chrome-overlap en de tooltip-plaat op elke breedte uit
`TIP_WIDTHS` (1024 … 1600) en elke hoogte te controleren zonder te spelen.

## De live nieuwsdesk (Gemini, optioneel)

Boven de simulatie ligt een derde laag: `POST /api/intel` (Vite-plugin in
`vite.config.ts`, handler in `api/intel.ts`) stuurt een read-only snapshot naar
Gemini en krijgt één kort bulletin terug — `strap`, `headline`, `isBreaking`. De
simulatie merkt er niets van: geen sleutel, een traag model, een misvormd
antwoord of een duplicaat leiden allemaal tot `null`, en dan blijft het eigen
bulletin van de simulatie staan. De client vuurt alleen op een edge (nieuwe
mijlpaal, cure-trede, een land dat zijn grenzen sluit, de eerste massale
dodentol), hooguit één keer per `INTEL_COOLDOWN_MS` (20 s), met een harde
`INTEL_TIMEOUT_MS` van 3,5 s en daarna HTTP `204`.

Modelketen: `gemini-3.5-flash` → `gemini-3.8-flash` → `gemini-flash-latest`. De
eerste antwoordt; de derde is dood (`404 models/gemini-flash-latest is not found
for API version v1`) en staat er alleen als laatste vangnet. De sleutel woont in
`.env.local`, buiten de repo en buiten deze briefing.

Een uitgeputte sleutel is het enige geval dat niet geretryd mag worden: `429
RESOURCE_EXHAUSTED` is het budget van de account, niet een druk model. De SDK
kreeg daarom `retryOptions: { attempts: 1 }`, en een 429 gaat meteen terug als
`[intel] 204 (quota)` (79–146 ms gemeten) in plaats van pas op het 3,5 s-plafond als
`(deadline)`. Dat plafond blijft voor netwerk- en modelvertraging. De pil in de
theatre wrapt een kop van veertien woorden naar twee regels (`line-clamp: 2`,
geen ellips), zodat de live kop op 1024×640 niet meer wordt afgekapt: 348×49 px
in plaats van 203 px weggesneden tekst.

### Wat er in de preview gemeten is

| pad | wat er gebeurde |
|---|---|
| `200` (live) | `POST /api/intel → 200` in de browser, log `[intel] 200 (gemini-3.5-flash)`; de desk toonde strap `WORLD DESK` met de kop *“United States closes all international borders to stem FIXTURE virus spread”* boven de lokale regel *“Genetic drift: Nausea appeared without warning.”* — de live kop verving de kop, de simulatie bleef eronder staan |
| `204` (geforceerd) | tweede dev-server op poort 5210 met een opzettelijk ongeldige sleutel, zodat de route een echte `204` gaf zonder `.env.local` te wijzigen: `status=204`, lege body, 1,28 s. Acht bulletins toonden exact de simulatie-tekst (`headline === [role=status]`), de pil bleef `warn`/`bad` en nooit `good` |
| `204` tijdens een run (5200) | de lokale kop bleef staan terwijl de 204's binnenkwamen: geen lege regel, geen flikkering |
| `204` (quota, na de fix) | `POST /api/intel → 204` in **79–146 ms**, log `[intel] 204 (quota)`, lege body — de SDK retry't de 429 niet meer mee (`httpOptions.retryOptions.attempts: 1`) |
| pil met gemockte `200` | kop van 14 woorden in `.tc-news-text.good`: 1024×640 → 348×49 px (twee regels), 1440×900 → 550×34 px (één regel), `scrollWidth == clientWidth`, geen overlap met de hoekclusters, de toggles of `.tc-cure-bar`, `__uiAudit()` `pass: true` op beide maten en beide stoelen |

### De fout die de meting blootlegde

`useBulletin` schrijft zijn verhaal één render later dan het moment waarop
`st.news` verschuift. `useIntel` verbruikte de edge op die eerste render — waarin
er nog géén bulletin op het scherm stond — en vroeg de desk dus nooit om het
verhaal dat de speler zag. De fix houdt de cursor vast tot het verhaal getoond is
en antwoordt alleen terwijl de desk het nieuwste bulletin toont
(`bulletin.id === st.news[0].id`); daarna vroeg de desk netjes per bulletin, en
de 204's kwamen één per bulletin binnen. `intelCursor`/`intelEdge`, de cooldown en
de attach-guard (`visible.current !== id`) bleven ongewijzigd; geen
simulatie- of balansbestand is aangeraakt. `npm test` en `npm run build` zijn
groen na de fix.

## Waar de knoppen staan

| wat | bestand |
|---|---|
| ziekte-plan, passive factor, aflopen | `src/game/sim.ts` (`autoEvolve`, `AUTO_REACH`, `AUTO_LETHAL`, `stepDay`, het einde-blok) |
| purse, prijzen, `CURE_WORLD`, `BURNOUT`, `ERADICATION` | `src/game/cure.ts` (elk met de meting in het commentaar) |
| de sweep en de gemeten tabel | `scripts/cure-sweep.mjs` (`npm run balance:cure`) |
| de gate | `scripts/lib/table.mjs` (`GATE`, 222/288) |
| de freeze-regel | `AGENTS.md`, onder `## Conventions` |
| de rail met de drie kamers | `src/components/SidePanel.tsx` |
| de order-bewoording voor rail én strip | `src/components/cureCopy.ts` |
| de kaart (reliëf, kleuren, routes) | `src/components/MapView.tsx` + `src/styles.css` |
| het startscherm (briefing, side-keuze, één CTA) | `src/components/StartScreen.tsx` |
| de uitslagkaart en zijn sticky voet | `src/components/EndScreen.tsx` |
| de nieuwsdesk (badges, sluitknop, footage) | `src/components/NewsReport.tsx` |
| genenboom en kloonbank | `src/components/GenomeLattice.tsx`, `src/components/LabBench.tsx` |
| de render-tests van de rail | `scripts/ui.test.mjs` + `scripts/ui-harness.tsx` |
| de dev-audit | `src/dev/uiAudit.ts` (`__uiAudit`, `__uiTooltips`) |

## Wat nog open is (en bewust niet aangeraakt)

De balans is bevroren. Open punten zijn ontwerp, geen constanten:

- Brutal virus blijft de duurste overwinning (28% / 81% / 89% doden); dat is een
  legitieme brutal-uitkomst, geen fout.
- Vaccineren zonder labs is met opzet een langzame overwinning (1068 dagen op
  fungus): het sluit in, het onderzoekt niet.
- De HUD staat op 1024 dicht op elkaar; de labels zijn 11px met tracking en de
  balk past precies. Herverdelen zou een ontwerpkeuze zijn, geen fix.
- De rail-body is de scrollende laag: op 1024x640 past de Status-kamer van een
  virus precies (502px in 502px); een staat met meer orgaankolommen scrolt een
  paar pixels.
- De DNA-bubbel is in de gebruikte fixtures nooit verschenen, dus dat klikpad is
  niet live aangeklikt (de code is niet gewijzigd).
- De briefing op het startscherm is hoger dan 900px en scrolt daarom; de
  startknop blijft gepind. Dat is de prijs van de ruimere kaarten (16px padding);
  de vorige compacte versie paste wel, maar op 10px-labels.
- De `eradication`-kaart is niet apart gerenderd: hij is dezelfde winstkaart als
  "The cure holds" en verschilt alleen in kicker en titel, die door
  `scripts/features.test.mjs` worden gecontroleerd. `collapse`, `cure` en
  `burnout` zijn wel op scherm bekeken.
- De anatomieplaat (`BodyScan`) en de DNA-helix houden hun eigen ornamenten; die
  horen bij het specimen, niet bij de chrome, en zijn in deze ronde niet
  aangeraakt.
- De intel-pil in de theatre (`.tc-news-text.good`) is nu wél met live tekst
  gezien: met een gemockte `200` (de sleutel staat nog op 429) op beide stoelen
  en op beide maten, zonder afkapping en zonder overlap (§“De live nieuwsdesk”).
- Een `429 RESOURCE_EXHAUSTED` kost geen wachttijd meer. De handler vraagt de SDK
  om één poging (`retryOptions: { attempts: 1 }`) en beantwoordt de 429 direct als
  `[intel] 204 (quota)`; gemeten **79–146 ms** in plaats van de 3,507–3,515 ms die
  de vijf SDK-retries eerder opslokten. Het 3,5 s-plafond staat er nog voor netwerk-
  en modelvertraging, en de modelketen is de enige retry die overblijft.

Verificatie na elke wijziging: `npm test`, `npm run build`, `npm run check`
(inclusief de 222/288-gate) en `npm run balance:cure` (geen timeouts, `idle`
verliest, actieve policies winnen). Voor de UI daarnaast:
`node --test scripts/ui.test.mjs` en in de browser `__uiAudit()` +
`__uiTooltips([1024, 1440])`.

---

# Deel 2 — Projectcontract (AGENTS.md, letterlijk)

# pandemic-evolved

A Plague Inc–style browser game: React 19 + TypeScript + Vite, no backend. The
simulation runs in the tab; the screens read it.

## Commands

```bash
npm run dev     # vite dev server
npm run build   # tsc -b && vite build — the type check is part of the build
npm test        # the node:test suites in scripts/
npm run check   # test + build + the balance sweep
```

`npm run balance:<study>` (spread, lethality, treatment, traits, quota, clones,
care, walkover, probe, gap) runs one sweep per tuning axis; move a constant with a
sweep behind it, not on feel. `npm test` and `npm run build` before calling work
done.

`npm run balance` — the sweep inside `npm run check` — is a gate on calibration, not a
golden path: each cell is compared with the level that same arm reaches (`GATE` in
`scripts/lib/table.mjs`) and fails only below that level's band, so a losing seed on
normal is the calibrated result and not a red check.

## Reviewing a state without playing to it

`src/game/fixture.ts` reads a whole run out of the query string:

```
?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal
```

The run is fast-forwarded that many days and left paused; add `play=1` to keep it
running. The app and `scripts/replay.test.mjs` both replay through `replayFixture`,
so a link cannot mean one thing on screen and another in the suite.

## Layout

- `src/game/` — the run: `sim.ts` (`stepDay`), `types.ts`, `evolution.ts` (traits,
  pathogens, difficulties), `regions.ts` / `map.ts`, `format.ts`. No React import.
- `src/components/` — the screens; `App.tsx` composes them.
- `src/news/footage.ts` — which clip belongs to which kind of bulletin.
- `scripts/` — `*.test.mjs`, `*-harness.tsx` (they render the real components), sweeps.
- `public/` — served at the root (`/body-scan.webp`, `/news/…`).

## Conventions

- **The simulation decides; the UI never reads prose.** `milestone` and `topic` are
  set where the event is created (`pushMilestone` in `src/game/sim.ts`); components
  print `text` and branch on those flags, never on wording.
- **The run is a function of its seed and day count.** `Math.random` appears once,
  to pick a seed for a run given none; no clock is read for gameplay
  (`performance.now` only stamps bubbles). `scripts/replay.test.mjs` holds it.
- **Comments argue; they do not narrate.** Where a constant was tuned, name the
  sweep that measured it — the detection comment in `sim.ts` cites
  `npm run balance:treatment -- --axis=detection`.
- **Types are strict** (`strict`, `noUnusedLocals`, `noUnusedParameters`): delete the
  unused code, do not relax the flag.
- **Tests render the real thing**: the harnesses mount actual components, so a
  screen can only pass by rendering correctly.
- **Balance is frozen:** Do not tune simulation constants unless explicitly requested; keep the 222/288 gate and cure sweep green.
- **Footage** in `public/news/`: 1280×720, ~700 KB, no audio track, `moov` ahead of
  `mdat`, each clip beside a `.webp` still of the same name (the poster is derived
  from the clip name in `src/news/footage.ts`). Raw exports are masters in
  `.media-source/`, which is gitignored.
- `/*.png` in the root is gitignored review material, not project assets.
- Vite's ">500 kB chunk" warning (the 1.3 MB index chunk) is expected.
- No git repository here: no branch, commit or diff to consult.

---

# Deel 3 — UI-status (docs/ui-status.md, letterlijk)

# pandemic-evolved — UI-status

*Schermen, componenten, stijl en de scheiding tussen simulatie en beeld. Status per 27 november 2026.*

Dit document beschrijft de gebruikersinterface van het spel: welke schermen er zijn en hoe `App.tsx`
ertussen schakelt, wat elk component doet en welke staat het uit `src/game/` leest, hoe de lay-out en
de responsive opzet in elkaar zitten, welke regels de UI moet respecteren, en wat er van cure-modus
in de UI staat — inclusief wat er bewust nog niet is. Het is bedoeld om zonder de repository te lezen
te begrijpen hoe het scherm werkt. De punten die dit document eerder als openstaand noteerde en nu
gesloten zijn — het wereldcijfer in het regiocolossier, de ongeteste cure-eindkaart, de
pathogen-blurb op de wereldstoel, de ziektekaart bovenaan de cure-rail en de cure-acties in de open
layout — staan met hun oplossing in sectie 5.

---

## 1. Schermarchitectuur & flow

De app kent vijf schermen plus drie overlay-lagen. `App.tsx` is de enige plek die beslist welk scherm
je ziet; de componenten eronder krijgen staat en callbacks en lezen zelf niets uit de URL of opslag.

| Scherm | Wanneer | Wat je ziet | Hoe je er komt / weggaat |
|---|---|---|---|
| **Startscherm** | `gameRef.current === null` | Twee kolommen: loadout-paneel (424px) links, wereldkaart rechts | Eerste lading, of "New outbreak" op het eindscherm |
| **Wereld, classic** | run bezig, `layout === "classic"`, `page === "world"` | HUD-balk (78px), kaart met SYS-chip, legenda, nieuwsdesk en pauzebadge, rail (396px), ticker onder de kaart | Standaard na "Begin outbreak"; `L` wisselt naar open |
| **Wereld, open (theatre)** | run bezig, `layout === "open"` | Full-bleed kaart met vier hoekclusters, intel-regel onderin, twee toggles bovenin; géén rail en géén ticker. In een cure-run komt daar de RESPONSE-strip in het onderste-rechtercluster bij | `L`, of de layout-knop in de HUD |
| **Laboratorium** | `page === "lab"` én `mode !== "cure"` | Eigen pagina met `#lab`: kop met "CLOCK HELD", pagina-nav, DNA; daaronder de evolutieboom, dossiers en (bij een virus) de kloonbank | `E`, de deur in de rail, de DNA-kaart in de theatre, of `#lab` in de URL; `Esc` of de WORLD-tab gaat terug |
| **Eindscherm** | `st.phase === "won"` of `"lost"` | Modale resultaatkaart over een verduisterde wereld: titel, stats, grafiek, deel-links, "New outbreak" | Verschijnt zodra de run eindigt; alleen via "New outbreak" weg |
| **Replay-banner** (overlay) | `replaying === true` | Strip met "REPLAY" en één STOP-knop | "Watch replay" op het eindscherm; STOP of een nieuwe uitbraak |
| **Nieuwsdesk** (overlay) | er is een bulletin | GNN-insert met footage, kop en cijfers | Elke `milestone`; sluit met × of na 7 s |
| **Live region** (onzichtbaar) | altijd | Eén sr-only `role="status"`-regel | — |

### De schakelaar in `App.tsx`

`App.tsx` (519 regels) houdt de run in een `useRef` (`gameRef`) en dwingt renders af met een
`useReducer`-teller (`bump`). De volgorde van de takken is de schermhiërarchie:

1. **Geen run** → `<StartScreen onStart={handleStart} focusTitle={restartedRef.current} />`.
2. **Laboratoriumpagina** (`page === "lab" && st.mode !== "cure"`) → `.lab-screen` met eigen kop en
   `<SidePanel variant="lab">`. Deze tak staat vóór de layouttak, dus het lab is een pagina, geen
   overlay, in beide layouts.
3. **Open layout** (`layout === "open"`) → `.game game-open` met `.theatre`, `<TheatreChrome>`,
   de layout-/view-toggles, `<NewsReport>` en de pauzebadge. Geen `<SidePanel>`, geen `<NewsTicker>`.
4. **Classic** (else) → `<TopBar>`, `.stage` met kaart, SYS-chip, `<MapLegend>`, `<NewsReport>`,
   pauzebadge en `<SidePanel>`, daaronder `<NewsTicker>`.

Het eindscherm wordt in beide wereldlayouts als laatste broer getekend; de wereld eronder krijgt
`inert` zodra `runOver` waar is, zodat Tab niet in de kaart, de rail of de chrome kan lopen.

Lokale staat in `App.tsx`:

| Staat | Type | Bron / effect |
|---|---|---|
| `speed` | `0 \| 1 \| 2 \| 3` | Klok; `SPEED_MS = [0, 2000, 950, 450]`, interval 120 ms, maximaal 24 dagen per tik |
| `selected` | `string \| null` | Aangeklikt land; opnieuw klikken deselecteert |
| `layout` | `"classic" \| "open"` | `localStorage["pandemic.layout"]`; wisselen naar classic zet `page` op world |
| `page` | `"world" \| "lab"` | Gesynchroniseerd met `location.hash === "#lab"` (push + `hashchange`) |
| `replaying` | `boolean` | Zet een run opnieuw op met dezelfde seed en speelt `moves` af op hun dag |
| `unlocked` | `string[]` | Eenmalig gevuld door `recordWin` als de run eindigt |

De klok stopt met simuleren zodra `page === "lab"`: de laboratoriumpagina "houdt de klok" en heeft
geen kaartbesturing. `openLab()` leest eerst de knop waar de focus stond (`data-lab-door`) en geeft
die bij terugkomst terug, omdat de wereld intussen is ge-unmount.

### Toetsenbord en URL

| Invoer | Werking |
|---|---|
| `Space` | Pauze / hervat (0 ↔ 1) |
| `1` `2` `3` | Snelheid 1×, 2×, 3× |
| `0` | Pauze |
| `L` | Classic ↔ open layout |
| `E` | Laboratorium openen (niet in cure-modus) |
| `Esc` | Alleen op de labpagina: terug naar de wereld |
| Pijltjes in de kaart | Roving cursor tussen regio's (45°-kegel, off-axis dubbel geteld) |

Een state is zonder spelen te bekijken via de query string (`src/game/fixture.ts`), die app en
testsuite via dezelfde `replayFixture` afspelen:

```
?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal&scenario=fakenews&mode=cure
```

`seed` is verplicht, `day` wordt op 500 geclampt, en zonder `play=1` start de run gepauzeerd
(`speed = 0`). Het eindscherm bouwt uit dezelfde functie de deel- en uitdaaglinks (`shareUrl`,
`challengeUrl`), zodat een gedeelde link altijd een state is die de app kan reproduceren.

---

## 2. Componenten-overzicht

`src/components/` bevat 19 componenten en 3 hulpbronnen. Alles leest `GameState` of afgeleide cijfers
en krijgt callbacks; geen enkel component start zelf een run, leest de klok of schrijft opslag.

| Bestand | Verantwoordelijkheid | Leest uit `src/game/` (en elders) | Acties van de speler |
|---|---|---|---|
| `StartScreen.tsx` | Loadout: strainnaam, pathogeen, **side**, difficulty, scenario (incl. Fake News-manifest), genen, wereld/seed, origin op de kaart; "Begin outbreak" | `PATHOGENS`, `DIFFICULTIES`, `GENES`/`GENE_SLOTS`, `SCENARIOS`, `MANIFESTO_*`, `REGION_BY_ID`, `dailySeed`/`dailyLabel`, `progress` (localStorage) | Naam typen, pathogeen/difficulty/scenario/gen kiezen, topic/motive/blame kiezen, Random of Daily, land op de kaart kiezen, starten |
| `TopBar.tsx` | HUD in classic: merk, strain, DNA **of** FUNDS, dag/datum, infected, dead, cure/detectie + research capacity, snelheid en layout-toggle | `detectionRisk`, `gameDate`, `fmtCount`, `DIFFICULTIES`, `PATHOGENS`, `Totals` | Snelheid 0–3, layout |
| `TheatreChrome.tsx` | Chrome in de open layout: vier hoekclusters (strain, travel/alert/threat, DNA-deur of FUNDS, cure, speed, dead) plus één intel-regel, en op de wereldstoel de RESPONSE-strip met de drie hefbomen | `detectionRisk`, `travelFactor`, `READOUT_HELP`, `CURE_ACTIONS`/`cureBlocked` | Snelheid, labdeur (pathogeen), help-tips openen, cure-hefboom kiezen (wereld) |
| `MapView.tsx` (+ `MapLegend`) | Plat SVG-wereldbeeld (viewBox 1000×520): infectie-tint + spikkel, lucht-/zeeroutes met bewegende glyphs, statusglyphs (sealed/collapse), cure-membraan, DNA-bubbels, tooltip, toetsenbordcursor; `MapLegend` toont de rampe, tellingen, travel window en regionale alert | `STATE`/`REGION_BY_ID`, `everInfected`, `fillFor/fillOpacityFor`, `ROUTES`, `tooltipLines`, `TIP_*`, `Bubble` | Regio kiezen (ook Enter/Spatie), pijltjes navigeren, bubbel rapen |
| `SidePanel.tsx` | De rail én de labpagina. Rail: drie tabs — **Status** (ziektekaart met stats, fear en compacte `BodyScan` op de pathogenstoel, of het **Global Response**-paneel op de wereldstoel; op de pathogenstoel ook de genome-samenvatting en de labdeur), **Actions** (**OPERATIONS** plus de spore-knop, of **RESPONSE** op de wereldstoel) en **Region** (het dossier van het gekozen land, of de hint dat je er een moet kiezen). Een klik op de kaart schakelt naar Region. Lab: kloonbank (virus), tabs, complexiteit, `GenomeLattice` met dossier | `NODES`, `nodeCost`, `complexitySurcharge`, `isClosedOn`, `CLONE_IDS`, `OPERATIONS`/`opCost`/`operationBlocked`, `CURE_ACTIONS`/`cureBlocked`, `governmentResponse`, `globalFearPenalty`, `refundFor`-pad via props | Tabs wisselen, trait kopen/verkopen, operatie of cure-hefboom kiezen, spore afvuren, kloon maken, lab openen |
| `GenomeLattice.tsx` | Hex-honeycomb van traits met prerequisite-lijnen en een dossierpaneel; klik op een betaalbare cel koopt hem | `layoutLattice`, `blockedBy`, `nodeCost`, `isLocked`, `refundFor`, `st.purchased`, `st.dna`, `st.pathogen`, `st.taxScope` | Hover/focus voor dossier, klik om te evolueren, "DEVOLVE" in het dossier |
| `LabBench.tsx` | Kloonbank voor een virus: micrograaf, DNA-plaat, readouts, één aankoopknop; toont waarom de bank dicht is (`closedOn`) | `CLONE_IDS`, `CLONE_INFECTIVITY`, `MicroscopeView` | Kloon kopen, micrograaf-lysis forceren, helix unzippen |
| `MicroscopeView.tsx` | Live micrograaf (`/micrograph.jpg`) met één infectiecyclus in CSS | — | Klik: lysis forceren |
| `BodyScan.tsx` | Anatomische plaat (`/body-scan.webp`): ademhaling, hartslag, scanband en oplichtende orgaanzones per gekocht symptoom | `purchased` (7 zones) | — (alleen lezen) |
| `DnaHelix.tsx` | DNA-plaat: 11 rungs lichten op tot 260 DNA; leunt met de cursor en unzipt op klik | `dna` | Klik: decoratieve unzip |
| `FearMeter.tsx` | Generieke meter "−N% contact" | `label`, `value`, `note`, `highlight` | — |
| `NewsReport.tsx` | GNN-nieuwsdesk (portaal): bug, LIVE, datum, footage per `topic`+`id`, kop, infected/dead/cure, sluitknop; `breaking` bij >1% dood of cure ≥ 50% | `st.news[0]`-bulletin, `totals`, `st.cure`, `newsClipFor` | Sluiten (×), focus teruggeven aan de oorsprong |
| `NewsTicker.tsx` | INTEL-strip: max 4 regels, meet hoeveel er passen, kapt de volgende regel met ellipsis; archieflijnen alleen in Fake News | `NewsItem[]`, `kind`, `archive` | Hover op een afgekapte regel voor de volledige tekst |
| `Sparklines.tsx` | Drie curves (infected, dead, cure) over de hele run, samen genormaliseerd | `st.history`, populatie | — |
| `EndScreen.tsx` | Modale resultaatkaart (portaal): titel/kicker per zijde en `ending`, stats, sparklines, challenge, unlocks, replay/deel/uitdaag-knoppen, vergelijking met echte uitbraken, "New outbreak" | `st.mode`, `st.phase`, `st.ending`, `st.challenge`, `st.history`, `st.cure`, `st.dnaEarned`, `PATHOGENS`, `REAL_OUTBREAKS` | Replay, link kopiëren, uitdaging kopiëren, opnieuw beginnen; Tab blijft in de kaart |
| `ReplayBanner.tsx` | REPLAY-strip met STOP (portaal) | `onStop`, `dormant` | Replay stoppen |
| `LiveRegion.tsx` | Eén sr-only `role="status"`-regel voor de voorlezer (portaal op `body`) | `useBulletin`-tekst | — |
| `HelpTip.tsx` | Uitleg bij een readout, op hover **en** toetsenbordfocus; portaal op `body` wegens `backdrop-filter`-stapeling | `text`, `align` | Tip openen/sluiten |
| `readoutHelp.ts` | De vier vaste uitlegteksten (travel, alert, threat, capacity), één kopie voor beide layouts | — | — |
| `useBulletin.ts` | Houdt het nieuwste milestone-bulletin 7 s vast; deelt `advanceAnnouncements` met de live region | `st.news`, `speed`, `st.phase` | — |
| `useFlashClass.ts` | Zet een class even op een element zodat een one-shot keyframe opnieuw kan lopen | — | — |

### Hulpbronnen buiten `src/components/`

- `src/tooltipLines.ts` — de tooltipregels als functie van de onderdelen en de compacte stand; vast
 gelegd in `scripts/tooltip.test.mjs`.
- `src/tooltipGeometry.ts` — `TIP_STANDOFF` (4 kaarteenheden) en `TIP_LINE_STEP` (13 px), gedeeld met
  de dev-audit zodat er geen tweede kopie kan afwijken.
- `src/useReducedMotion.ts` — leest `prefers-reduced-motion` in JS, omdat CSS `<animateMotion>` en
  OrbitControls niet kan stoppen.
- `src/dev/uiAudit.ts` — dev-only meetinstrument (zie §5); `src/main.tsx` importeert het alleen achter
  `import.meta.env.DEV`, dus een productiebuild bevat het niet.

---

## 3. Visuele stijl, lay-out & responsive opzet

### CSS-aanpak

- **Eén globaal stylesheet**, `src/styles.css` (6039 regels), geïmporteerd in `src/main.tsx`. Geen
  CSS-modules, geen Tailwind, geen CSS-in-JS. Klassennamen zijn vlak en beschrijvend (`.hud`,
  `.sidebar`, `.tc-card`, `.lat`, `.news-report`); de uitzondering is de BEM-achtige
  `blok-sub`-vorm.
- **Custom properties op `:root`** dragen het hele palet en een paar maten:

  | Variabele | Waarde | Gebruik |
  |---|---|---|
  | `--bg` | `#101317` | body, diep leigrijs |
  | `--panel` / `--panel-2` | `#171c22` / `#1e242c` | matte panelen, geen doorkijk |
  | `--line` / `--line-soft` | `#2a323d` / `#212832` | strakke randen |
  | `--ink` / `--muted` / `--t3` | `#f0f4f8` / `#9aa7b4` / `#6c7a89` | teksthiërarchie |
  | `--dna` | `#e08244` | DNA en het warme accent (amber/koper) |
  | `--sev` / `--let` | `#e59a3c` / `#dc4c4c` | severity / lethality |
  | `--cure` | `#3b82f6` | cure-voortgang |
  | `--holo` | `#4b96e6` | staalblauw interface-accent en selectie |
  | `--inf` | `#5b9e7f` | infectivity (het derde ziektecijfer) |
  | `--radius` | `6px` | panelen, kaarten en knoppen |
  | `--mono` | systeem-mono-stack | alle cijfers en labels |
  | `--stage-bg` | radiale gradient | kaartachtergrond |
  | `--ticker-h` | `22px + 2×4px` = 30px | hoogte van de intel-strip |
  | `--tc-edge` / `--speed-btn` | `18px` / `28px` | hoekclusters en pauzebadge |

- **Typografie**: UI-tekst in de systeem-sans-stack (`ui-sans-serif, system-ui, "Segoe UI", …`);
  readouts, labels en cijfers in `--mono` met `font-variant-numeric: tabular-nums`. Labels zijn
  uppercase en gespatieerd (0,12–0,2em) met een **ondergrens van 11px** — de setup-regels die op een
  kort venster naar 8–10px zakten, staan onderaan het stylesheet op 11px terug; koppen zijn zwaar
  (800) en gespatieerd. Getallen zijn de grootste tekst op het scherm (17–20px).
- **Vormgeving**: rustig, volwassen "operate"-paneel in leigrijs en matte panelen, met amber als
  enige warme accent, staalblauw voor selectie en blauw voor de cure. Geen hoekbeugels, geen
  neon-glow en geen `backdrop-filter` meer: panelen en knoppen hebben een 1px-rand en `--radius`
  (6px), kaarten ademen met 14–18px padding. Ook de laatste laag ornamenten is weg: de cyaan regel
  onder de HUD, het instrumentenraster op de labpagina en de
  rollende scanlijn over de nieuwsinsert zijn `display: none` (`.news-scan` blijft in de DOM staan).
  De kaart is één vectorplaat. De oceaan is een radiaal diepteverloop `#141b24` → `#0d1116` met een
  graticule-patroon op `opacity: 0.06`; het land is `#1b222a` met een `#2c3642` rand van 0.7px. Twee
  SVG-filters dragen de diepte: `#continentDepth` (een `feDropShadow` onder de kust plus een lichte
  binnenrand uit `feMorphology`-erosie, dus nooit buiten de grens) en `#terrainRelief`
  (`feTurbulence`, `baseFrequency 0.032`, vier octaven, belicht door een `feDistantLight` op 315°/52°)
  dat als `.map-terrain` met `soft-light` op `opacity: 0.15` over het land ligt en door `#landClip` op
  dezelfde `LAND`-vorm wordt gesneden — millimeter-nauwkeurig binnen de eigen landsgrenzen. De
  besmetting loopt via `tintFor()` van koper `#e08244` naar gedempt karmijn `#dc4c4c` (de doden trekken
  de kleur sneller over dan de besmettingen), de stippen zijn koper en de dichte variant karmijn; de
  legendaramp volgt dezelfde reeks. Lucht- en zeeroutes zijn haarlijnen van 0.8px met een eigen
  `stroke-dasharray`, op 0.18 basis-inkt, alleen helderder waar verkeer of besmetting echt langs de
  lijn zit; een lane waarvan een eindpunt zijn grenzen sluit verdwijnt in zijn geheel (de eindpunten
  worden daarvoor één keer geprojecteerd en aan de dichtstbijzijnde regio gekoppeld). Selectie en
  hover blijven `#4b96e6`. Wat blijft zijn de eigen ornamenten van een
  systeem: de DNA-helix, het cure-membraan in blauw, de scanband over de anatomieplaat en de
  kloonbank met micrograaf. De open layout is een "theatre": de kaart is het hele vlak en alle
  chrome drijft erboven.

### Schermindeling

**Classic** — `.game` is een flexkolom: `.hud` (78px, `flex: 0 0 auto`), `.stage` (flex: 1, rij) en
daaronder de ticker. De kaartkolom is `flex: 1`; de rail is `flex: 0 0 396px`. De ticker is
`position: absolute; inset: auto 396px 0 0` — onder de kaart, niet onder de rail — en de kaart geeft
exact `--ticker-h` hoogte op (`margin-bottom`), zodat de kaart en de legenda dezelfde maten houden.
De legenda krijgt een eigen kolom van 172px (`--card-column`).

**De rail is drie kamers** — boven in de rail staat een `.side-tabs`-tablist (Status / Actions /
Region, `role="tab"` met `aria-selected`); daaronder is `.side-body` de enige scrollende laag, zodat
de rail nooit zelf zijn kop wegscrolt. De rail **opent op Actions**: een run is een operatie, niet een
readout. Een run zet zijn origin meteen als `pickedRegion` (de kaart tekent die selectie), maar dat is
de staat van het spel en geen leesopdracht van de speler — de autoswitch volgt daarom alleen een klik
die de speler zélf daarna doet.

| Tab | Pathogen-stoel | Wereld-stoel |
|---|---|---|
| **Status** | ziektekaart met de drie stats, fear-meter en een compacte `BodyScan` (de plaat op 76×96 px, in zijn eigen box geschaald), daaronder de genome-samenvatting en de labdeur | het **Global Response**-paneel met de drie leesregels |
| **Actions** | **OPERATIONS** (vijf knoppen, één per rij, elk met prijs en blokkeerreden) en de spore-knop als de fungus die heeft | **RESPONSE** met de drie orders (zie hieronder) |
| **Region** | het dossier van het gekozen land, of "Click a country on the map to open its dossier here." | idem |

Elke order in **RESPONSE** is één solide kaart (`cure-lever`): de opdracht groot (`FUND PROTOCOL`,
`ROLL OUT DOSES`, `ENFORCE LOCKDOWN`), de rekening ernaast (`$6.0M`), de lijn waarop het geboekt
wordt (`FUND THE LABS`, `VACCINATE TARGET`, `CLOSE BORDERS`) en wat het koopt (`+10 CAPACITY`,
`TARGET UNITED STATES`). Een geblokkeerde order is een mat paneel met de reden in amber, uit
`cureBlocked`. Dezelfde woorden staan in de strip van de open layout, uit één module
(`components/cureCopy.ts`), zodat de twee layouts niet uit elkaar kunnen lopen.

De rail is de scrollende laag: `.side-body` heeft `overflow-y: auto` en de kamers zitten erin, dus de
tablist blijft staan terwijl een lange kamer scrolt. Op 1024×640 past de Status-kamer van een virus
precies (502 px in 502 px) doordat de plaat, de genome-rijen en de labdeur in de rail compacter zijn
dan op de labpagina; de labdeur is daarom niet meer sticky maar scrolt mee — een sticky deur hing
over de laatste genome-regel. Op de labpagina en in de setup blijven de volledige maten staan.

Een klik op een land op de kaart zet `pickedRegion` en schakelt de rail naar Region; alleen een
*wijziging* doet dat, zodat de origin-selectie bij de start de rail op Actions laat staan. De tabkeuze
is UI-staat (welke kamer je leest), nooit een afgeleide van `GameState`, en `initialTab` bestaat alleen
zodat de render-tests elke kamer los kunnen mounten.

**Open (theatre)** — `.theatre` is `position: relative` met `container-type: inline-size`; de kaart is
full-bleed, `.theatre-chrome` ligt als `position: absolute; inset: 0; z-index: 5` overheen met
`pointer-events: none` op de laag en `auto` op de kaarten. Vier clusters op `--tc-edge` (18px) in de hoeken, een intel-pil onderin (`max-width: 44vw`), de layout-/view-toggles op `top: 18px; left: 50%`, en de pauzebadge op de linker rail boven de speed-chips.

In een cure-run draagt `TheatreChrome` de RESPONSE-strip als vijfde kaart, rechts boven de DEAD-kaart
(`right: 20px; bottom: calc(--tc-edge + 76px)`). Dat is de enige band waar hij niets dekt: het midden
is van de intel-pil, linksonder landt de nieuwsinsert, en de strip zelf is breder dan het
rechtercluster. De strip volgt de container queries van de theatre (`.theatre` is de container), dus
onder 1120px krimpt hij in type en padding in plaats van in hefbomen.

**Laboratorium** — `.lab-screen` is een grid van twee rijen (kop, dan de rest) op `100vh`.
`.sidebar-lab` is daarbinnen een grid `320px minmax(0, 1fr)` met vier rijen: kloonbank over de volle
breedte, dan tabs, complexiteitsregel en de boom met een dossierkolom van 320px.

**Bovenlagen** — nieuwsdesk `left: 22px; bottom: 62px; width: min(520px, 46vw); z-index: 46` in
classic (naast de regiokaart) en `bottom: calc(--tc-edge + --speed-btn + 43px)` in de theatre (boven
pauzebadge en speed-chips), pauzebadge, replay-strip en eindscherm (z-index 50) als vaste lagen op
`document.body` via portals, zodat `transform`, `filter` of `contain` op een voorouder ze niet kan
inklemmen.

### De tweede tactische pass (start, theatre, lab, nieuws, uitslag)

De eerste pass vlakte de HUD, de kaart en de classic rail af. De tweede trekt dezelfde vormgeving door
naar de vijf schermen die nog in de oude taal stonden. Overal hetzelfde recept: één matte
`--panel`-kaart, `1px solid var(--line)`, `--radius` (6px), koper voor de ziekte, staal voor de wereld
en de selectie, en geen schaduw, glas of gloed.

- **Startscherm** — het paneel is één briefing (`--panel`, 26/24px padding, groepen op 16px). Op
  volgorde: titel, strain, **Side**, pathogen, difficulty, scenario, genen, wereld. **Side** is twee
  kaarten die elk hun eigen accent dragen (koper `--dna` voor *The pathogen*, staal `--holo` voor *The
  world*; actief tekent het accent als inset-balk en kleurt de kop, zodat de kaart niet verspringt).
  Pathogen- en difficulty-kaarten hebben 16px padding en `--radius`, de difficulty-kaarten een
  koperen rand als ze gekozen zijn. Er is precies één gevulde knop: **Begin Outbreak** in koper of
  **Launch Response** in `--cure`; hij zit in een sticky voet (`.setup-actions`, `position: sticky;
  bottom: -20px`, eigen `--panel`-vlak en een hairline erboven), zodat hij op 1024×640 in beeld
  blijft terwijl de briefing eronder scrolt. De kaart rechts is dezelfde `MapView` met dezelfde
  oceaan, hetzelfde reliëf en dezelfde kust; voor de briefing zijn alleen de verkeerslanes uit
  (`.setup-map .traffic`) en is de kust één stap lichter (`#39434f`), omdat de plaat hier op ~600px
  staat en de haarlijn van de run anders wegvalt. Hoveren kleurt het land koper: hier is de klik een
  keuze, geen dossier.
- **Theatre-chrome** — `.tc-card`, de layout-/view-toggles, de speed-chips en de intel-pil zijn één
  matte kaart: `--panel`, `1px solid var(--line)`, `--radius`, geen schaduw of doorkijk.
  `tc-strain-meta` en `tc-door-label` staan op de 11px-vloer. De RESPONSE-strip houdt zijn hiërarchie
  (order, rekening, boekingsregel) maar met matte knoppen op `--panel-2` en een live order in
  `#1c3253`/`--cure`; het `TARGET`-chip is 11px en krimpt met een ellipsis.
- **Laboratorium** — de pagina is `--bg`, kop en kloonbank zijn `--panel` met een hairline. De hexen
  zijn matte tegels (`#2a323d` rand, `--panel-2` binnenkant): **betaalbaar** heeft een koperen rand met
  een warme tegel (`#211d1a`), **gekocht** een koperen rand met een warme gradient, **geselecteerd**
  staal (`--holo`) — dezelfde betekenis als op de kaart. De prerequisite-lijnen zijn slate hairlines
  van 1.4px, gekoppeld koper en dood karmijn; de cyan gloed is weg. Het dossier is een paneel met 16px
  padding, 10px ritme en 11–11.5px tekst.
- **Nieuwsdesk** — de insert is een nieuwskaart (`--panel`, `--radius`, `1px solid var(--line)`,
  `border-top: 2px solid var(--cure)`, bij breaking `--let`). De netwerkbalk is `--panel-2` met een
  LIVE-badge (staal, bij breaking karmijn), de strap is een badge (`BREAKING`/`DEVELOPING`) plus
  "WORLD DESK", de sluitknop is een echte 26px-knop met rand, en de meta-regel staat op 11px. De ring
  om de live-dot en de scanbaan zijn weg.
- **Uitslagkaart** — het scrim is neutraal en de kaart is één `--panel` met `--radius`; de hairline
  draagt de afloop (koper bij winst, blauw bij verlies) en de titel staat in inkt (de kleur van het
  pathogen kleurde de wereldwinst groen). De zes stat-blokken zijn `--panel-2`-cellen met 11px-labels
  en 18px-cijfers, de sparklines zijn 1.4px rustige lijnen met een 11px-legenda, de acties zijn matte
  panelen en er is één gevulde knop (**New outbreak**, koper of blauw). Op een kort venster scrollt de
  kaart maar de voet niet: `.end-foot` is sticky, dekt de laatste plaat af en houdt de knop in beeld.
  Er staan geen hoekbeugels op de kaart.

### Ondersteunde resoluties

De basiscompositie is een desktopgame van **1024 tot 1600 px breed**; 1440×900 is het referentievlak
en 1024×640 de ondergrens die op scherm is nagemeten. Onder 1024 px stapelt de app niet: `.game`
krijgt `min-width: 1024px` en het venster scrollt horizontaal, omdat de drijvende panelen anders over
de rail zouden vallen.

| Breedte | Wat er verandert |
|---|---|
| ≤ 1600 | Plafond van de sweeps; boven deze breedte rekt de kaart alleen mee |
| 1440 | Referentie: HUD vol, rail 396px, legenda naast de kaart |
| ≤ 1250 | Lab: rail 220px, dossier drijft over de boom, cellen `zoom: 0.8` |
| ≤ 1200 | HUD-gaps 8px, padding 10px |
| ≤ 1120 | HUD-cure 152px, strain 176px, rail 360px (ticker-inset volgt), setup-paneel 380px, starttitel 32px; **container query op de theatre**: het linkercluster vouwt naar een 2×2-blok (268px breed, 118px hoog) |
| ≤ 1100 | Intel-pil in de theatre `max-width: 34vw` |
| ≤ 1060 | HUD-gaps 6px, wordmark 13px, strain 150px, cure 132px |
| ≤ 1000 | Laatste HUD-squeeze: gaps 4px, wordmark 11px, cure 124px |
| ≤ 1023 | `body` scrollt, `.game` houdt 1024px |
| hoogte ≤ 700 | Theatre laat `tc-world` en `tc-dna-door` vallen; alleen de strainkaart blijft, zodat noordelijke tooltips vrij blijven |
| hoogte ≤ 760 | Eindkaart compacter (padding 20/22px, sparkline 68px, compare op 11–13px) met de actie in de sticky voet; de setup-briefing scrollt onder zijn sticky startknop door |

Het dev-instrument meet dezelfde reeksen: `SWEEP_WIDTHS = [1024, 1060, 1120, 1200, 1280, 1366, 1440,
1600]`, `TIP_WIDTHS` voegt 1140, 1180, 1204, 1206, 1240 en 1520 toe (rond de omslag waar de tooltip
gaat stapelen: de platte kaart is smaller dan 620 px) en `HEIGHT_STEPS = [640, 720, 780, 900, 1080]`.

### Beweging en toegankelijkheid

- Elk bewegend element heeft een `prefers-reduced-motion`-tak: CSS zet keyframes uit, JS zet
  `<animateMotion>` uit (`useReducedMotion`), en de nieuwsdesk toont de still (`poster`) in plaats van
  de clip.
- Eén focusbehandeling voor het hele spel (`.focus-visible` met cyan ring); de kaart tekent zijn eigen
  ringen in SVG (inkt = toetsenbordcursor, cyaan = selectie).
- De kaart is één tabstop met roving tabindex en pijltjestoetsen; elk land heeft een `aria-label` met
  de cijfers die een ziende speler ziet (infected, dead, alert, "borders sealed").
- De wereld gaat `inert` achter het eindscherm; de nieuwsdesk en replay-strip krijgen `inert` in
  plaats van verwijderd te worden, zodat de laag blijft kloppen maar niet bereikbaar is.

---

## 4. Spelregels & beperkingen voor de UI

### De simulatie beslist, de UI leest nooit proza

- `milestone` en `topic` worden gezet waar de gebeurtenis ontstaat: `pushMilestone(st, text, kind,
  topic)` in `sim.ts`. Componenten printen `text` en vertakken op de flags — nooit op woordkeus.
- `NewsReport` kiest zijn footage uit `topic` + `id` (`newsClipFor`), niet uit de kop.
- `useBulletin` / `LiveRegion` gebruiken `advanceAnnouncements`: alleen items met `milestone` worden
  gesproken, de cursor schuift over alles heen (geen achterstand bij 2×/3×), en een nieuwe run (lagere
  ids) reset de cursor. `scripts/announce.test.mjs` houdt dit vast met een herschreven regel die
  opzettelijk als milestone klinkt.
- De nieuwsdesk beslist "breaking" uit cijfers (`deadShare > 1%` of `cure ≥ 50`), niet uit de tekst.
- Het eindscherm vertakt op `st.mode`, `st.phase` en `st.ending` (`collapse` / `cure` / `eradication` /
  `burnout`), niet op de titel die het toont.

### Wat de tests van de UI eisen

| Test | Wat hij afdwingt |
|---|---|
| `scripts/ui.test.mjs` | De rail is drie tabs en opent op **Actions** — ook als de run zijn origin al geselecteerd heeft, want dat is de staat van het spel en geen leesopdracht (alleen die kamer rendert); op de wereldstoel leest Status Global Response met de drie leesregels en géén Infectivity/body scan/RESPONSE/OPERATIONS/GENOME/labdeur, en draagt Actions RESPONSE met de drie orders (`FUND PROTOCOL`/`FUND THE LABS`/`+10 CAPACITY`, `ROLL OUT DOSES`/`VACCINATE TARGET`, `ENFORCE LOCKDOWN`/`CLOSE BORDERS`, `$6.0M`/`$5.0M`/`$4.0M`) en `$40m`; op de pathogenstoel draagt Status Infectivity, GENOME en de labdeur, Actions alle vijf operaties, en Region het dossier van het gekozen land of de hint "Click a country on the map to open its dossier here."; de open layout draagt dezelfde drie hefbomen op een eigen strip (met `$6m`/`$5m`/`$4m`, de landnaam als `TARGET` en de geblokkeerde reden), terwijl de pathogen-theatre ongewijzigd blijft; het startscherm biedt beide zijden en de difficulty-copy verschilt per stoel, terwijl de pathogen-blurb letterlijk gelijk blijft |
| `scripts/features.test.mjs` | De nieuwsdesk is leesbaar (`aside` zonder `aria-hidden`), heeft een echte sluitknop, verbergt alleen de footage (`aria-hidden`), speelt de clip muted/autoplay met poster, en gaat `inert` als de kaart dekt; het eindscherm toont grafiek, replay/deel/uitdaag-knoppen en unlocks; de cure-eindkaart leest de afloop om ("The cure holds" bij winst, "The outbreak is over" bij uitdoving, "THE PROGRAMME FAILED" bij verlies) |
| `scripts/announce.test.mjs` | Alleen milestones worden gesproken; bij 2×/3× blijft het stil; de run van een nieuwe uitbraak erft de cursor niet |
| `scripts/tooltip.test.mjs` | De tooltip verliest of herordent nooit een deel; op een smalle kaart krijgt het eerste deel een eigen regel |
| `scripts/replay.test.mjs` | De run is een functie van seed en dagteller; de UI mag geen klok of `Math.random` voor gameplay introduceren |

Beide harnesses mounten de echte componenten (`scripts/ui-harness.tsx`, `scripts/end-harness.tsx`,
`scripts/sim-harness.ts`), dus een paneel dat achter de verkeerde tak zit faalt in de suite in plaats
van op een schermafbeelding. `npm test` en `npm run build` (met `tsc -b`) zijn de poort.

### Ontwerpregels die hier gelden

Er is **geen `PRODUCT.md` of `DESIGN.md`** in het project, en `.impeccable/` bevat alleen een
gitignored `shots/`-map met lokale schermafbeeldingen — geen designrichtlijnen. De richtlijnen die
wél gelden komen uit `.claude/skills/impeccable/SKILL.md` en `AGENTS.md`:

- **Kijk naar het resultaat op de maten waarop het verscheept**, en bundel de blik: één keer kijken,
  alles fixen wat die blik laat zien, dan pas weer kijken. Screenshots zijn beoordelingsmateriaal
  (`/*.png` in de root is gitignored), geen projectassets.
- **Verfijnen behoudt**: bestaande identiteit, gedrag, copy en alles buiten scope blijven staan; een
  redesign vervangt de wereld, een polish niet.
- **De simulatie is de bron van waarheid**: de UI voegt geen regel toe die de sim niet kent. Een
  hefboom of operatie schrijft alleen wat `stepDay` al leest.
- **Commentaar argueert, het vertelt niet na**; waar een constante getuned is, noemt het commentaar de
  sweep die het mat.
- **Types zijn strict** (`strict`, `noUnusedLocals`, `noUnusedParameters`): ongebruikte code wordt
  verwijderd, niet de flag verruimd.
- Geen nieuwe UI-staat die uit de run te herleiden is: `purchased`, `cure`, `budget`, `credits`,
  `attention`, `variant` staan allemaal in `GameState`, dus een paneel leest ze in plaats van ze bij te
  houden.

---

## 5. Cure-modus in de UI & openstaande UI-punten

### Wat er gebouwd is

Cure-modus is dezelfde run met `mode: "cure"`: de speler bestuurt de wereld, de ziekte speelt zichzelf
(`autoEvolve` koopt cheapest-first). De UI wisselt van rol, niet van scherm.

| Onderdeel | Staat in de UI |
|---|---|
| **Zijde kiezen** | `StartScreen` → "Side": *The pathogen* / *The world*, met eigen toelichting; de keuze reist mee in de link (`mode=cure`) en in `configOf` |
| **Valuta** | `TopBar` toont `FUNDS $Nm` in plaats van DNA en laat de helix weg; `TheatreChrome` vervangt de DNA-deur door een FUNDS-kaart (en dus geen labdeur) |
| **De drie hefbomen** | `SidePanel`, rail, `st.mode === "cure"` → **RESPONSE** in de **Actions**-tab met `FUND PROTOCOL $6.0M`, `ROLL OUT DOSES $5.0M` en `ENFORCE LOCKDOWN $4.0M` (geboekt als `FUND THE LABS`, `VACCINATE TARGET`, `CLOSE BORDERS`); kop toont `$budgetm`; elke knop leest `cureBlocked` en print de reden ("Pick a country on the map first", "Needs $5m") inline in amber en als tooltip |
| **Land kiezen** | Dezelfde kaart en dezelfde selectie: `Vaccinate` en `Close the borders` hebben `needsRegion`, dus de knop blijft dood tot een land is aangeklikt; het regiocolossier in de rail toont Government (`governmentResponse`) en "Cure rollout" als het aandeel van dít land — `immune / (pop - dead)`, dus doses én herstel — in plaats van de wereldwijde `st.cure` |
| **Respons-dashboard** | De **Status**-tab van de rail vervangt op de wereldstoel de ziektekaart door **Global Response**: Research capacity (`st.researchCapacity`), Global attention (`st.attention`) en Vaccinated / immune (`immune / (pop − dead)` over alle regio's), elk op een 4 px-track in `--cure`, `--holo` en `--dna`. Het paneel is korter dan de stats, fear-meter en `BodyScan` die het vervangt, dus het regiodossier en RESPONSE staan er direct onder |
| **Difficulty-copy** | `StartScreen` leest `DIFFICULTIES[difficulty].cureBlurb` zodra de wereldstoel gekozen is: casual belooft de dagen die normal's respons geeft, normal de gelijke race, brutal de agressie van brutal tegen casual's passieve programma (`CURE_WORLD`) |
| **Theatre-strip** | De open layout heeft geen rail, dus `TheatreChrome` rendert dezelfde drie hefbomen als één `tc-card`-strip in het onderste-rechtercluster, boven DEAD: dezelfde `CURE_ACTIONS`, `cureBlocked` en `onCure`-callback als de rail, met disabled state, de reden als noot en de gekozen landnaam als `TARGET` boven de twee land-gebonden knoppen |
| **Geen laboratorium** | `openLab()` keert direct terug bij `mode === "cure"`, de rail rendert geen labdeur, `TheatreChrome` krijgt `onOpenLab={undefined}`, en de paginatak in `App.tsx` sluit cure uit — ook `#lab` opent geen lab in een cure-run |
| **Kaartbeeld** | `MapView` krijgt `cure` en tekent het cure-membraan: een ring van witte cellen die met de voortgang naar het midden krimpt |
| **Eindscherm-framing** | `EndScreen` keert de afloop om: `won = st.phase === "lost"`, met kickers "WORLD SAVED" / "OUTBREAK ERADICATED" / "THE PROGRAMME FAILED" en titels "The cure holds" / "The outbreak is over", plus een eigen subtekst per geval; `ending === "eradication"` is een aparte kaart van `ending === "cure"`, en `ending === "burnout"` is de nederlaag van een wereld die nooit geld uitgaf ("Nobody answered") |
| **Geen replay** | `onReplay` wordt alleen doorgegeven als `mode === "pathogen"` én er moves zijn; de wereldstoel heeft niets om af te spelen |
| **Tests** | `scripts/ui.test.mjs` rendert de cure-rail echt en eist de drie namen, `$40m`, de drie leesregels van Global Response en de afwezigheid van OPERATIONS, GENOME, OPEN LABORATORY, Infectivity en de body scan; daarnaast dat elke difficulty een cure-blurb heeft die de pathogen-blurb niet vervangt, en dat de open layout de drie hefbomen op zijn eigen strip draagt (inclusief de geblokkeerde reden en de landnaam), terwijl de pathogen-theatre geen strip krijgt |

### UI-punten: opgelost en open

De nummering is die van het eerdere overzicht; 1, 2, 5 en 6 zijn gesloten.

1. **De cure-afloop is op scherm bekeken (opgelost).** De dev-app is met
   `?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal&mode=cure` op 1024×640, 1440×900 en
   1600×900 gemeten: de rail is 360/396 px breed, heeft geen horizontale overflow (`scrollWidth`
   gelijk aan `clientWidth`), geen enkel kind valt buiten de rail, en het Global Response-paneel, het
   regiodossier en RESPONSE overlappen elkaar niet. De cure-eindkaart (`THE PROGRAMME FAILED`) past op
   alle drie de maten binnen de viewport (48–50 px marge) zonder horizontale overflow; alleen op
   1024×640 scrollt de kaart intern, zoals de eindkaart dat altijd doet.
2. **De open layout heeft voor de wereldstoel een eigen actiebalk (opgelost).** De theatre rendert nog
   steeds geen rail en geen ticker, maar op de wereldstoel staat de RESPONSE-strip
   (`.tc-cure-bar`) in het onderste-rechtercluster, boven DEAD, met dezelfde `CURE_ACTIONS`,
   `cureBlocked` en callback als de rail: disabled state, de reden als noot (*"Pick a country on the
   map first"*, *"Needs $5m"*) en de gekozen landnaam als `TARGET` boven de twee land-gebonden knoppen.
   De vijf operaties van de pathogenstoel blijven aan de rail gebonden; die kant heeft geen strip en
   verandert niet. Gemeten op 1024×640, 1440×900 en 1600×900: geen overlap met de hoekclusters, de
   intel-pil of een zichtbare kaart-tooltip, en `scrollWidth` gelijk aan `clientWidth`.
3. **De drie instituties bestaan niet als object.** Lab, regulator en media leven alleen als copy in de
   operaties ("Hack the lab", "Bribe the regulator", "Publish a bad trial") en als effecten op
   `cure`, `researchCapacity` en `opEffects`. Er is geen paneel, geen eigen staat, geen kaartlaag en
   geen zichtbare reactie van een instituut; `runOperation` schrijft alleen bestaande sim-getallen.
4. **Een "infiltrate the vaccine"-tak bestaat niet.** Er is geen trait, node, tak of UI voor infiltratie
   van het vaccinprogramma; de dichtstbijzijnde bestaande middelen zijn "Release a variant" (10%
   herbesmetting) en "Sabotage the rollout" (immuniteit ×0,6 in één land). Wie die tak wil, moet eerst
   een node in `NODES` en een effect in de sim ontwerpen — de UI kan hem daarna als gewone hex tonen.
5. **De difficulty-keuze spreekt de wereldstoel niet meer tegen (opgelost).** `DifficultyDef` heeft
   naast `blurb` een `cureBlurb`, en `StartScreen` leest die zodra `mode === "cure"`: casual belooft de
   dagen die normal's respons geeft, normal de gelijke race, brutal de agressie van brutal tegen
   casual's passieve programma (`CURE_WORLD`). De pathogen-blurb is ongewijzigd en een test in
   `scripts/ui.test.mjs` houdt beide kanten vast.
6. **De wereldstoel leest een responsdashboard (opgelost).** De rail opent op de wereldstoel met
   **Global Response** in plaats van de ziektekaart: Research capacity (`st.researchCapacity`), Global
   attention (`st.attention`) en Vaccinated / immune (`immune / (pop − dead)` over alle regio's), elk op
   een 4 px-track in `--cure`, `--holo` en `--dna`. Het paneel is korter dan de stats, fear-meter en
   `BodyScan` die het vervangt, dus het regiodossier en RESPONSE staan er direct onder en passen op
   1024×640 zonder scrollen.
7. **De dev-audit dekt de cure-rail niet.** `src/dev/uiAudit.ts` meet de chrome, de clips en de
   tooltips op de sweepbreedtes en -hoogtes, maar niet de RESPONSE-rail of de cure-eindkaart; die
   staan niet in de `ACCEPTED`-ledger (die leeg is) en zijn er ook niet door gedekt. `__uiAudit()` is
   op 1024×640 op de cure-rail gedraaid en geeft `pass: true` (geen collisions, geen fails), maar dat
   meet de chrome tegen de rail, niet de rail zelf. De theatre-strip is sinds deze ronde wél
   opgenomen (`curebar` in `SELECTORS`, met `PAIRS` tegen `br`, `news`, `speed` en `tr`), dus die wordt
   op elke sweepbreedte tegen zijn buren gemeten.
8. **De tweede tactische pass is op scherm nagemeten (opgelost).** Startscherm (1024×640 en
   1440×900), theatre (beide maten; `__uiAudit()` geeft `pass: true`, geen collisions en geen fails),
   laboratorium (beide maten) en de uitslagkaart in vier aflopen (`collapse`, `cure`, `eradication`,
   `burnout`) zijn gerenderd. De nieuwsdesk is op 1024×640 gemeten: 471px breed, netwerkbalk
   `scrollWidth == clientWidth` (469/469), en met de nieuwe offset geen overlap meer met de
   pauzebadge (desk-bottom 551, badge-top 559). De eindkaart is op 1024×640 540×589px, houdt zijn
   actie in de sticky voet en scrollt alleen intern; op 1440×900 past hij zonder scrollen.
