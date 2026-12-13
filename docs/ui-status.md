# pandemic-evolved — UI-status

*Schermen, componenten, stijl en de scheiding tussen simulatie en beeld. Status per 1 december 2026 — **v1.2** (daily seed, challenge-link en de tactische laag, zie §11).*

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
| **Wereld, classic** | run bezig, `layout === "classic"`, `page === "world"` | HUD-balk (78px), kaart met SYS-chip, legenda, nieuwsdesk en pauzebadge, rail (396px); headlines komen via de nieuwsdesk (milestones), er is geen intel-strip | Standaard na "Begin outbreak"; `Shift+L` wisselt naar open |
| **Wereld, open (theatre)** | run bezig, `layout === "open"` | Full-bleed kaart met vier hoekclusters, intel-regel onderin, twee toggles bovenin; géén rail en geen intel-strip onder de kaart. In een cure-run komt daar de RESPONSE-strip in het onderste-rechtercluster bij | `Shift+L`, of de layout-knop in de HUD |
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
   de layout-/view-toggles, `<NewsReport>` en de pauzebadge. Geen `<SidePanel>`.
4. **Classic** (else) → `<TopBar>`, `.stage` met kaart, SYS-chip, `<MapLegend>`, `<NewsReport>`,
   pauzebadge en `<SidePanel>`.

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
| `L` | Laboratorium openen of sluiten (niet in cure-modus); op de labpagina is het de weg terug |
| `E` | Laboratorium openen (niet in cure-modus) |
| `Shift+L` | Classic ↔ open layout |
| `Esc` | Sluit de bovenste laag: het veldhandboek, de STRAIN DOSSIER-lade, dan de labpagina; op de wereld de nieuwsdesk |
| `?` | Veldhandboek openen/sluiten (start, wereld en lab) |
| `M` | Geluid aan/uit (niet terwijl een invoerveld, select of textarea focus heeft) |
| Pijltjes in de kaart | Roving cursor tussen regio's (45°-kegel, off-axis dubbel geteld) |

Alle sneltoetsen zwijgen zolang een `input`, `select`, `textarea` of contenteditable focus heeft, en
zodra Ctrl, Cmd of Alt meedoet — een sneltoets mag nooit een veld of een browsergebaar kapen.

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

`src/components/` bevat 23 componenten en 4 hulpbronnen. Alles leest `GameState` of afgeleide cijfers
en krijgt callbacks; geen enkel component start zelf een run, leest de klok of schrijft opslag.

| Bestand | Verantwoordelijkheid | Leest uit `src/game/` (en elders) | Acties van de speler |
|---|---|---|---|
| `StartScreen.tsx` | Loadout: strainnaam, pathogeen, **side**, difficulty, scenario (incl. Fake News-manifest), genen, wereld/seed, origin op de kaart; "Begin outbreak". Boven de setup staat de **`CONTINUE SAVED RUN`**-balk (strain, pathogeen, `PATHOGEN`/`CURE`-stoel, dag, origin) met `NEW OUTBREAK`, in de kop de **`FIELD MANUAL (?)`**-knop, en in het paneel de **`SERVICE RECORD`**-strip (runs/wins/lost/best day + per stoel) en een optioneel seedveld | `PATHOGENS`, `DIFFICULTIES`, `GENES`/`GENE_SLOTS`, `SCENARIOS`, `MANIFESTO_*`, `REGION_BY_ID`, `dailySeed`/`dailyLabel`, `progress`, `loadRun`/`clearRun`/`loadCareer`/`parseSeed` | Naam typen, pathogeen/difficulty/scenario/gen kiezen, topic/motive/blame kiezen, Random/Daily/eigen seed, land kiezen, starten, een bewaarde run hervatten of wissen |
| `TopBar.tsx` | HUD in classic: merk — de wordmark `PANDEMIC EVOLVED` met het `BrandLogo`-embleem van 20px ervoor — met de utility-regel onder de mode-regel (**audio-pill**, `MANUAL`, `DISCORD`, `BUG`), strain, DNA **of** FUNDS, dag/datum, infected, dead, cure/detectie + research capacity, snelheid, layout en `FIELD MANUAL ?` | `detectionRisk`, `gameDate`, `fmtCount`, `DIFFICULTIES`, `PATHOGENS`, `Totals` | Snelheid 0–3, layout, audio, veldhandboek |
| `TheatreChrome.tsx` | Chrome in de open layout: vier hoekclusters (strain, travel/alert/threat, DNA-deur of FUNDS, cure, speed, dead) plus één intel-regel, en op de wereldstoel de RESPONSE-strip met de drie hefbomen | `detectionRisk`, `travelFactor`, `READOUT_HELP`, `CURE_ACTIONS`/`cureBlocked` | Snelheid, labdeur (pathogeen), help-tips openen, cure-hefboom kiezen (wereld) |
| `MapView.tsx` (+ `MapLegend`) | Plat SVG-wereldbeeld (viewBox 1000×520): infectie-tint + spikkel, lucht-/zeeroutes met bewegende glyphs, statusglyphs (sealed/collapse), cure-membraan, DNA-bubbels, tooltip, toetsenbordcursor; `MapLegend` toont de rampe, tellingen, travel window en regionale alert | `STATE`/`REGION_BY_ID`, `everInfected`, `fillFor/fillOpacityFor`, `ROUTES`, `tooltipLines`, `TIP_*`, `Bubble`, `FieldSample` | Regio kiezen (ook Enter/Spatie), pijltjes navigeren, bubbel of veldmonster rapen |
| `SidePanel.tsx` | De rail én de labpagina (met `onIncubate`/`onCancelCulture` voor het culture-slot en `ACTIVE CULTURE` in de bay). Rail: drie tabs — **Status** (ziektekaart met stats, fear en compacte `BioScan25D` op de pathogenstoel, of het **Global Response**-paneel op de wereldstoel; op beide stoelen daaronder het **INSTITUTIONS**-blok met de drie instituties; op de pathogenstoel ook de genome-samenvatting en de labdeur), **Actions** (**OPERATIONS** plus de spore-knop, of **RESPONSE** op de wereldstoel; elke operatie draagt één regel met het doelinstituut, zijn stance en zijn alert) en **Region** (het dossier van het gekozen land, of de hint dat je er een moet kiezen). Een klik op de kaart schakelt naar Region. Lab: de BSL-4 workbench in drie kolommen — de specimen-bay in drie instrumenten (`OPTICAL ASSAY // VIROLOGY SCAN` met `MicroscopeView` en L-hoekmarkeringen, `GENOMIC STRUCTURE // SEQUENCE 260 DNA` met `DnaHelix` en drie readouts, `CLONING SYSTEM // CLONE BANK` met `LabBench` of de standby-regel), de matrix met de sectietabs (`TRANSMISSION`/`SYMPTOMS`/`ABILITIES`/`VACCINE INFILTRATION`, plus `CLONING` voor een virus, elk met `gekocht/totaal`) en `GenomeLattice`, en rechts het `TraitDossier` met de `BioScan25D` naast de effectwaarden | `NODES`, `nodeCost`, `complexitySurcharge`, `isClosedOn`, `CLONE_IDS`, `OPERATIONS`/`opCost`/`operationBlocked`, `INSTITUTIONS`/`institutionStance`, `CURE_ACTIONS`/`cureBlocked`, `governmentResponse`, `globalFearPenalty`, `refundFor`-pad via props | Tabs wisselen, trait kopen/verkopen, een operatie in de COVERT OPS-terminal uitvoeren, cure-hefboom kiezen, spore afvuren, kloon maken, vector-breach forceren, lab openen |
| `GenomeLattice.tsx` | Hex-honeycomb van traits met prerequisite-lijnen en een dossierpaneel; elk gekocht trait draagt `[EV-nn]`, de geselecteerde cel toont het nummer dat hij zou krijgen, en de active trace tekent de prerequisite-keten als stippellijn in `--holo`. Een klik start een **cultuur** (`startIncubation`): de tegel krijgt een pulserende ring met `ND`. Het dossier draagt incubatietijd, voortgangsbalk, cancel en de `SYNERGY LINK`-sectie, waarin de partner van een paar een knop is: die opent de partner (andere kamer, andere tegel) en scrollt hem in beeld | `layoutLattice`, `blockedBy`, `nodeCost`, `isLocked`, `refundFor`, `st.purchased`, `st.dna`, `st.pathogen`, `st.taxScope` | Hover/focus voor dossier, klik om te evolueren, "DEVOLVE" in het dossier |
| `CaseFile.tsx` | De STRAIN DOSSIER-lade: kop met het aantal bewijsstukken, vier tellers en vier secties (mutaties met `[EV-nn]` — met daaronder de afgeronde labprotocollen als `D<dag> <trait> ALIGNMENT|TITRATION` —, live synergiën, tegenmaatregelen per institutie, onderschepte milestone-rapporten). De labvoetknop draagt een `NEW`-chip zolang er bewijs is geland dat nog niet is geopend. Leest alleen `caseFile(st)` |
| `LabBench.tsx` | De **CLONE BANK** in de specimen-bay van de labpagina: `INCUBATORS`-kop, één LED per cultuur, `INFECTIVITY` en `LYTIC EVENTS`, en de knop `DEPLOY CLONE CULTURE` met `+N infectivity · n DNA` — dezelfde aankoop als de `CLONING`-tab; toont waarom de bank dicht is (`closedOn`) en staat bij een niet-virusstam op `NOT APPLICABLE` | `CLONE_IDS`, `CLONE_INFECTIVITY`, `closedOn` | Kloon kopen |
| `MicroscopeView.tsx` | Live micrograaf (`/micrograph.jpg`) met één infectiecyclus in CSS, een forensische crosshair-loep die de pointer volgt (3× vergroot, eigen kruisdraad) en de live veldcoördinaat `X/Y` in de lens; meta `OPTICAL SCAN // 1200×`. Met `titration` hangt er een `TITRATE CULTURE +2 DNA`-chip op de plaat die een calibratiestrip met pH/temperatuur en een resonantiepercentage opent (absolute positie, dus de kolom groeit niet) | `strain`, `titration`, `onTitrate` | Chip: strip openen; regelaars: pijlen/Home/End; `CALIBRATE` in het venster |
| `BioScan25D.tsx` | 2.5D-anatomie (`/news/bioscan-25d.png`): vijf orgaanzones die oplichten per gekocht symptoom, met pills en één diagnoseregel; schaalt in het lab tot een thumbnail naast het effectenrapport. Met `previewNode` licht het geraakte orgaan gestippeld/pulserend in `--holo` op (`PROJECTED IMPACT`) | `st`, `previewNode`, `purchased`, `st.stats` | Zone kiezen (klik/Enter), hover voor de diagnose |
| `DnaHelix.tsx` | DNA-plaat: 11 rungs lichten op tot 260 DNA; leunt met de cursor, elke rung is hoverbaar (`is-read`) en de forensic strip eronder leest `LOCUS MATCH // n ACTIVE MARKERS` of, na een klik, `SEQUENCE UNZIPPED — <PATHOGEN> SIGNATURE ISOLATED`. Loopt er een cultuur, dan vervangt `alignment` die regel door de `ALIGN SEQUENCE`-strip met drie base-pair slots (of `SEQUENCE STABILIZED (-1D)`) — dezelfde 26px, dus de bay groeit niet | `dna`, `markers`, `pathogen`, `alignment`, `onAlign` | Hover: locus lezen; klik: unzip; slots: klik/Enter/Space/pijlen |
| `FearMeter.tsx` | Generieke meter "−N% contact" | `label`, `value`, `note`, `highlight` | — |
| `NewsReport.tsx` | GNN-nieuwsdesk (portaal): bug, LIVE, datum, footage per `topic`+`id`, kop, infected/dead/cure, sluitknop; `breaking` bij >1% dood of cure ≥ 50% | `st.news[0]`-bulletin, `totals`, `st.cure`, `newsClipFor` | Sluiten (×), focus teruggeven aan de oorsprong |
| `Sparklines.tsx` | Drie curves (infected, dead, cure) over de hele run, samen genormaliseerd | `st.history`, populatie | — |
| `EndScreen.tsx` | Modale resultaatkaart (portaal): titel/kicker per zijde en `ending`, stats, sparklines, de **STRAIN DOSSIER // RUN SUMMARY**-plaat (alleen pathogeenmodus, bij winst én verlies), challenge, unlocks, replay/deel/uitdaag-knoppen, **`COPY RUN SEED`** (kopieert `runSummaryLine`, label wordt 1,8 s `COPIED`), vergelijking met echte uitbraken, "New outbreak" met een altijd zichtbare sticky voet | `st.mode`, `st.phase`, `st.ending`, `st.challenge`, `st.history`, `st.cure`, `st.dnaEarned`, `PATHOGENS`, `REAL_OUTBREAKS`, `caseFile`, `runSummaryLine` | Replay, link kopiëren, uitdaging kopiëren, seed kopiëren, opnieuw beginnen; Tab blijft in de kaart |
| `AudioToggle.tsx` | De ene schakelaar van het geluid (`AUDIO: ON` / `MUTED`, lamp in `--holo` of grijs), met `aria-pressed` en de shortcut in de titel; staat in de startkop, in de HUD-brand en in de labtopbar | `toggleMuted`, `useMuted` | Geluid aan/uit (`M`) |
| `BrandLogo.tsx` | Het BSL-4-merk: donkere badge, rode containment-zeshoek en de twaalfstralige pathogeen-kern, als inline SVG op een 512-raster met de merkkleuren `#111316` / `#d94848` / `#e07b39` — een identiteitsbadge is vast en neemt dus geen oppervlaktetint aan. 20px links van de wordmark in de HUD, 28px naast de uitkomsttitel in het After-Action Report en 38px als stempel links van de titel op het startscherm. De vorm zelf leeft als één bestand, `public/favicon.svg`: de favicon laadt het direct en de itch-zip neemt het mee; deze component herhaalt de geometrie omdat de chrome een inline SVG nodig heeft | — | — |
| `BugReportModal.tsx` | Het **BSL-4 FIELD REPORT**: gecentreerde dialoog (portaal) met vier categorie-knoppen (`Visual / Map`, `Gameplay / Balance`, `Audio / Controls`, `Other`), een omschrijving, en de diagnostiek die meegaat — versie, seed, dag, mode, pathogeen/difficulty, origin, tabzichtbaarheid, viewport en een samenvatting van browser/OS, nooit de ruwe user agent of de strainnaam. `SUBMIT ON GITHUB ↗` is een gewone link naar de vorm van het gedetecteerde platform (`issues/new?template=mobile-bug.yml` of `desktop-bug.yml`) met titel en body ingevuld, `COPY REPORT FOR DISCORD` zet hetzelfde blok op het klembord ("Copied — paste in #bug-reports"), `OPEN DISCORD ↗` opent de invite; Esc sluit en Tab blijft in de kaart | `st`, `onClose`, `bugReport.ts`, `src/config.ts` | Categorie kiezen, typen, naar GitHub, kopiëren, Discord openen, sluiten |
| `FieldManualModal.tsx` | Het **BSL-4 FIELD MANUAL**: gecentreerde dialoog (portaal) met vier tabs — `OVERVIEW`, `BSL-4 LAB & INCUBATION`, `COVERT OPS & INTEL`, `CONTROLS & SHORTCUTS` — elk een lead en zes term/notitie-regels in twee kolommen; pijlen wisselen van tab, Tab blijft in de kaart, Esc sluit en focus gaat terug naar de knop die hem opende | — | Tab kiezen (klik of ←/→), sluiten (×, Esc) |
| `ReplayBanner.tsx` | REPLAY-strip met STOP (portaal) | `onStop`, `dormant` | Replay stoppen |
| `LiveRegion.tsx` | Eén sr-only `role="status"`-regel voor de voorlezer (portaal op `body`) | `useBulletin`-tekst | — |
| `HelpTip.tsx` | Uitleg bij een readout, op hover **en** toetsenbordfocus; portaal op `body` wegens `backdrop-filter`-stapeling | `text`, `align` | Tip openen/sluiten |
| `InfiltrationModal.tsx` | De COVERT OPS-terminal: een gecentreerde dialoog met het protocol van de gekozen institutie, een BYPASS- en een EXECUTE-knop, en na de order het verdict (`CLEAN EXECUTION` / `TRACE DETECTED`); Esc is de bypass, Tab blijft binnen de kaart | `infiltrationChallenge`, `INFILTRATION`, `PROTOCOL_FOR`, `INSTITUTIONS`, `OPERATIONS`/`opCost` | Frequenties zetten, logregels of cijfers maskeren, order uitvoeren of overslaan |
| `readoutHelp.ts` | De vier vaste uitlegteksten (travel, alert, threat, capacity), één kopie voor beide layouts | — | — |
| `useBulletin.ts` | Houdt het nieuwste milestone-bulletin 7 s vast; deelt `advanceAnnouncements` met de live region | `st.news`, `speed`, `st.phase` | — |
| `useFlashClass.ts` | Zet een class even op een element zodat een one-shot keyframe opnieuw kan lopen | — | — |
| `useAudio.ts` | De mute-voorkeur als React-state via `useSyncExternalStore`; de engine bezit de waarde en de opslag | `isMuted`, `subscribeAudio` | — |

### Hulpbronnen buiten `src/components/`

- `src/tooltipLines.ts` — de tooltipregels als functie van de onderdelen en de compacte stand; vast
 gelegd in `scripts/tooltip.test.mjs`.
- `src/tooltipGeometry.ts` — `TIP_STANDOFF` (4 kaarteenheden) en `TIP_LINE_STEP` (13 px), gedeeld met
  de dev-audit zodat er geen tweede kopie kan afwijken.
- `src/useReducedMotion.ts` — leest `prefers-reduced-motion` in JS, omdat CSS `<animateMotion>` en
  OrbitControls niet kan stoppen.
- `src/game/institutions.ts` — de drie instituties (`INSTITUTIONS`, `INSTITUTION_ORDER`), de dial
  (`INSTITUTION`: alertstap 25, harden bij 60, verval 0,3/dag, 6 dagen compromised, +35%) en
  `institutionStance` en sinds de counter-intelligence-ronde `institutionEscalation` +
  `COUNTERMEASURES` (ronde 32/70, uit alert, `opUses`, `attention` en `cure`). Alleen afgeleiden van
  wat de run al bijhoudt: geen klok, geen RNG, geen UI-staat.
- `src/game/casefile.ts` — `caseFile(st)`: de pure lezing achter de dossier-lade en de eindschermregel
  (specimens met `[EV-nn]`, live synergiën, tegenmaatregelen, milestone-rapporten). Wordt door
  `CaseFile.tsx` en `EndScreen.tsx` gelezen en schrijft niets terug.
- `src/audio/soundscape.ts` — de procedurele geluidsmotor: vijf cues (`click`, `ping`, `lock`,
  `alert`, `milestone`), een luie `AudioContext` die pas op het eerste gebaar ontstaat, een
  master-gain van 0,22, en `pandemic.audio.v1` voor de mute-stand. Geen audiobestanden, geen
  `Math.random` (de ruis komt uit een deterministische LCG), en in Node of een browser zonder audio
  doet elke functie niets. Getest in `scripts/audio.test.mjs`.
- `src/dev/uiAudit.ts` — dev-only meetinstrument (zie §5); `src/main.tsx` importeert het alleen achter
  `import.meta.env.DEV`, dus een productiebuild bevat het niet.

---

## 3. Visuele stijl, lay-out & responsive opzet

### CSS-aanpak

- **Eén globaal stylesheet**, `src/styles.css` (6877 regels), geïmporteerd in `src/main.tsx`. Geen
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
  onder de HUD, het instrumentenraster op de labpagina en de rollende scanlijn over de nieuwsinsert
  zijn `display: none` (`.news-scan` blijft in de DOM staan).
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

**Classic** — `.game` is een flexkolom: `.hud` (78px, `flex: 0 0 auto`) en `.stage` (flex: 1, rij).
De kaartkolom is `flex: 1`; de rail is `flex: 0 0 396px`. Er is geen ticker meer: een kop bereikt
de speler via de nieuwsdesk (milestones) en de live region, en in de open layout via de intel-pil.
De legenda krijgt een eigen kolom van 172px (`--card-column`).

**De rail is drie kamers** — boven in de rail staat een `.side-tabs`-tablist (Status / Actions /
Region, `role="tab"` met `aria-selected`); daaronder is `.side-body` de enige scrollende laag, zodat
de rail nooit zelf zijn kop wegscrolt. De rail **opent op Actions**: een run is een operatie, niet een
readout. Een run zet zijn origin meteen als `pickedRegion` (de kaart tekent die selectie), maar dat is
de staat van het spel en geen leesopdracht van de speler — de autoswitch volgt daarom alleen een klik
die de speler zélf daarna doet.

| Tab | Pathogen-stoel | Wereld-stoel |
|---|---|---|
| **Status** | ziektekaart met de drie stats, fear-meter en een compacte `BioScan25D` (de plaat op 76×96 px, in zijn eigen box geschaald), daaronder de genome-samenvatting en de labdeur | het **Global Response**-paneel met de drie leesregels |
| **Actions** | **OPERATIONS** (vijf knoppen, één per rij, elk met prijs en blokkeerreden) en de spore-knop als de fungus die heeft | **RESPONSE** met de drie orders (zie hieronder) |
| **Region** | het dossier van het gekozen land, of "Click a country on the map to open its dossier here." | idem |

Elke order in **RESPONSE** is één solide kaart (`cure-lever`): de opdracht groot (`FUND PROTOCOL`,
`ROLL OUT DOSES`, `ENFORCE LOCKDOWN`), de rekening ernaast (`$6.0M`), de lijn waarop het geboekt
wordt (`FUND THE LABS`, `VACCINATE TARGET`, `CLOSE BORDERS`) en wat het koopt (`+10 CAPACITY`,
`TARGET UNITED STATES`). Een geblokkeerde order is een mat paneel met de reden in amber, uit
`cureBlocked`. Dezelfde woorden staan in de strip van de open layout, uit één module
(`components/cureCopy.ts`), zodat de twee layouts niet uit elkaar kunnen lopen.

De rail is de scrollende laag: `.side-body` heeft `overflow-y: auto` en de kamers zitten erin, dus de
tablist blijft staan terwijl een lange kamer scrolt. De Status-kamer van een virus paste op 1024×640
precies (502 px in 502 px) doordat de plaat, de genome-rijen en de labdeur in de rail compacter zijn
dan op de labpagina; met de drie institutiemeters erbij (~40 px, drie regels van 11 px) scrolt die
kamer daar nu een klein stuk, want `.side-body` is de scrollende laag. De labdeur is daarom niet meer
sticky maar scrolt mee — een sticky deur hing over de laatste genome-regel. De voetbalk van de rail
(`WORLD SUMMARY`) wrapt sinds deze ronde naar twee regels in plaats van voorbij de rail te lopen:
één regel was 416 px breed in een rail van 359/395 px, waardoor het laatste cijfer achter de rand
verdween. De dev-audit meet dat nu als `worldsummaryNoOverflow`. Op de labpagina en in de setup blijven de volledige maten staan.

De labdeur leest ook waaróm hij lonkt. `labDoorStatus` (`components/labDoorStatus.ts`) geeft `MUTATION READY`
als er net een cultuur is geland — de dag zelf en de dag erna — en `READY TO EVOLVE` zodra geen cultuur
loopt en de beurs de goedkoopste vrijgespeelde trait kan betalen. De rail drukt dat als tweede regel onder
`OPEN LABORATORY` (`.rld-flag`, met de bestaande koperen halo), de open layout als `tc-door-flag` onder de
DNA-kaart; beide lezen dezelfde functie en dus dezelfde prijsregel als het dossier. De HUD en de
theatre-kaart dragen de `DnaHelix` sindsdien als `compact`: alleen de plaat, zonder de `LOCUS MATCH`-strip
die daar een tweede readout in één cel was en de cure-cel dichtkneep.

Een klik op een land op de kaart zet `pickedRegion` en schakelt de rail naar Region; alleen een
*wijziging* doet dat, zodat de origin-selectie bij de start de rail op Actions laat staan. De tabkeuze
is UI-staat (welke kamer je leest), nooit een afgeleide van `GameState`, en `initialTab` bestaat alleen
zodat de render-tests elke kamer los kunnen mounten.

**Open (theatre)** — `.theatre` is `position: relative` met `container-type: inline-size`; de kaart is
full-bleed, `.theatre-chrome` ligt als `position: absolute; inset: 0; z-index: 5` overheen met
`pointer-events: none` op de laag en `auto` op de kaarten. Vier clusters op `--tc-edge` (18px) in de hoeken, een intel-pil onderin (`max-width: 44vw`, onder 1100px `34vw`), de layout-/view-toggles op `top: 18px; left: 50%`, en de pauzebadge op de linker rail boven de speed-chips. De pil wrapt: een
kop van veertien woorden krijgt een tweede regel (`-webkit-line-clamp: 2`, `text-overflow: clip`) in
plaats van een ellips, zodat de live desk-kop leesbaar blijft waar de pil smal is.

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
    staat en de haarlijn van de run anders wegvalt. Hoveren kleurt het land koper: hier is de klik een keuze,
  geen dossier. De landenlijst in de sticky voet is dezelfde ingang: het gekozen land gaat als
  `preview` naar de kaart, zodat het dezelfde ring krijgt als onder de muis en de camera er met een
  `flyTo` naartoe loopt; de muis wint zolang hij boven de kaart hangt, en `mouseout` geeft de ring
  terug aan de lijst (`src/mapFocus.ts`). Naast de titel staat het merk
  (`BrandLogo.tsx`, 38px) in één lockup met de wordmark: de kicker erboven is 10px letterspaced caps
  die de kolom al vullen, dus het embleem daarbinnen brak het label in tweeën — vandaar
  `white-space: nowrap` op de kicker en het merk naast de titel. Dezelfde vorm komt uit
  `public/favicon.svg`: de favicon laadt dat bestand en de itch-zip neemt het mee.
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

### De drie instituties (Lab, Regulator, Media)

Sinds deze ronde zijn de drie instituties echte simulatie-objecten. `GameState.institutions` houdt per
instituut (`lab` / `regulator` / `media`) een `alert` (0–100), de afgeleide `stance` (`normal` |
`compromised` | `hardened`), de dag van de laatste treffer (`hitDay`) en een `warned`-vlag. De regels
staan in `src/game/institutions.ts` en worden maar op één plek toegepast:

- **Een geslaagde operatie** boekt op zijn doel (`hack` → lab, `bribe` → regulator, `trial` → media),
  zet dat instituut zes dagen op `compromised` (de stance wordt uit `day − hitDay` afgeleid, niet als
  countdown bewaard) en verhoogt `alert` met 25. De bestaande effecten — cure −10, capacity −18,
  `trial` ×0,55 — blijven precies zoals ze waren; `variant` en `rollout` raken geen instituut.
- **Bij `alert` ≥ 60** is het instituut `hardened`: de volgende operatie op datzelfde instituut kost
  35% meer (afgerond op hele credits in `opCost`), en er gaat één keer een milestone de wereld in
  (topic `cure` voor lab en regulator, `detection` voor media). Gehardend gaat vóór gekocht: de audit
  verdwijnt niet omdat het even stil is.
- **Een stille dag** laat `alert` met 0,3 zakken — nooit op de dag van de treffer — zodat spreiden
  over de drie instituties loont en hameren op één ervan duur wordt. `stepDay` schrijft daarbij
  alleen in `institutions`; de balans blijft dus **222/288** en de cure-sweep ongewijzigd.

De rail leest dat in **Status**, direct onder de ziektekaart (pathogeen) of onder **Global Response**
(wereld): één `--panel-2`-kaart met `1px solid var(--line)`, `--radius` en 14px goot, drie rijen met
naam, badge (`NORMAL` in `--muted`, `COMPROMISED` in koper, `HARDENED` in amber `--sev`) en een
4px-alertbalk met het getal ernaast.

Onder die balk leest elke rij de eigen meter van het instituut, en die komt uit cijfers die de run al
bijhoudt: **Lab** toont `RESEARCH` met `researchCapacity`, **Regulator** `APPROVAL` met `cure` (het
tempo dat hij goedkeurt) en **Media** `ATTENTION` met `attention × 100`. Naast de waarde staat de
toestand van dat cijfer: `sequencing intact`, `signing on time` of `desk quiet`, en zodra een operatie
binnen het venster valt `queue sabotaged 4d ago`, `signatures held 12d ago` of `sceptical`.
`institutionReading` in `institutions.ts` is een pure leesfunctie: `st.ops` (de dag van de laatste
operatie) en `opEffects` (de trial met zijn einddag) zijn bestaande velden, dus de kaart voegt geen
staat en geen simulatieregel toe; `scripts/ui.test.mjs` houdt de drie meters en de gebogen toestand
vast.

In **Actions** draagt elke operatie één 11px-regel met het doel
(`LAB` / `REGULATOR` / `MEDIA`), de stance en de alert; bij `hardened` staat er `+35%` bij, zodat de
prijs op de knop staat vóór de weigering hem noemt. Alles is afgeleid uit `GameState`; er is geen
UI-staat bijgekomen.

Gemeten op 1024×640 en 1440×900, op beide stoelen: `__uiAudit()` geeft `pass: true` (geen collisions,
geen fails), `__uiAuditClips()` geen clips, het blok heeft 12px lucht onder de kaart erboven, en
`scrollWidth == clientWidth` voor blok en rail (bar 4px, namen niet afgekapt).

### Counter-intelligence (tegenmaatregelen)

De drie instituties hebben naast hun alert (`institutionStance`) een **escalatieronde** die de rail en
het casefile lezen: `institutionEscalation(st, id)` geeft `NOMINAL` → `HEIGHTENED` → `LOCKDOWN` plus
de maatregel die erbij hoort (`COUNTERMEASURES`: *Air-Gapped Servers*, *Chain-of-Custody Audit*,
*Emergency Protocol*, *Precautionary Recall*, *WHO Fact-Check Taskforce*, *Broadcast Embargo*).

De score is een lezing van cijfers die de run al bijhoudt — alert, het aantal operaties tegen díe
instantie (`opUses`), wereldwijde aandacht (`attention` × 100) en cure-voortgang (`cure`), met een
paar punten extra voor een lopende retracted trial — gewogen per instantie (de media kijkt meer naar
aandacht, het lab meer naar de cure). De rondes liggen op 32 en 70; puur, deterministisch, geen klok
en geen RNG.

De kaart toont per geëscaleerde instantie een compacte badge (`CI HEIGHTENED` / `CI LOCKDOWN`), de
naam van de maatregel, de cijfers waar de ronde uit volgt en één regel uitleg; op schermen ≤760px
hoog valt die regel weg zodat de rail niet gaat scrollen. In `mode === "cure"` is elke instantie
`NOMINAL` — er zijn geen operaties om op te antwoorden. De maatregel is een *lezing*, geen nieuwe
modifier: de enige prikkel die escalatie meebrengt is de bestaande 35%-toeslag op een geharde
instantie, dus de gekalibreerde sweeps (222/288, cure zonder timeouts) blijven identiek.

### Covert Ops: de infiltratieconsole

Een order tegen een institutie is sinds deze ronde een klein protocol in plaats van één klik. De
directe order blijft bestaan: `runOperation` is nog steeds wat de klok en elke sweep gebruiken, dus
`222/288`, `replay.test.mjs` en de cure-sweep zien exact dezelfde run. Wat erbij kwam is
twee-lagig:

- **De uitdaging** (`src/game/institutions.ts`). `infiltrationChallenge(st, institution, op)` bouwt uit
  `seed`, `day`, de institutie en de operatie-id één van drie protocollen, met een lokale hash — geen
  `Date.now()`, geen trekking uit `st.rng`, dus een terminal die opnieuw opent in dezelfde staat geeft
  hetzelfde bord. De drie taken:
  * **Research Consortium — `SIGNAL ALIGNMENT`**: drie dataknooppunten met een carrier in MHz; de
    speler zet elk knooppunt op `LOW` (< 1.000), `MID` (1.000–2.999) of `HIGH` (≥ 3.000). De drie
    banden zijn een rotatie vanaf een geseede offset, dus altijd drie verschillende noden.
  * **Global Health Regulator — `AUDIT REDACTION`**: vijf inspectieregels waarvan er precies twee de
    regel breken die in de briefing staat: een stempel buiten 09:00–17:00 of een ondertekenaar die
    niet op de audit-roster staat (`AUDIT_ROSTER`).
  * **World News Network — `DATA SCRUBBING`**: zes trial-armen waarvan er twee een onmogelijk
    sterftecijfer hebben (meer doden dan deelnemers); die twee moeten gemaskeerd worden.
- **De afhandeling** (`runInfiltration` in `sim.ts`). De order loopt altijd door `runOperation`, dus
  de speler loopt nooit vast. **Clean** geeft +25% op het resultaat (hack −12,5 cure, bribe −22,5
  capaciteit, trial 0,55 → 0,4375) en haalt 10 alert van de klap af; **bypass of fout** laat het
  standaardeffect staan en zet 10 alert erbij. Beide worden in `st.infiltrations` gelogd en door
  `caseFile` als **COVERT OPERATIONS** in het STRAIN DOSSIER gezet (`CLEAN` in koper, `BYPASS` in
  amber), met de dag, de order en de institutie. De nieuwsregel is `UNDETECTED BREACH // ALERT
  SUPPRESSED` of `TRACE DETECTED // ESCALATION +10`.

De console (`InfiltrationModal.tsx`) opent vanuit de **Actions**-tab van de rail, houdt de klok vast
zolang hij staat (`App.tsx` slaat `stepDay` over), zet de wereld eronder op `inert`, focust de
dialoog en houdt Tab binnen de kaart. `Esc` is de bypass, ook in de resultaatfase (dan sluit hij
alleen). De twee orders die op de wereld zelf zijn gericht — *Release a variant* en *Sabotage the
rollout* — openen geen terminal: er is geen institutie om langs te komen, dus die blijven één klik.
De golf en de rollout zijn daarmee ook de enige operaties die geen `infiltrations`-regel schrijven.

Gemeten op 1024×640 en 1440×900: de kaart is 560 px breed en 349 px hoog (signal), 347 (redaction)
en 379 (scrub), met `scrollHeight == clientHeight` en `scrollWidth == clientWidth` — geen scrollbar,
en de operator-kolom is 132 px zodat `UNLISTED CONTRACTOR` voluit leesbaar is. Op 1024×640 staat de
kaart van 145 tot 495 px, met de pagina op precies 640 px. `__uiAuditAll({widths:[1024,1440]})` geeft
`pass: true`; de browsercontrole deed een clean hack (cure 85,7% → 73,2%, 9 → 5 credits, alert
gedempt), een bypass via Esc (6 credits, `TRACE DETECTED // ESCALATION +10`) en een clean trial
(`UNDETECTED BREACH`), waarna het dossier beide orders toonde. `scripts/infiltration.test.mjs` houdt
de protocollen, de determinisme, de +25%, de alertdemping, de bypass en het ongewijzigde
`runOperation` vast (12 tests).

### Veldmonsters en vector-breach (de kaart als actie)

De kaart was een readout met twee manieren om te klikken (een land, een DNA-bubbel). Sinds deze ronde
draagt hij twee echte speler-acties, en beide leven in `src/game/sim.ts` zodat de simulatie ze bezit.

- **Field samples** (`GameState.fieldSamples`). `stepDay` laat in een **live pathogeen-run** maximaal
twee monsters op de kaart staan, alleen in landen waar de golf die dag groeide (`newByRegion > 0`) en
met minstens 250 besmettingen. De trekking is een hash van `seed`, `day` en de regiocode — geen RNG,
geen klok — dus een replay zet ze op dezelfde dag in hetzelfde land. Een monster betaalt 2–4 DNA en
vervalt na vijf simulatiedagen; een klik op de marker bankiert het meteen en meldt
`SAMPLE HARVESTED // +3 DNA FROM <REGION>` op de nieuwsregel (atmosfeer, geen onderbreking).
- `GameState.live` is de scheiding met de gekalibreerde sweeps: `startGame` zet hem alleen op verzoek,
`App` en de fixture-links doen dat, en `advanceFieldSamples` keert direct terug als hij uit staat. De
288-run gate en `balance:cure` zien dus een lege array en exact dezelfde DNA-totalen; de field-test in
`scripts/field.test.mjs` houdt dat vast (60 dagen sweep = 0 samples).
- **Vector Breach** (`breachContainment`). Een geselecteerd land met gesloten grenzen en minstens één
vectorroute (`t_air1`, `t_water1` of `t_bird`) krijgt in het **Region**-dossier de order
`BREACH CONTAINMENT // 4 DNA`. Die forceert een corridor naar de buur met de laagste alert (en anders
de grootste vrije bevolking), zaait daar een kleine gecontroleerde impuls (`0.00002 × bevolking`, plus
luchtvaartbonus) en zet het land tien dagen op cooldown (`breachDays`). De knop is een gewoon mat
paneel; is hij dicht, dan leest de knop de reden uit `breachBlocked` (`BORDERS STILL OPEN`,
`REQUIRES AIR 1, WATER 1 OR BIRD 1`, `COOLING DOWN // 7D`, `NEED 2 MORE DNA`), precies zoals de
operatie- en evolutieknoppen dat doen. De simulatie pusht de daad als milestone
(`VECTOR BREACH // … CORRIDOR INTO …`), zodat de nieuwsdesk hem laat zien.
- **Beeld**. `MapView` tekent elk monster als `[DNA +n]` in koper op 11px mono met `tabular-nums`, één
regel onder de regiocentroïde zodat de naam en de DNA-bubbel vrij blijven; het is een echte knop met
een `aria-label` dat land, bedrag en resterende dagen noemt, dus Tab en Enter werken. Dezelfde marker
staat in classic en in de theatre, want beide layouts delen dezelfde `MapView`. Een bijna vervallen
monster (1 dag) staat op 55% opacity; de ademhaling is één rustige ring en valt onder
`prefers-reduced-motion` weg.

De balans is niet aangeraakt: geen enkele sweep of clock roept deze acties aan, en de spawn leest alleen
state die de tick al schrijft.

### De vaccin-infiltratietak

De genenboom heeft er een tweede manier bij om de kuur te bestrijden: niet sneller zijn dan het
programma, maar erin zitten. De tak staat in `NODES` (`evolution.ts`) onder **Abilities**, tiers 4–6:

| Node | Tier | DNA | Effect |
|---|---|---|---|
| **Cold-Chain Drift** (`n_vacc1`) | 4 | 12 | `vaccineSlow: 0.35` — de rollout zet 35% minder zieken om in immuun, en alleen waar de uitbraak al loopt |
| **Antigenic Mimicry** (`n_vacc2`) | 5 | 20 | `researchDrain: 0.25` — de `researchCapacity`-term in de kuursnelheid telt voor driekwart mee |
| **Batch Contamination** (`n_vacc3`) | 6 | 34 | `shock: "contamination"` — eenmalig bij aankoop: 15% van de wereldwijde immuniteit wordt weer besmetting, plus +25 alert voor `lab` en `regulator` |

Cold-Chain Drift is bereikbaar via basis-transmissie **of** drug resistance: `requiresAny` is de
"of"-vorm naast `requires`, in `canBuy`/`isLocked` geëvalueerd (`entersByAny`) en in `layoutLattice`
als prerequisite-lijn per mogelijke ouder getekend. De effecten leven als getallen op de node en komen
via `deriveStats` in `DiseaseStats.vaccine`/`.research`; `stepDay` leest ze op twee plekken — de
`recovered`-term per regio (`× vaccineMul`) en de capaciteitsterm van de kuursnelheid (`labStock`).
Batch Contamination is de enige aankoop met een eenmalige gebeurtenis: `buyNode` roept `contaminate()`,
dat de regio's in vaste orde afloopt (deterministisch, geen RNG) en `lab` en `regulator` via dezelfde
`raiseInstitutionAlert` laat hardenen als hun alert over de 60 gaat.

In het lab zijn het gewone matte hexen — koper voor betaalbaar en gekocht, staal voor geselecteerd,
geen gloed — met de bestaande tegelstijl. Het dossier toont de chips (`−35% vaccine`, `−25% lab
rate`, `one-shot`), de prijs, "Requires any of …" en bij de laatste stap "One-shot: lab + regulator
+25 alert"; die twee regels staan op de 11px-vloer (`.insp-line.req`/`.shock`) in plaats van de 10px
microregel van het dossier. Op 1024×640 en 1440×900 geeft `__uiAudit()` `pass: true`, geen clips, en
`scrollWidth == clientWidth` voor lattice en dossier; Air 1 → Cold-Chain Drift is in de browser echt
gekocht (koper → gekocht, dossierknop "DEVOLVE +9 DNA").

De balans is niet aangeraakt: de sweeps kopen alleen hun vaste `build`, en `autoEvolve` slaat elke
`manual`-node over, dus de gate blijft **222/288** en `npm run balance:cure` is rij voor rij identiek
(`idle` 0/24 in alle negen rijen, dezelfde dagen en percentages).

### Het laboratorium: de BSL-4 Pathogen Workbench

De labpagina is een instrumentenpaneel in drie kolommen, met de klok vast en de wereld ongewijzigd.
`.lab-screen` is één grid van `48px minmax(0, 1fr) 30px` op `100vh` met `overflow: hidden`: de topbar
kan door geen enkele tier worden weggeduwd en de statusregel staat altijd in beeld.

- **Topbar** (`.lab-header`, 48px, `#171c22`, hairline `#232c36`): drie zones in één grid — links
  `← RETURN TO WORLD MAP` (op een 1024-venster de korte vorm `← MAP`), in het midden de chip
  `STATUS: SIMULATION CLOCK HELD // BSL-4 LOCKDOWN` (kort: `CLOCK HELD // BSL-4`), rechts
  `DNA RESERVES: n` in koper met de helix en de amber chip `COMPLEXITY SURCHARGE: +n DNA`, beide in
  `tabular-nums`. De paginatitel staat `sr-only` in de balk, zodat openen nog steeds de kop focust.
  De korte labels zijn extra spans die onder 1180px de lange vervangen.
- **Drie kolommen** (`.lab-body`): `240px minmax(0, 1fr) 282px`, 12px goot en 12px padding. De
  rechtertrack is 282 zodat de assay-kaart met haar twee 1px-randen 280 meet; onder 1500px wordt de
  linkerkolom 214 en de goot/padding 10, zodat de matrix op 1440 het veld van 900px zonder scroll
  toont.
- **SPECIMEN BAY** (links, drie gestapelde instrumenten met elk een eigen kop):
  - `OPTICAL ASSAY // VIROLOGY SCAN` — de `MicroscopeView` (`/micrograph.jpg`) in een ronde lens met
    vier haarlijnige `L`-hoekmarkeringen (`.wb-corner`), en een amber status-LED in de kop.
  - `GENOMIC STRUCTURE // SEQUENCE 260 DNA` — de `DnaHelix` direct onder de kop, met daarnaast de
    drie `key : value`-rijen `INFECTIVITY`, `SEVERITY` en `MUTATION COMPLEXITY` (tabular-nums).
  - `CLONING SYSTEM // CLONE BANK` — altijd aanwezig, dus ook voor een bacterie of schimmel. Bij een
    virus de `LabBench`: `INCUBATORS`-kop, één LED per cultuur, `INFECTIVITY` en `LYTIC EVENTS`, en
    de knop `DEPLOY CLONE CULTURE` met `+N infectivity · n DNA` — dezelfde aankoop als de
    `CLONING`-tab, uit `CLONE_IDS` en `nodeCost`, met de reden (`NO BENCH TIME`, `BANK FULL`,
    `NEED n MORE DNA`) als hij dicht is. Bij een niet-virusstam staat de bank op standby:
    `NOT APPLICABLE`, dowwe LED's, `culturing is a virus rule`. De bank hangt met
    `margin-top: auto` aan de voet van de kolom.
- **PATHOGEN MUTATION MATRIX** (midden, `1fr`): de vier sectietabs (`TRANSMISSION`, `SYMPTOMS`,
  `ABILITIES`, `VACCINE INFILTRATION`) met hun `gekocht/totaal`, bij een virus ook `CLONING` en de
  pathogeen-eigen kamer, en daaronder het canvas (`.lat-stage`, `#101317` met het tactische raster,
  `overflow: auto`). De cellen meten 88×76,21: de breedte is 15% kleiner dan de 104 van `layoutTree`,
  de hoogte is 88 × √3/2 zodat de zeshoek **regulier** is (1,1547 breed op hoog, gelijke zijden) en
  niet meer verticaal wordt uitgerekt zoals de oude 88×96 (die de 104×114-verhouding vasthield, +26%
  hoog). De iconen zijn 18px, de namen en prijzen 11px, de prerequisite-lijnen 1px, en elke cel draagt
  een LED linksboven: amber `#e08244` zodra de soort de trait heeft, staalblauw `#4b96e6` als hij
  beschikbaar is, slate als hij vergrendeld is. De lijnen gaan van celcentrum naar celcentrum en
  liggen onder de tegels, dus de kortere hoogte laat alleen meer lijn tussen de rijen zien; de
  posities komen uit `layoutTree` (bevroren) en de `.lat-edges`-SVG draagt `viewBox="0 0 900 710"`
  met `preserveAspectRatio="xMidYMid meet"`, zodat één SVG-eenheid één CSS-pixel blijft en een
  stylesheet de lijnen nooit kan samendrukken. De `.lat`-container houdt zijn eigen
  `layoutLattice`-hoogte (geen `height: 100%`), zodat de SVG-verhouding niet van de kolom afhangt.
- **ASSAY DOSSIER** (rechts, 280px): `TraitDossier` opent met de naam, de badge en de beschrijving
  van de gehoverde/gekozen node. Daaronder `.dossier-tissue`: de 2.5D-weergave (`BioScan25D`, dezelfde
  component als de rail, thumbnail van 96–112px breed met kop, pills en diagnose verborgen) naast het
  effectenrapport als `key : value` (`REPLICATION RATE`, `SEVERITY`, `LETHALITY`, `CURE ATTENUATION`,
  `INSTITUTION ALERT`, `GENOME COMPLEXITY`) met een 3px-track per regel. Daaronder de chips,
  `PREREQUISITES:` als pills, en vastgepind aan de voet `EVOLVE MUTATION // n DNA` of `DEVOLVE`
  (`position: sticky; bottom: 0`). Een dichte knop noemt zijn reden in plaats van `LOCKED`:
  `REQUIRES NAUSEA` (of `REQUIRES AIR 1 OR WATER 1` bij een of-of-fork), `BLOCKED BY <TRAIT>` als de
  afgeslagen fork al gekozen is, `INCUBATION SLOT BUSY` zolang een andere cultuur in het slot staat,
  en `NEED n MORE DNA`; de `title` zegt hetzelfde in één volzin.
  Bij het openen van het lab en bij elke tabwissel staat de **eerste betaalbare, vrijgespeelde en
  nog niet gekochte node** klaar, zodat de CTA meteen `EVOLVE` leest en actief is; is niets
  betaalbaar, dan wordt het de eerste vrijgespeelde node — een `LOCKED`-node is alleen te zien
  doordat de speler hem zelf aanwijst of aanklikt. De selectie wordt pas herzien op een tabwissel of
  een aankoop, nooit op een hover of een DNA-tik, zodat een gelezen dossier blijft staan.
  De kamer waarin het lab **opent** is de eerste boom (`TRANSMISSION`, `SYMPTOMS`, `ABILITIES`,
  `VACCINE INFILTRATION`) met zo'n betaalbare trait; is die er niet, de eerste boom met een
  vrijgespeelde trait, dan de eerste boom met iets onbezits, en pas dan `TRANSMISSION`. `CLONING` en
  de unieke kracht zijn nooit de openingskamer: ze tekenen geen lattice en hebben geen
  `EVOLVE`-knop, dus een late run (`day=8000`, eerste boom leeg of vol) opent alsnog op een
  `.lat-stage` met een levende CTA.
- **Mutatie-incubatie** (spelerpad; `GameState.incubating`): een trait die de speler in het lab kiest
  wordt **niet** meteen gekocht. `startIncubation` reserveert de prijs (`st.dna` gaat er direct af),
  zet één cultuur in het slot en `stepDay` telt de dagen af; op de laatste dag landt de trait in
  `st.purchased` en in `st.incubated` (de vlag die synergiën laten meetellen), met
  `st.lastCulture` voor de labregel. Duur: `4 + (tier − 1)` dagen, virus −1, bacterie 0, schimmel +1,
  geklemd op **3–7**; deterministisch, dus `replay.test.mjs` blijft een functie van seed en dagen.
  Annuleren geeft de helft terug (`CULTURE_REFUND`). `buyNode` — de klok in een cure-run en élke
  balance-sweep — blijft **direct** kopen en zet nooit `incubated`, zodat de 222/288-gate en de
  cure-sweep exact de gekalibreerde tabellen meten.
- **Lab-protocollen op de lopende cultuur** (`LAB_PROTOCOL`, `alignmentPuzzle`, `alignSequence`,
  `titrationTarget`, `titrationReading`, `titrateCulture` in `sim.ts`; `Culture.stabilized` /
  `titrated`): twee optionele handelingen, elk **één keer per dish**, allebei gehasht uit `st.seed` +
  `nodeId` — geen `Date.now()`, geen trekking uit `st.rng`, dus het bord is dezelfde dag hetzelfde.
  **A — Genomic Sequence Alignment** in `GENOMIC STRUCTURE`: drie base-pair slots op de doelsequentie;
  klik, Enter of Space schuift door `A C G T`, de pijlen gaan beide kanten op. Een match zet
  `stabilized` en haalt **1 dag** van `daysLeft` (vloer 1, zodat de landing altijd via `stepDay`
  loopt). **B — Culture Media Titration** in `OPTICAL ASSAY`: een chip op de lens opent een strip met
  twee regelaars (pH 6,20–7,80 in 0,05; 32,0–42,0 °C in 0,1) en een resonantiepercentage; op ≥ 92%
  betaalt `CALIBRATE` **+2 DNA** via `grant` (dus ook in `dnaEarned`) en zet `titrated`. Buiten het
  venster gebeurt er niets en blijft de knop op `HOLD 92%`. Wie niets doet kweekt op de oude klok:
  geen sweep of replay raakt deze functies aan. Elk protocol komt als `LabProtocolRecord` in
  `st.labProtocols` en staat in het dossier onder `MUTATION INCUBATIONS` als `D<dag> <trait>
  ALIGNMENT|TITRATION` (kop `n LAB`, meegeteld in `EXHIBITS`). Beide strips zijn op 1024×640 en
  1440×900 gemeten: de bay blijft `scrollHeight == clientHeight` (540 en 800), de pagina precies 640
  en 900 hoog, de strip 26 px en de calibratie 192/188×98 px binnen de lens.
- **Genetische synergieën** (`SYNERGIES` in `evolution.ts`, 8 paren): Aerosol Vector (`t_air2` +
  `s_coughing`), Hydro-Contamination (`t_water2` + `s_diarrhoea`), Mutagenic Shield (`a_drug1` +
  `a_hard1`), Sterile Vector (`t_insect` + `s_anaemia`), Avian Pulmonary Load (`t_bird` +
  `s_pneumonia`), Necrotic Interface (`s_lesions` + `s_necrosis`), Cold-Chain Escape (`n_vacc1` +
  `a_drug2`) en Antigenic Smokescreen (`n_vacc2` + `s_immune_evasion`). Een paar telt alleen in
  `mode === "pathogen"` en alleen als **beide**
  helften via een cultuur zijn binnengekomen; de bonus (punten infectiviteit/severity/lethality,
  fracties voor `vaccine`/`research`) wordt in `recalcStats` opgeteld.
- **Workbench-weergave van de kweek**: de incuberende tegel draagt een pulserende stippellijn in
  `--holo` plus een 15px voortgangsring met `ND` (`.hex-culture`, `.hc-ring`); de Specimen Bay toont
  `ACTIVE CULTURE: <NODE> // ND` in de kop van `GENOMIC STRUCTURE`; het Assay Dossier toont vóór
  start `INCUBATION TIME: n DAYS` (met `SLOT BUSY` als een andere kweek loopt), tijdens de kweek
  `SEQUENCING IN PROGRESS — n DAYS REMAINING` met een live balk en `CANCEL CULTURE · +n DNA`, en de
  CTA leest `INCUBATING // ND`. De `SYNERGY LINK`-sectie toont `SYNERGY POTENTIAL` (met de partner en
  of die nog een cultuur nodig heeft) of `ACTIVE SYNERGY` met de effectregel.
- **Forensische laag** (over de drie kolommen heen, zonder extra regels of tracks):
  - `MicroscopeView` draagt een **crosshair-loep**: binnen de lens volgt een 44px vergrootglas
    (dezelfde plaat op 3×, met eigen kruisdraad) de pointer via twee CSS-variabelen, en rechtsonder
    in de lens staat de live veldcoördinaat `X 000 · Y 000` in tabular-nums. De meta-regel eronder
    leest `OPTICAL SCAN // 1200×` (de 400×-objectief en de strain zitten in de `title` en het
    `aria-label`). Klikken forceert nog steeds de lysis.
  - `DnaHelix` is inspecteerbaar: elke rung heeft een onzichtbare 5-units band; hover licht de rung
    staalblauw op en de strip eronder leest `LOCUS MATCH // RUNG 04/11 — n ACTIVE MARKERS`, standaard
    `LOCUS MATCH // n ACTIVE MARKERS`. Een klik unzipt de ladder en de strip houdt 2,6s
    `SEQUENCE UNZIPPED — <PATHOGEN> SIGNATURE ISOLATED` vast. De strip reserveert twee regels, zodat
    de kloonbank niet verspringt; op 640px hoogte levert de lens daar de ruimte voor (112px).
  - `BioScan25D` heeft een optionele `previewNode`. Raakt die node een orgaanzone, dan licht die zone
    **gestippeld en pulserend in `--holo`** op (`.bio-zone-aim` + `.bio-zone.is-projected`), terwijl de
    gekochte symptomen hun warme gloed houden; in het dossier verwoordt `.dossier-projected` het als
    `PROJECTED IMPACT // <SYSTEEM>`. Het dossier geeft `TraitDossier` die node mee zolang hij niet
    gekocht is; `projectedImpact()` leest dezelfde vijf tissue-lijsten als de zones.
  - `GenomeLattice` nummert de bewijzen: elk gekocht trait draagt `[EV-nn]` op de platte bovenrand van
    zijn tegel (alfabetisch genummerd, dus stabiel per genoom), en de cel onder de cursor draagt het
    nummer dat hij zou krijgen. De **active trace** tekent de keten van de geselecteerde node terug
    door al zijn `requires`/`requiresAny` als stippellijn in `--holo` (`.lat-edge.trace`, marcherende
    dash) met een haarlijnring op de betrokken tegels.
- **Statusregel** (`.lab-footer`, 30px, `#12171d`): `SELECTED: <TRAIT>` | `TIER <N> <CATEGORIE>` |
  `READY TO EVOLVE` / `LOCKED` / `EVOLVED` / `NEEDS n DNA`.

Gemeten op 1440×900: topbar 0..48px, bay 214px, matrix 904px (canvas 900 — geen scroll), assay 282
met een dossier van 280px, statusregel 870..900, CTA 38px hoog; `__uiAudit()` `pass: true` met 0
clips, 0 truncaties, geen collisions en `pageScroll [0, 0]`. Op 1024×640 staan de drie kolommen er nog
(214/1fr/282): de bay en het dossier scrollen niet (`[0, 0]`), de bankknop en de CTA vallen binnen het
scherm, het canvas scrollt 416px horizontaal over het bevroren veld van 900px, en de topbar draagt de
korte labels; ook daar `pass: true` met 0 clips. `__uiAuditAll({widths: [1024, 1440], tooltips: false})`
geeft `pass: true`. Een bacterium of schimmel houdt dezelfde kolom met de bank op standby, en ook dan
0 clips. Het contract houdt de maten vast: `lab.header` ≥48, `lab.tree.width` ≥820, `lab.hex.grid`
(32px lucht, geen overlap), `lab.stage` ≥380 en `lab.dossier.width` 280 ±1 — die laatste stond op 360
en is met deze opzet naar 280 gegaan.

### STRAIN DOSSIER en het evidence-label

`src/game/casefile.ts` bundelt wat de run heeft *bewezen*: de gekweekte en lopende mutaties met
dezelfde `[EV-nn]`-nummering als de tegels (alfabetisch over `st.purchased`; een lopende cultuur
draagt het nummer dat de cel krijgt), de live synergiën uit `activeSynergies`, de geëscaleerde
instituties uit `institutionEscalation` en de situatierapporten die de simulatie zélf als
`milestone` heeft gemarkeerd (`st.news.filter(n => n.milestone)`, nieuwste eerst, max. 10). Er wordt
geen proza teruggelezen.

In het laboratorium hangt de lade aan de statusbalk: **STRAIN DOSSIER** opent een paneel over de
werkbank (rechtsonder, `position: fixed`, max. 62vh met eigen scroll), zodat de bay en het dossier
niet worden opgeschoven en er geen scrollbar bij komt. De knop zelf draagt een koperen `NEW`-chip
zodra er bewijs is geland en de lade sinds die landing niet is geopend: `GameState.caseUnread` telt
de culturen die landen (`advanceIncubation`), `markCaseRead(st)` zet hem op nul wanneer de lade
tekent, en de chip verdwijnt daarmee ook over een paginawissel of een reload heen. De teller is een
leesbare badge, geen simulatiergel: er verandert niets aan wat `stepDay` berekent.

De landing wordt op de wereld gemeld waar de speler hem ziet: `advanceIncubation` pusht
`MUTATION STABILIZED // <NODE> EXPRESSED` als **milestone** (`pushMilestone`, kind `good`). Dat is
de bestaande meldweg van het wereldscherm: de nieuwsdesk snijdt er even mee in (zoals bij elke
gebeurtenis die de run echt verandert), de open layout print hem in zijn intel-pil, en de
voorlezerregel leest hem voor. De regel ontstaat in de simulatie zelf; de UI print alleen `text`.
Het casefile neemt hem daardoor ook op in **INTERCEPTED SITUATION REPORTS**.

Het eindscherm draagt dezelfde lezing als **STRAIN DOSSIER // RUN SUMMARY**: één plaat onder de
sparklines, alleen in pathogeenmodus (bij winst én verlies), met de voltooide mutaties (en het
aantal dat nog in de kweek staat), het aantal live synergiën en het aantal geactiveerde
tegenmaatregelen, plus de hoogste escalatieronde (`CI HEIGHTENED` / `CI LOCKDOWN`) in de kop. De
plaat leest `caseFile(st)`, dus de kaart kan geen run samenvatten die het lab anders toonde; op een
kort venster krimpt hij naar één regel per cijfer en blijft de sticky `.end-foot` de knop dragen.

De `SYNERGY POTENTIAL // PAIR WITH <PARTNER>`-regel in het Assay Dossier is een kruisverwijzing:
de partnernaam is een knop (`onJump`), `SidePanel` schakelt naar de kamer waarin die node woont
(`setTab`, `special` uit), selecteert hem en geeft de matrix een `focusNode` mee; `GenomeLattice`
scrollt die tegel in `.lat-stage` en zet de focus erop. De tabwissel zet `autoTab` op de nieuwe
sleutel, zodat de bestaande auto-select (die de eerste koopbare trait kiest) de sprong niet meteen
weer overschrijft.

Het `[EV-nn]`-label van een geselecteerde of gekweekte tegel wordt sinds deze ronde *buiten* de
zeshoek getekend, in de coördinatenruimte van de boom (`.hex-ev.is-float`, twaalf pixels boven de
bovenrand): de hexagon clipt zijn eigen kinderen, dus een label dat boven de rand moet zweven kan er
niet in staan. `layoutTree` kreeg daarvoor 12px bovenmarge, zodat de bovenste rij het label niet
kwijtraakt; de rail houdt het label binnen de tegel.

### Ondersteunde resoluties

De basiscompositie is een desktopgame van **1024 tot 1600 px breed**; 1440×900 is het referentievlak
en 1024×640 de ondergrens die op scherm is nagemeten. Onder 1024 px stapelt de app niet: `.game`
krijgt `min-width: 1024px` en het venster scrollt horizontaal, omdat de drijvende panelen anders over
de rail zouden vallen.

| Breedte | Wat er verandert |
|---|---|
| ≤ 1600 | Plafond van de sweeps; boven deze breedte rekt de kaart alleen mee |
| 1440 | Referentie: HUD vol, rail 396px, legenda naast de kaart |
| ≤ 1500 | Lab: linkerkolom 214px, 10px goten en padding, en 1px canvas-padding, zodat de matrix het veld van 900px zonder scroll toont |
| ≤ 1200 | HUD-gaps 8px, padding 10px |
| ≤ 1120 | HUD-cure 152px, strain 176px, rail 360px, setup-paneel 380px, starttitel 32px; **container query op de theatre**: het linkercluster vouwt naar een 2×2-blok (268px breed, 118px hoog) |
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

### Autosave, carrièrerecord en het veldhandboek (v1.0 pass 1)

Drie dingen die niet in de simulatie horen maar wel in de sessie: de run die je onderweg bent, de
reeks runs die je al hebt gedaan, en de uitleg die je één keer leest.

- **Opslag** (`src/game/storage.ts`). `pandemic.run.v1` bewaart `{v: 1, state}`: de hele `GameState`,
  die uit alleen platte data bestaat. `deserializeRun` weigert rommel, een afgelopen run en een save
  met een hogere `v`; `migrateSave` accepteert ook een bare state (v0) en vult velden die later zijn
  toegevoegd (`infiltrations`, `labProtocols`, `fieldSamples`, `moves`, …) met een lege lijst, zodat
  een oude save hervat wordt in plaats van weggegooid. Lezen en schrijven gaan door `try/catch` en
  door een `store()`-guard, dus privémodus of een volle schijf kost nooit de run. `pandemic.career.v1`
  bewaart het record: runs/wins/losses totaal, per pathogeen en per stoel, plus `bestDay` (de
  **snelste** winnende dag). `recordFinishedRun(st)` leest de afloop zoals `EndScreen` hem leest — de
  wereldstoel wint bij `lost` (de kuur is af) — en `tallyRun` is puur, zodat de tests geen browser
  nodig hebben.
- **Autosave** (`App.tsx`). Elke bump (dag, aankoop, operatie, labstap) herzet een timer van 900 ms;
  bij `pagehide`/`beforeunload` gaat er direct één write uit. Een afgelopen run wist het slot, net als
  `New outbreak` en `NEW OUTBREAK` op de start; een **fixture** (`?seed=…`) en een **replay** schrijven
  nooit, zodat een link die je bekijkt de bewaarde run niet overschrijft en het einde van een fixture
  die run ook niet wist. `CONTINUE SAVED RUN` zet de state terug en start **gepauzeerd** (`PAUSED`,
  snelheid 0), zodat de wereld geen dagen uitgeeft terwijl de speler de kaart leest.
- **Startscherm**. De savebalk is 49 px hoog en staat boven de setup (geen scroll op 1024×640: pagina
  640/640). De `SERVICE RECORD`-strip is 43 px en leest `SERVICE RECORD 1 RUNS 0 WINS 1 LOST — BEST DAY`
  plus `OUTBREAK w/n · RESPONSE w/n`. Het seedveld naast Random/Daily accepteert `#12345`, ` 42 ` en
  `0012`; al het andere (leeg, `12.5`, `0`, `abc`, > 999.999.999) zet de knop op slot met de regel
  "A seed is a whole number from 1 to 999,999,999." en de begin-knop disabled.
- **Veldhandboek**. `?` opent het (behalve in een invoerveld), `?` of Esc sluit het; de knop staat in
  de startkop en in de HUD (`FIELD MANUAL ?`) en in de theatre-toggles. De kaart is 760 px breed en
  tussen 259 en 307 px hoog, met `scrollHeight == clientHeight` op alle vier tabs bij 1024×640 en
  1440×900; `?` op de wereld zet `.game` op `inert`.
- **Eindrapport**. `COPY RUN SEED` kopieert exact `Seed #12345 · Virus · Brutal · Day 184` (de regel
  die `runSummaryLine` ook in de tests afdwingt) en toont daarna inline `COPIED` in koper, dat na 1,8 s
  terugvalt.

`scripts/storage.test.mjs` (11 tests) houdt de round-trip, de weigeringen, de v0/v1-migratie, de
seed-parser, de carrièretelling, de `won`-inversie van de wereldstoel en de bewaarde sleutelversies
vast; `scripts/storage-harness.ts` bundelt de module voor node.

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
- De mutatie-landing wordt op één plek gemeld: `advanceIncubation` pusht
  `MUTATION STABILIZED // <NODE> EXPRESSED` als milestone en telt `st.caseUnread` op. Het casefile
  leest die teller, de `milestone`-flags en `caseFile(st)` — nooit de regel zelf.
- Het eindscherm vertakt op `st.mode`, `st.phase` en `st.ending` (`collapse` / `cure` / `eradication` /
  `burnout`), niet op de titel die het toont.

### Wat de tests van de UI eisen

| Test | Wat hij afdwingt |
|---|---|
| `scripts/ui.test.mjs` | De rail is drie tabs en opent op **Actions** — ook als de run zijn origin al geselecteerd heeft, want dat is de staat van het spel en geen leesopdracht (alleen die kamer rendert); op de wereldstoel leest Status Global Response met de drie leesregels en géén Infectivity/body scan/RESPONSE/OPERATIONS/GENOME/labdeur, en draagt Actions RESPONSE met de drie orders (`FUND PROTOCOL`/`FUND THE LABS`/`+10 CAPACITY`, `ROLL OUT DOSES`/`VACCINATE TARGET`, `ENFORCE LOCKDOWN`/`CLOSE BORDERS`, `$6.0M`/`$5.0M`/`$4.0M`) en `$40m`; op de pathogenstoel draagt Status Infectivity, GENOME en de labdeur, Actions alle vijf operaties, en Region het dossier van het gekozen land of de hint "Click a country on the map to open its dossier here."; de open layout draagt dezelfde drie hefbomen op een eigen strip (met `$6m`/`$5m`/`$4m`, de landnaam als `TARGET` en de geblokkeerde reden), terwijl de pathogen-theatre ongewijzigd blijft; het startscherm biedt beide zijden en de difficulty-copy verschilt per stoel, terwijl de pathogen-blurb letterlijk gelijk blijft; de Status-kamer leest de drie instituties (drie namen, drie `normal`-badges, `NONE HARDENED`, de 4px-balk met de alert als breedte), een gekocht instituut leest `COMPROMISED` en een gehardend `HARDENED` met `1 HARDENED` in de kop, en elke operatie print zijn doel (`LAB`/`REGULATOR`/`MEDIA`) met stance en alert, met `+35%` zodra het doel gehardend is |
| `scripts/features.test.mjs` | De nieuwsdesk is leesbaar (`aside` zonder `aria-hidden`), heeft een echte sluitknop, verbergt alleen de footage (`aria-hidden`), speelt de clip muted/autoplay met poster, en gaat `inert` als de kaart dekt; het eindscherm toont grafiek, replay/deel/uitdaag-knoppen en unlocks; de cure-eindkaart leest de afloop om ("The cure holds" bij winst, "The outbreak is over" bij uitdoving, "THE PROGRAMME FAILED" bij verlies); de **STRAIN DOSSIER // RUN SUMMARY**-plaat staat op beide pathogeen-aflopen en niet op de wereldstoel; en de instituties doorlopen `normal → compromised → hardened`: één hack zet `alert` op 25 en het lab zes dagen op compromised, de derde hack op 75 laat het lab hardenen met één `warn`-milestone (topic `cure`), de volgende hack kost `ceil(7 × 1,35)` in plaats van 7, en tien stille dagen zakken `alert` met 3 zonder de prijs te vergeten |
| `scripts/storage.test.mjs` | De autosave is dezelfde run (dag, DNA, rng, regio's), rommel/een afgelopen run/een nieuwere `v` worden geweigerd, een v0- of v1-save met ontbrekende velden migreert naar lege lijsten, `parseSeed` neemt alleen 1–999.999.999, `runSummaryLine` print `Seed #12345 · Virus · Brutal · Day 184`, en het carrièrerecord telt runs/wins/losses per pathogeen en per stoel met de snelste winnende dag als `bestDay` (de wereldstoel wint bij `lost`) |
| `scripts/audio.test.mjs` | Elke cue is een no-op zonder `AudioContext` (Node), de mute-stand leest standaard aan, de voorkeur loopt heen en terug door de store, een store die gooit kost alleen de voorkeur, en subscribers horen elke wissel terwijl een reset ze dropt (5 tests) |
| `scripts/announce.test.mjs` | Alleen milestones worden gesproken; bij 2×/3× blijft het stil; de run van een nieuwe uitbraak erft de cursor niet |
| `scripts/tooltip.test.mjs` | De tooltip verliest of herordent nooit een deel; op een smalle kaart krijgt het eerste deel een eigen regel |
| `scripts/replay.test.mjs` | De run is een functie van seed en dagteller; de UI mag geen klok of `Math.random` voor gameplay introduceren. De vaccin-tak: `n_vacc1` opent alleen via transmissie óf drug resistance, de ladder is `n_vacc1 → n_vacc2 → n_vacc3`, de rollout beschermt 65% zoveel mensen, de kuurwinst is 0,8125× van zonder mimicry, de contaminatie geeft 15% van de immuniteit terug en +25 alert aan lab en regulator (éénmalig), een run met de tak replayt identiek, en een cure-run van 400 dagen koopt geen enkele `manual`-node |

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
| **Respons-dashboard** | De **Status**-tab van de rail vervangt op de wereldstoel de ziektekaart door **Global Response**: Research capacity (`st.researchCapacity`), Global attention (`st.attention`) en Vaccinated / immune (`immune / (pop − dead)` over alle regio's), elk op een 4 px-track in `--cure`, `--holo` en `--dna`. Het paneel is korter dan de stats, fear-meter en `BioScan25D` die het vervangt, dus het regiodossier en RESPONSE staan er direct onder |
| **Difficulty-copy** | `StartScreen` leest `DIFFICULTIES[difficulty].cureBlurb` zodra de wereldstoel gekozen is: casual belooft de dagen die normal's respons geeft, normal de gelijke race, brutal de agressie van brutal tegen casual's passieve programma (`CURE_WORLD`) |
| **Theatre-strip** | De open layout heeft geen rail, dus `TheatreChrome` rendert dezelfde drie hefbomen als één `tc-card`-strip in het onderste-rechtercluster, boven DEAD: dezelfde `CURE_ACTIONS`, `cureBlocked` en `onCure`-callback als de rail, met disabled state, de reden als noot en de gekozen landnaam als `TARGET` boven de twee land-gebonden knoppen |
| **Geen laboratorium** | `openLab()` keert direct terug bij `mode === "cure"`, de rail rendert geen labdeur, `TheatreChrome` krijgt `onOpenLab={undefined}`, en de paginatak in `App.tsx` sluit cure uit — ook `#lab` opent geen lab in een cure-run |
| **Kaartbeeld** | `MapView` krijgt `cure` en tekent het cure-membraan: een ring van witte cellen die met de voortgang naar het midden krimpt |
| **Eindscherm-framing** | `EndScreen` keert de afloop om: `won = st.phase === "lost"`, met kickers "WORLD SAVED" / "OUTBREAK ERADICATED" / "THE PROGRAMME FAILED" en titels "The cure holds" / "The outbreak is over", plus een eigen subtekst per geval; `ending === "eradication"` is een aparte kaart van `ending === "cure"`, en `ending === "burnout"` is de nederlaag van een wereld die nooit geld uitgaf ("Nobody answered") |
| **Geen replay** | `onReplay` wordt alleen doorgegeven als `mode === "pathogen"` én er moves zijn; de wereldstoel heeft niets om af te spelen |
| **Tests** | `scripts/ui.test.mjs` rendert de cure-rail echt en eist de drie namen, `$40m`, de drie leesregels van Global Response en de afwezigheid van OPERATIONS, GENOME, OPEN LABORATORY, Infectivity en de body scan; daarnaast dat elke difficulty een cure-blurb heeft die de pathogen-blurb niet vervangt, en dat de open layout de drie hefbomen op zijn eigen strip draagt (inclusief de geblokkeerde reden en de landnaam), terwijl de pathogen-theatre geen strip krijgt |

### UI-punten: opgelost en open

De nummering is die van het eerdere overzicht; 1, 2, 3, 4, 5, 6 en 8 zijn gesloten.

1. **De cure-afloop is op scherm bekeken (opgelost).** De dev-app is met
   `?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal&mode=cure` op 1024×640, 1440×900 en
   1600×900 gemeten: de rail is 360/396 px breed, heeft geen horizontale overflow (`scrollWidth`
   gelijk aan `clientWidth`), geen enkel kind valt buiten de rail, en het Global Response-paneel, het
   regiodossier en RESPONSE overlappen elkaar niet. De cure-eindkaart (`THE PROGRAMME FAILED`) past op
   alle drie de maten binnen de viewport (48–50 px marge) zonder horizontale overflow; alleen op
   1024×640 scrollt de kaart intern, zoals de eindkaart dat altijd doet.
2. **De open layout heeft voor de wereldstoel een eigen actiebalk (opgelost).** De theatre rendert nog
   steeds geen rail en geen intel-strip, maar op de wereldstoel staat de RESPONSE-strip
   (`.tc-cure-bar`) in het onderste-rechtercluster, boven DEAD, met dezelfde `CURE_ACTIONS`,
   `cureBlocked` en callback als de rail: disabled state, de reden als noot (*"Pick a country on the
   map first"*, *"Needs $5m"*) en de gekozen landnaam als `TARGET` boven de twee land-gebonden knoppen.
   De vijf operaties van de pathogenstoel blijven aan de rail gebonden; die kant heeft geen strip en
   verandert niet. Gemeten op 1024×640, 1440×900 en 1600×900: geen overlap met de hoekclusters, de
   intel-pil of een zichtbare kaart-tooltip, en `scrollWidth` gelijk aan `clientWidth`.
3. **De drie instituties bestaan nu als object (opgelost).** `GameState.institutions` houdt per
   instituut `alert`, `stance`, `hitDay` en `warned`; `runOperation` boekt op het doel van de
   operatie, `stepDay` laat de alert zakken, en bij ≥ 60 hardent een instituut (+35% prijs, één
   milestone). De rail toont het in **Status** (`INSTITUTIONS`) en op de operatieknoppen; de regels,
   de vormgeving en de metingen staan in §3. Onder de alertbalk leest elke rij bovendien de eigen
   meter van het instituut — `RESEARCH` uit `researchCapacity`, `APPROVAL` uit `cure`, `ATTENTION` uit
   `attention` — met de toestand erbij, zodat Lab, Regulator en Media als onderzoeksdruk,
   goedkeuringstempo en publieke aandacht leesbaar zijn en niet alleen als een alertgetal. Die
   lezing (`institutionReading`) gebruikt `st.ops` en `opEffects` en voegt geen staat toe. De balans is ongewijzigd: de sweeps kopen geen
   operaties, dus daar staat elk instituut op `alert 0`/`normal` — gate **222/288** en
   `npm run balance:cure` blijven groen, en `docs/ui-status.md` §4 noemt de tests die de
   statusovergangen vasthouden.
4. **De "infiltrate the vaccine"-tak bestaat nu (opgelost).** Drie nodes in de eigen categorie
   **Vaccine Infiltration** (`vaccine`), als ladder `n_vacc1 → n_vacc2 → n_vacc3`: Cold-Chain Drift
   (rollout ×0,65), Antigenic Mimicry (labstock ×0,75) en Batch Contamination (eenmalige schok: 15%
   van de immuniteit terug, +25 alert voor lab en regulator). De ingang is `requiresAny` op
   transmissie óf **Drug Resistance 1**, en alle drie zijn `manual`: de klok van een cure-run koopt ze
   nooit, dus de gate en de cure-sweep blijven ongewijzigd. Regels, vormgeving en de oorspronkelijke
   metingen staan in §3, de tests in §4. Opnieuw nagemeten: de tab **VACCINE INFILTRATION** draagt de
   drie hexen (22/30/44 DNA) en het dossier leest "Cold-Chain Drift · Vaccine Infiltration • Tier 1";
   `__uiAudit()` geeft `pass: true` op 1024×640 en 1440×900 (geen collisions, geen fails) en
   `__uiAuditClips()` 0 clips. Het canvas eindigt op 632 px (1024) en 1048 px (1440) terwijl het
   dossier op 648 px en 1064 px begint, dus geen overlap; op 1024 scrollt het canvas horizontaal
   (916 in 614), zoals het lab daar altijd doet.
5. **De difficulty-keuze spreekt de wereldstoel niet meer tegen (opgelost).** `DifficultyDef` heeft
   naast `blurb` een `cureBlurb`, en `StartScreen` leest die zodra `mode === "cure"`: casual belooft de
   dagen die normal's respons geeft, normal de gelijke race, brutal de agressie van brutal tegen
   casual's passieve programma (`CURE_WORLD`). De pathogen-blurb is ongewijzigd en een test in
   `scripts/ui.test.mjs` houdt beide kanten vast.
6. **De wereldstoel leest een responsdashboard (opgelost).** De rail opent op de wereldstoel met
   **Global Response** in plaats van de ziektekaart: Research capacity (`st.researchCapacity`), Global
   attention (`st.attention`) en Vaccinated / immune (`immune / (pop − dead)` over alle regio's), elk op
   een 4 px-track in `--cure`, `--holo` en `--dna`. Het paneel is korter dan de stats, fear-meter en
   `BioScan25D` die het vervangt, dus het regiodossier en RESPONSE staan er direct onder en passen op
   1024×640 zonder scrollen.
7. **De dev-audit dekt de cure-rail en de cure-eindkaart (opgelost).** `src/dev/uiAudit.ts` kent de
   wereldstoel nu als chrome: `response` (`.response-readings`), `institutions` (`.institutions`),
   `dossier` (`.region-rail`) en `levers` (`.ops-rows.cure-levers`) uit de rail, `endcard`
   (`.end-card`) en `endfoot` (`.end-foot`) uit de uitslagkaart, en `worldsummary`
   (`.world-summary`) als voetbalk. Drie paren bewaken dat de kamers elkaar nooit raken
   (`response×institutions`, `institutions×dossier`, `levers×dossier`), elk paneel heeft een
   `…InRail`-check (zijn box binnen de rail) en een `…NoOverflow`-check
   (`scrollWidth ≤ clientWidth + 1`), en `restartInFoot` houdt de knop in de sticky voet. De
   railpanelen staan in de scrollende kamer en zijn daarom van de off-window-check uitgezonderd:
   hun onderkant is waar de kamer gescrold staat, hun breedte is wat telt. De uitslagkaart en de
   voet blijven wél volledig in die check, want die horen altijd in beeld te staan.

   De eerste meting legde meteen een echte fout bloot: de voetbalk van de rail was één nowrap-regel
   van 416 px in een rail van 395 px (1440) en 359 px (1024), dus het laatste cijfer werd achter de
   rand geschilderd. Hij wrapt nu (`flex-wrap: wrap`, `min-height: 34px` in plaats van `height`,
   `padding: 6px 12px`) en meet 359/359 en 395/395. Resultaat op de cure-fixture
   (`?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal&mode=cure`), elke kamer apart:
   1024×640 → Status `pass: true` (response 312/312, institutions 318/318, rail 359/359), Region
   `pass` (dossier 318/318), Actions `pass` (levers 314/314); 1440×900 → Status (348/348, 354/354),
   Region 365/365, Actions 361/361. `__uiAuditAll({ widths: [1024, 1440] })` geeft op beide maten
   `pass: true`, met beide sweep-rijen groen en geen clips. De pathogenstoel is op beide maten ook
   groen (institutions 318/318 en 354/354, operaties 314/314 en 361/361), en de uitslagkaart
   (`?seed=7&day=8000&origin=usa&pathogen=virus&difficulty=brutal`) op 1024×640 en 1440×900:
   `pass: true`, kaart 589 px hoog die op 1024 intern scrolt (626/587) met de voet op 613 binnen de
   kaartrand 614 en de knop binnen de voet, op 1440 kaart 714 px en voet 78 px, geen horizontale
   overflow. De theatre-strip (`curebar`) stond al in de lijst, met paren tegen `br`, `news`, `speed`
   en `tr`.
8. **De tweede tactische pass is op scherm nagemeten (opgelost).** Startscherm (1024×640 en
   1440×900), theatre (beide maten; `__uiAudit()` geeft `pass: true`, geen collisions en geen fails),
   laboratorium (beide maten) en de uitslagkaart in vier aflopen (`collapse`, `cure`, `eradication`,
   `burnout`) zijn gerenderd. De nieuwsdesk is op 1024×640 gemeten: 471px breed, netwerkbalk
   `scrollWidth == clientWidth` (469/469), en met de nieuwe offset geen overlap meer met de
   pauzebadge (desk-bottom 551, badge-top 559). De eindkaart is op 1024×640 540×589px, houdt zijn
   actie in de sticky voet en scrollt alleen intern; op 1440×900 past hij zonder scrollen.
9. **De live desk is op scherm afgemaakt (opgelost).** Twee dingen die nog open stonden, zijn gesloten.
   Een uitgeputte sleutel kost geen wachttijd meer: de handler vraagt de SDK om één poging
   (`retryOptions: { attempts: 1 }`) en beantwoordt een `429 RESOURCE_EXHAUSTED` direct als
   `[intel] 204 (quota)` in plaats van de vijf SDK-retries op te eten tot het 3,5 s-plafond — gemeten
   op de dev-route: **79–146 ms** en een lege body, waar het eerst 3,507–3,515 ms en `204 (deadline)` was.
   Het 3,5 s-plafond blijft voor netwerk- en modelvertraging, en de modelketen blijft de enige retry.
   De intel-pil in de theatre kapte een kop van veertien woorden af (op 1024×640 203 px weg); hij
   wrapt nu naar twee regels met een clamp als bovengrens, dus de live kop staat er heel. Gemeten met
   een gemockte `200` (`x-ww…` — zie hieronder) op beide stoelen: 1024×640 → pil 348×49, 1440×900 →
   550×34, `scrollWidth == clientWidth` en `scrollHeight == clientHeight` (geen afkapping), geen
   overlap met `.tc-tl`/`.tc-tr`/`.tc-bl`/`.tc-br`, `.theatre-toggles` of `.tc-cure-bar` (cure-bar
   onder 546/806, pil vanaf 571/846) en `__uiAudit()` `pass: true` op beide maten. De live sleutel
   staat nog op 429, dus de `200` is met een in-page fetch-mock geleverd; de echte route gaf in
   dezelfde run `204 (quota)`.

---

## 9. v1.0 Release Ready

### Eén geluidsmotor, vijf cues

`src/audio/soundscape.ts` is de hele audio-laag: geen bestanden, geen samples, geen extra bundel-
gewicht. De motor maakt pas een `AudioContext` bij het eerste gebaar (`unlockAudio()` op een
`pointerdown`/`keydown` in `App.tsx`), houdt één master-gain op 0,22 en bouwt elke cue uit
oscillatoren, een gain-envelope en — voor de relay-tick — een korte ruisburst uit een deterministische
LCG (geen tweede `Math.random` in het project). Vijf cues, elk met een eigen stem:

| Cue | Klank | Waar hij hangt |
|---|---|---|
| `playUiClick()` | korte relay-tick, 2,2 kHz met een 6 ms decay | categorietabs en de unieke tab in de labmatrix, de hexagonen in `GenomeLattice`, de rail-tabs |
| `playSamplePing()` | sonar-chime (1,6 k → 2,4 k) met een lange staart | een `[DNA +n]`-veldmonster dat verschijnt of geraapt wordt |
| `playMutationLock()` | warme tweeklank (220 + 330 Hz, 90 ms uitloop) | sequentie uitgelijnd, titratie gelukt, incubatie klaar |
| `playAlertPulse()` | gedempte lage puls (110 Hz, 180 ms) | escalatie naar `HEIGHTENED`/`LOCKDOWN`, en elke covert-order die niet clean liep |
| `playMilestoneTick()` | telex-tik uit de nieuwsdesk | een nieuw milestone-bulletin |

De mute-stand staat in `localStorage` onder `pandemic.audio.v1` (`on`/`off`), standaard aan, en
`AudioToggle` leest hem via `useSyncExternalStore`, zodat de drie plaatsen altijd dezelfde stand tonen
zonder props door de boom. `M` wisselt hem overal, behalve wanneer een invoerveld, select of textarea
focus heeft. In Node (of een browser die `AudioContext` weigert) doet elke functie niets: de motor
probeert niet eens te starten.

**De drie plaatsen, en waarom daar.** De startkop draagt de pil naast `FIELD MANUAL`, de HUD draagt
hem in `.hud-brand` onder de mode-regel, en de labtopbar in `.lab-purse` vóór de DNA-teller. De HUD
heeft hem bewust **niet** in `.hud-groups`: die cluster is op 1024 al op zijn breedte (het
manual-label en de layout-toggle zitten daar al tegen de rand), en de merk-kolom had de ruimte. Gemeten
op de dev-server:

- 1024×640 — start: pil 83×22, `.start-top` 320/320, paneel 368/368, document 1024×640 (geen
  scrollbar); HUD: pil 76×22 in een merk-kolom van 187 px, `elementFromPoint` op de pil geeft de pil
  terug (niet bedekt), HUD-hoogte blijft 86 px; lab: kop 1024/1024, pil op 607 px zichtbaar.
- 1440×900 — HUD `scrollWidth == clientWidth` (1440/1440), pil 76×22, lab-kop 1440/1440, pil 83×22.
- De labels zijn `AUDIO: ON` en `MUTED`, met `aria-pressed` en de shortcut in de `title`; dezelfde
  pil draagt een lamp in `--holo` als het geluid aan staat en een grijze als het uit staat.

`npm run ui:gate` blijft 5/5 en `__uiAuditAll({ widths: [1024, 1440, 1920] })` geeft op de wereld
`fresh: []` — de pil voegt geen clip, overlap of off-window-element toe.

### Metadata & packaging

`index.html` is de v1.0-variant: één inline SVG-favicon (koperen helix op het bench-slate `#101317`,
geen extra request), `meta name="description"`, `theme-color` `#101317`, `color-scheme: dark`, en
OpenGraph (`og:title`, `og:description`, `og:type`, `og:site_name`) plus `twitter:card`, zodat een
link op itch.io, Vercel, Netlify of GitHub Pages als een release oogt. De productiebuild neemt die
regels ongewijzigd mee (`dist/index.html` bevat description, favicon en `og:title`). `README.md` is de
speler- én ontwikkelaarsgids: beide stoelen, de BSL-4 workbench (DNA, incubatie, synergiën,
alignment, titratie, kloonbank), covert ops en het dossier, autosave/carrière/seed, geluid, de
toetsenbordtabel, de build- en balanscommando's, en de mappenindeling.

### De v1.0-metingen

| Check | Resultaat |
|---|---|
| `npm test` | **274 tests, 274 pass, 0 fail** (waarvan 5 in `scripts/audio.test.mjs`) |
| `npm run build` | exit 0; `tsc -b` schoon |
| `dist/` op sleutels | 0 treffers op `AIza…`, `sk-…`, `API_KEY` in de hele bundel |
| `npm run ui:gate` | **5/5 PASS** (start, wereld, lab, nieuwsdesk, eindkaart) |
| `npm run check` | exit 0, **222/288 runs won** |
| `npm run balance:cure` | exit 0, **36 rijen, 0 timeouts** |
| `__uiAuditAll([1024, 1440, 1920])` | `pass: true`, `fresh: []`, layout `classic` |
| `npx tsc --noEmit` | exit 0 |

Geen enkele constante in `src/game/*` is in deze pass aangeraakt: de audio, de metadata en de docs
lezen alleen bestaande state, dus de gekalibreerde sweeps meten dezelfde simulatie als vóór de pass.

### Statische hosting: GitHub Pages

`vite.config.ts` zet `base: "./"`, zodat één `dist/` zowel op een domeinwortel als onder een
projectsubpad (`https://<user>.github.io/<repo>/`) werkt. Wat de bundel niet kan herschrijven is een
pad dat pas in de browser ontstaat: daarom gaat elk `public/`-bestand door `src/assetUrl.ts`, dat
`BASE_URL` (`./` in een build, `/` in dev, `/` in Node) voor het pad zet. Dat geldt voor de
nieuwsclips en posters (`src/news/footage.ts`, `src/components/regionReport.ts`), de micrograaf en
zijn loep (`MicroscopeView.tsx`, met de plaat nu inline in plaats van in de CSS) en de
`bioscan-25d.png` in `BioScan25D.tsx`.

De live nieuwsdesk is op een statische host **opt-in**: `INTEL_ENDPOINT` is leeg in een
productiebuild, dus er vertrekt geen enkele request en blijft de simulatie haar eigen bulletins
houden. `VITE_INTEL_ENDPOINT` zet hem aan wanneer `api/intel.ts` ergens gedeployed staat; dev en
preview gebruiken automatisch `/api/intel`. Getest door `dist/` in een submap te serveren
(`/pandemic-evolved/`): index, CSS, beide JS-chunks, de micrograaf, `bioscan-25d.png` en de
nieuwsclip + poster laden met 200 uit het subpad, de console blijft leeg, en een gemockte `fetch`
registreert nul aanvragen tijdens een lopende run op 3×.

`.github/workflows/deploy.yml` draait op elke push naar `main` (en met de hand) `npm ci`, `npm test`
en `npm run build`, en publiceert `dist/` met `actions/upload-pages-artifact` +
`actions/deploy-pages`; de Pages-branch is `build_type: workflow`.
## 10. v1.1 — het veldrapport en de twee deuren naar de community

**Waarom.** Een speler die iets ziet dat niet klopt had geen weg terug naar de maker: geen knop, geen
adres, en een bugrapport op GitHub vraagt om cijfers die alleen de run kent. v1.1 zet daarom drie
dingen in de UI: de invite, een formulier dat de run al heeft ingevuld, en een knop op de uitslag die
het resultaat als post klaarzet.

**Waar ze staan.** De klassieke balk draagt ze als utility-regel in de merk-kolom: `AUDIO: ON |
MANUAL | DISCORD | BUG`, op de 22px-pill van de audioschakelaar. `FIELD MANUAL ?` is daar naartoe
verhuisd — een vierde chip in de telemetrie-groep duwde de CURE-kaart onder de snelheidstoetsen, en
de merk-kolom had de ruimte al. De theatre zet `DISCORD ↗` en `REPORT BUG` naast `FIELD MANUAL · ?`
in de toggles; het startscherm zet ze in de sticky voet (`DISCORD ↗` / `REPORT BUG`), want de
kopregel is bij 424px paneelbreedte al vol. Het eindscherm krijgt
`COPY RUN SUMMARY FOR DISCORD` naast de seed-knop; de lange regel wikkelt naar een eigen rij en de
kaart wordt daar niet hoger van.

**De kaart.** `BugReportModal` is de tweeling van het handboek: zelfde scrim en kop, smallere kaart
(620px) omdat er een formulier in staat. Vier categorieën als radio-pills, een omschrijving, en de
diagnostiek zichtbaar boven de knoppen zodat de speler leest wat er mee gaat. `SUBMIT ON GITHUB ↗`
is een gewone link naar de issuevorm met `title` en `body` gevuld — v1.1 had nog één generieke vorm,
sinds de platformvormen kiest de kaart de Mobile- of Desktop-vorm uit de eigen detectie; op het
klembord staat hetzelfde blok als Markdown, met de bevestiging `Copied — paste in #bug-reports` en
de invite ernaast. Esc sluit, Tab blijft in de kaart, en de app's globale toetsen staan stil zolang
de kaart open is (`bugOpen`).

**Wat er niet in zit.** Geen endpoint, geen webhook, geen token: `src/config.ts` houdt alleen
publieke adressen (`APP_VERSION`, `GITHUB_ISSUES_URL`, `DISCORD_INVITE_URL`). De GitHub-route is een
link en de Discord-route is het klembord, dus er valt niets te lekken en er is niets te hosten.

**Privacy.** De diagnostiek is versie, seed, dag, mode, pathogeen/difficulty, origin,
`visibilityState`, viewport en een samenvatting van browser/OS ("Chrome 141 on Windows"). De ruwe
user agent, de pagina-URL, de strainnaam en het carrièrerecord gaan niet mee; `scripts/ui.test.mjs`
houdt dat met echte user agents vast, en ook de titel-inkorting, het template in de issue-URL en de
uitkomst per stoel.

**Metingen.** `npm test` 292/292, `npm run ui:gate` 5/5, `npm run check` blijft 222/288 met de
cure-sweep groen — de simulatie is niet aangeraakt; alles in deze pass is UI, tekst en configuratie.

---

## 11. v1.2 — de daily seed, de challenge-link en de tactische laag

**Eén definitie van vandaag.** De Discord-bot leidt de daily seed af uit de UTC-datum
(SHA-256 over `pandemic-evolved:<YYYY-MM-DD>`); de UI rekende tot v1.1 met een eigen sync-formule.
Twee formules naast elkaar is twee keer "vandaag". `src/game/daily.ts` doet nu hetzelfde werk als
de Worker — `dailyPlan()` is async omdat WebCrypto async is — en levert seed, pathogeen, difficulty,
patiëntnul en het label. De setup toont `▶ DAILY SEED` met die regel eronder
(`#52994 · Bacteria · Normal · Southern Africa`) en start de run in één klik, ook als pathogeen of
difficulty nog op slot staan: de daily-links van de bot openen dezelfde outbreak-stoel, dus dat gat
bestond al en is niet nieuw. `scripts/ui.test.mjs` vergelijkt de uitkomst met de `dailyConfig` van
de Worker zelf, voor vandaag en twee andere dagen.

**De link achter de run.** Het After-Action Report eindigde op een kale spellink; sinds v1.2 staat
er `**▶ PLAY THIS RUN**` met de challenge-URL (`?seed=…&origin=…&pathogen=…&difficulty=…&beat=…`,
anders de share-URL, anders de spellink). Wie de summary in Discord plakt, plakt meteen een
replay. De challenge-link wordt in de tests heen en terug gelezen.

**De tactische laag.** 1px hoekbrackets op de HUD-telemetriek, de setup-plaat en het Strain
Dossier, een hex-veld op 5% achter de setup, kleurtransities op hover en unlock, en een
buildstempel `v1.2` rechts in de setup-voet. De brackets staan op 42%/38% van `--holo`/`--dna`
zonder glow: de frozen palette in §3/§4 verbiedt neon, dus "illuminated" is hier accentkleur.
Alles zit in pseudo-elementen en lagen ín bestaande boxen, zodat geen enkele breedte, hoogte of
padding verschuift — `npm run ui:gate` blijft 5/5 op dezelfde maten.

**De kaart.** Een crimson `infection-ember`-laag onder de amberen haze, een warmere heatmap-ramp
en een glow die per heat van amber naar crimson loopt; het geselecteerde land pingt een radarring
(rood in de setup, staalblauw in een run). De ring valt achter de nieuwskaart als die regio
geselecteerd is — bewust: de marker ligt in de kaart, de kaart ligt onder de HUD.

**Metingen.** `npm test` 294/294, `npm run ui:gate` 5/5, `npm run check` blijft 222/288, en
`npm run build:itch` levert 39 bestanden (38,1 MB) met `favicon.svg` in de zip. De simulatie is
niet aangeraakt.

**Release.** v1.2.0 staat als annotated tag met een GitHub Release die de itch-zip meelevert;
Pages en itch.io serveren dezelfde bundel (`assets/index-CEJhamT7.js`), dus een bugrapport uit
welke van de twee dan ook hoort bij dezelfde build.

**Storefront.** itch.io staat op Public met genre Strategy, de tien tags (strategy, simulation,
plague, virus, pandemic, browser, html5, map, survival, indie) en vier screenshots; comments
staan aan zodat spelers hun daily-seedruns kunnen delen. De v1.2.0-devlog (`devlog/1823406`)
hangt aan dezelfde upload als de play-knop.
