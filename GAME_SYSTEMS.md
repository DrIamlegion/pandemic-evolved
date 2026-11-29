# GAME_SYSTEMS — het 6-stappenplan

*Ontwerp- en bouwplan voor de volgende laag van pandemic-evolved. React 19 + TypeScript + Vite,
simulatie volledig in de tab. Status per 27 november 2026.*

Dit document beschrijft **wat er gebouwd gaat worden en waarom**, in zes stappen. Het is geen
statusrapport: `docs/status.md` beschrijft wat er nu staat en welke getallen gemeten zijn. Alles hier
is **PLAN** tenzij een stap expliciet "staat" zegt. De vijf punten uit de opdracht zijn als volgt over
zes stappen verdeeld —punt 4 is gesplitst in de twee AI-identiteiten (stap 4) en hun geheugen,
vooruitkijken en valstrikken (stap 5), zodat elk deel zijn eigen acceptatie en sweep heeft:

| Stap | Onderwerp | Opdrachtpunt |
|---|---|---|
| 1 | Het 4-meter ecosysteem per land | 1 |
| 2 | Kaart-events uit die meters | 2 |
| 3 | Unieke pathogen-mechanieken | 3 |
| 4 | Titan-AI: `TitanDirector` en `ApexStrain` | 4 (identiteiten) |
| 5 | Geheugen, 2–3 dagen vooruitkijken, gerichte valstrikken | 4 (brein) |
| 6 | Beschermingsregels voor de balans-gate en `ui:gate` | 5 |

---

## 0. Grondregels (gelden voor elke stap)

Deze vier zijn niet onderhandelbaar; ze staan ook in `AGENTS.md` en `docs/status.md`.

1. **De simulatie beslist, de UI leest nooit proza.** Een gebeurtenis zet `milestone` en `topic` waar
   hij ontstaat (`pushMilestone` in `src/game/sim.ts`); componenten printen `text` en vertakken op die
   flags. Nieuwe events krijgen dus een flag, geen grep op woorden.
2. **Een run is een functie van seed en dagteller.** `Math.random` bestaat één keer in de codebase (om
   een seed te kiezen als er geen gegeven is); er wordt geen klok gelezen voor gameplay. Elke nieuwe
   besparing, elk reservoir en elk AI-besluit moet dus uit `(seed, day, state)` volgen. Een eigen
   deterministische stroom per systeem: `hash(seed, day, salt)` — geen tweede `Math.random`.
3. **Eén simulatie, geen tweede model.** Nieuwe meters en AI-acties verschuiven getallen die
   `stepDay` al leest (alert, borders, immuniteit, infectie, cure-capaciteit, inkomsten). De
   Titanvoorspelling draait de *bestaande* `stepDay` op een kloon; er komt geen verkort model bij.
4. **Geen constante verschuiven zonder sweep.** Elke nieuwe knop krijgt een meetas in
   `scripts/`, een banner die zegt hoe hij liep, en een parse-test zoals de bestaande sweeps. Waar een
   getal getuned is, noemt het commentaar de sweep die het mat (voorbeeld:
   `npm run balance:treatment -- --axis=detection`).

---

## Stap 1 — Het 4-meter ecosysteem per land

**Status.** De vier meters staan als **schaduwlaag**: `src/game/ecosystem.ts` rekent ze elke dag uit,
`RegionState` draagt ze (defaults 10/10/10/80, ontbrekende velden vallen daarop terug), en `stepDay`
schrijft ze zonder dat één bestaande formule ze leest. De terugkoppeling naar alert, transmissie en de
cure uit dit plan is nog **niet** aangesloten; die is een aparte stap met een eigen sweep
(`balance:meters`).

**Doel.** Elk land krijgt een sociale laag die de biologische laag verklaart: angst, economische
druk, onrust en naleving. Nu is `alert` de enige maat en is hij vooral een rem op aansteking; straks
ontstaan smokkel, rellen en maatregelmoeheid uit een klein, leesbaar systeem.

**Data (uitbreiding van `RegionState` in `src/game/types.ts`).**

| Meter | 0 | 100 | Wat hem stuurt (bestaande getallen) |
|---|---|---|---|
| `fear` | onbezorgd | paniek | dodelijke share in de regio, `alert`, ernst van de ziekte, nieuws |
| `econStrain` | economie draait | economie op slot | gesloten grenzen, doden, `fear`, handelsroutes |
| `unrest` | rust | rellen | `econStrain`, doden, opgelegde maatregelen, wantrouwen |
| `compliance` | geen medewerking | volledige medewerking | `fear` (jaagt omhoog), `unrest` (duwt omlaag), overheidsreactie |

Alle vier zijn `number` van 0–100 met een default van 0 in `startGame`, zodat een oude fixture en een
share-link dezelfde run blijven betekenen.

**De regel (met natuurlijke demping).** Per dag rekent `stepDay` één target uit en beweegt de meter
daar met een vaste fractie naartoe:

```
target  = clamp(0, 100, basis + gewichten · bestaande inputs)
meter  += (target - meter) * k          // k = mate van demping, per meter verschillend
```

- `k` is klein voor `fear` (0,06 — angst zakt langzaam), groter voor `unrest` (0,12) en `compliance`
  (0,10), klein voor `econStrain` (0,05 — een economie herstelt traag).
- De demping is de natuurlijke rem: zonder nieuwe doden of maatregelen kruipt elke meter terug naar
  zijn rustwaarde. Geen enkele meter heeft een eigen random-rol.
- **Terugkoppeling alleen via bestaande levers**, in deze volgorde en met deze bovengrens:
  - `compliance` schaalt de kans dat een maatregel (grens dicht, lockdown, vaccinatie) aankomt;
  - `unrest` boven 70 kan een maatregel terugdraaien of een operatie blokkeren;
  - `econStrain` verlaagt de inkomsten van de cure-stoel en de spoed van de wereld;
  - `fear` verhoogt `alert`-groei (de wereld kijkt eerder).
- De meters zijn **nooit** een tweede infectiemodel: ze verschuiven alleen bestaande coëfficiënten.

**Acceptatie.**
- Unit-test op de demping: zonder prikkels daalt elke meter monotoon naar zijn rustwaarde en stijgt
  hij nooit boven 100 of onder 0.
- Replay-test: dezelfde seed + dag geven identieke meters (de bestaande `scripts/replay.test.mjs`
  dekt dit zodra de velden in de state zitten).
- Sweep: één as (`balance:meters`) die `k` en de gewichten per meter varieert; de gate-arm blijft
  ongewijzigd omdat de meters default **uit** staan (zie stap 6).

**Files.** `src/game/types.ts` (velden), `src/game/sim.ts` (`stepDay`, targets, terugkoppeling),
`src/game/regions.ts` (per-land basiswaarden uit wealth/climate), `scripts/meters-sweep.mjs`,
`src/components/SidePanel.tsx` (Region-tab leest de vier meters als readout).

---

## Stap 2 — Kaart-events uit de meters

**Status (gebouwd).** De drie events staan in `src/game/ecosystem.ts` als pure regels en worden elke
dag door `stepDay` aangestuurd: `smugglingActive` (dichte grens + `econStrain > 65` of `unrest > 70`,
met hysteresis tot 55/60), `riotActive` (`unrest > 75` én `compliance < 35`, dooft onder 60 en is hard
gekapt op 35 dagen) en `dormantReservoir` (0–100, per pathogeen 45/60/22, dooft met actieve zorg en kan
na 21 dagen bij `compliance < 60` weer opduiken). De smokkel*overdracht* is tot de pathogeen-stoel
beperkt: de cure-stoel eindigt op een scherpe eradiatiedrempel en elke extra infectie kantelde daar
een seed (gemeten op brutal virus/vaccinate). Rellen en reservoirs werken in beide stoelen.

`npm run balance` print nu een health-blok: langste rel ≤ 35 dagen, smokkel 1–8 episodes per potje,
reservoirs 1–8 per potje. De gate staat exact op `222/288` en `npm run balance:cure` op de oude rijen.

De kaart- en panellaag staat: gestippelde amberlijnen tussen twee landen die beide een smokkellijn
runnen, een scherp rel-driehoekje boven het anker en een langzaam pulserende ring onder het anker waar
een reservoir > 20 staat bij 0 actieve zieken. Het Region-tabblad opent met een 16:9 `GNN LIVE`-venster
(clip per toestand uit `public/news/`, met stille archieffallback), de vier meters in een 2×2-raster,
één veldmeldingsregel en drie grens-pills (Lucht/Zee/Land). Simulatie en gate zijn niet aangeraakt.

Alle vijftien Flow-clips zijn gekoppeld: het veldrapport kiest per land uit riot/smokkel/protest/
grens/airport/lockdown/reservoir/ziekenhuis/triage/cure/recovery, en de `NewsReport`-desk linksonder
op de kaart snijdt naar de straat zodra er ergens een rel, smokkellijn, sluimerende haard, gesloten+
bezwaarde grens of lockdown is — anders houdt hij het onderwerp van het bulletin (`footage.ts`). De
stills van de acht clips die er nog geen hadden zijn uit de video's zelf gemaakt (1280×720 `.webp`).

Nog niet gebouwd uit dit plan: de per-paar route-state (`GameState.smuggling` met `since`/`volume`),
de `milestone`-flags en een `balance:events`-sweep.

**Doel.** De meters moeten zichtbaar iets doen op de kaart, niet alleen in een paneel staan. Drie
events, elk met een eigen oorzaak, een eigen tegenspel en een eigen `milestone`-flag.

### 2a. Smokkelroutes bij gesloten grenzen + economische druk

- **Trigger:** `bordersClosed && econStrain > 55` in een land met een buur over land of een
  zeehaven. Kans per dag deterministisch uit `hash(seed, day, "smuggle", pairId)`; geen globale
  random.
- **Effect:** tussen dat paar ontstaat een **route** die ondanks de sluiting zaait (een fractie van de
  normale land-/waterkans), en die de `econStrain` van beide landen verlicht (er is handel, illegaal).
- **Tegenspel:** de cure-stoel kan de route laten opruimen (nieuwe hefboom of een bestaande operatie
  met een nieuwe reden); de pathogeen-stoel kan erop inzetten door `econStrain` hoog te houden.
- **Zichtbaarheid:** een gestippelde lijn in `MapView` (de bestaande `tr-route`-taal), met een
  `data-route`-attribuut en een label in de news. De UI leest de route uit de state, niet uit tekst.
- **State:** `GameState.smuggling: Array<{ a: string; b: string; since: number; volume: number }>`.

### 2b. Sluimerende haarden (`dormantReservoir`)

- **Trigger:** een land zakt onder een dode/infectie-drempel terwijl `alert` hoog is (dus het land
  denkt dat het klaar is) of terwijl de grenzen dichtgaan. Dan blijft er een reservoir achter.
- **Effect:** `dormantReservoir: boolean` (plus `reservoirStrength: number`) op `RegionState`. Het
  reservoir draagt niet bij aan de zichtbare infectie, maar kan heropenen wanneer `compliance` daalt of
  de grenzen opengaan; het telt mee in "ever infected" en houdt de wereldbesmetting in leven.
- **Tegenspel:** de cure-stoel kan een reservoir uitbranden (kosten, dagen); de pathogeen-stoel kan het
  laten sluimeren en op het juiste moment heropenen.
- **Zichtbaarheid:** een klein, mat merkteken in de landvulling (geen losse stip in de oceaan) plus een
  news-regel met `topic: "reservoir"`. Een reservoir is nooit onzichtbaar voor de speler.

### 2c. Rellen en maatregelmoeheid

- **Trigger:** `unrest > 70 && compliance < 40`.
- **Effect:** een event dat (a) `compliance` verlaagt, (b) `econStrain` verhoogt, en (c) met een
  vaste kans een maatregel terugdraait (grens open, vaccinatiecampagne vertraagt). Het is de
  natuurlijke straf op angst regeert: harder optreden werkt alleen zolang de naleving het draagt.
- **Zichtbaarheid:** een eigen `milestone` met `topic: "unrest"`, en een kaartmarkering op de
  brandhaarden (de bestaande hotspot-ringen) zodat de speler ziet wáár het kookt.

**Acceptatie.**
- Drie tests, elk met een vaste fixture: een route opent alleen bij gesloten grens + druk, een
  reservoir dooft alleen met de juiste interventie, een rel keert alleen terug bij lage naleving.
- Dezelfde seed + dag geven dezelfde routes, reservoirs en rellen (replay-test).
- Sweep-arm `balance:events` met de drie triggers als knoppen; gate-arm uit by default.

**Files.** `src/game/sim.ts`, `src/game/types.ts`, `src/components/MapView.tsx` (routes, reservoirs,
hotspot-ringen), `src/components/SidePanel.tsx` (Region-tab), `scripts/events-sweep.mjs`.

---

## Stap 3 — Unieke mechanieken per pathogeen

**Doel.** De drie pathogenen spelen nu anders door stats en prijzen, maar niet door *regels*. Elk
krijgt één mechanic die alleen hij heeft, en die past bij wat het organisme is.

| Pathogeen | Mechaniek | Regel | Bestaande haak |
|---|---|---|---|
| **Virus** | Snelle mutatie (antigene drift) | Elke N dagen verschuift het oppervlak: een deel van de oude immuniteit telt niet meer mee voor de nieuwe golf. De drift is een functie van `mutation` en de dag; geen random sprongen. | `wave`/variant-mechaniek, `deriveStats().mutation`, `nextWave` in `sim.ts` |
| **Bacterie** | Resistentie & taaie reservoirs | Resistance groeit met de behandeldruk (labs, vaccinatie, cure-capaciteit) en dempt de cure-werking; reservoirs van bacteriën doven langzamer en kunnen tegen een kuur. | `drug`-stat, cure-capaciteit, `dormantReservoir` uit stap 2 |
| **Schimmel** | Sporen-explosies | Bij een infectiedrempel in een geschikt klimaat (humide/koud) barst een sporenexplosie los: meerdere buren worden in één dag geseed, daarna een cooldown en een zichtbare "spent"-staat. | `spores`/`sporeReadyDay`, `air`/`water`-stats, `pushMilestone` |

**Status (gebouwd).** De drie systemen staan in `src/game/unique.ts` en hangen aan de vierde lab-tab
(`MUTATION` / `RESISTANCE` / `SPORES`, `UniqueBench`): de speler geeft DNA uit om de kracht te vuren,
en vanaf dat moment leest `stepDay` de eigen regels van die pathogeen.

- **Virus — antigeen-drift.** De driftdruk groeit met het aandeel landen dat cases draagt; bij elke
  piek verliest de cure 3 punten **of** sprokkelt het virus een symptoom dat niemand kocht, en de
  landen met zieken krijgen angst erbij. De startschot zet de cure 7 punten terug en de wereld op
  scherp. Zo is de mutatiekans een functie van de verspreiding, niet van de klok.
- **Bacterie — biofilm & resistentie.** De kracht verdikt elke sluimerende haard en dempt de doses;
  de resistentie groeit alleen zolang er behandeld wordt (cure-percentage plus behandelduur na
  detectie). Een land met lage `compliance` laat een sterker reservoir achter (1,35 bij 90 naar 2,0
  bij 0) en zakt eerder door de "niemand kijkt"-drempel, en een reservoir dooft trager uit.
- **Schimmel — sporen & lokale bloei.** Lucht en zee zijn 25% slechter, met gesloten grenzen 70%;
  een land met een reservoir of lage `compliance` bloeit lokaal tot +50% op. De sporen-explosie kiest
  eerst landen met gesloten grenzen of hoge alertheid (de eilanden die per schip onbereikbaar zijn),
  anders de schoonste landen, en zaait er deterministisch 1–3.

Bewust lab-aangedreven: de gate en de cure-sweep spelen de ongeactiveerde run, anders kantelen de
seeds. `npm run balance` staat exact op 222/288 en `npm run balance:cure` op de oude rijen zolang de
kracht niet wordt gebruikt. De tests in `scripts/unique.test.mjs` dekken per pathogeen zowel de
startschot als de passieve regel en de neutraliteit vóór activatie.

Elke mechanic heeft dezelfde vorm: **een teller in de state, een drempel, een cooldown, een
aankondiging, en een tegenspel.** Geen mechanic die alleen de speler raakt zonder dat hij hem kan zien
aankomen.

**Acceptatie.**
- Per pathogeen één test die de mechanic aanzet en de teller/drempel/cooldown controleert.
- De mechanieken zijn **per pathogeen** gemeten: bestaande assen `balance:spread`, `balance:lethality`,
  `balance:clones` blijven groen; een nieuwe as `balance:pathogens` vergelijkt de drie met en zonder
  mechanic (A/B, dezelfde seeds).
- Geen mechanic verandert de default-run van de gate zolang hij achter de systeemvlag uit stap 6 staat.

**Files.** `src/game/sim.ts`, `src/game/evolution.ts` (stats per pathogeen), `src/game/types.ts`,
`scripts/pathogen-sweep.mjs`.

---

## Stap 4 — De anticiperende Titan-AI: twee identiteiten

**Doel.** Eén brein, twee stoelen. De Titan speelt de kant die de speler *niet* speelt, met dezelfde
informatie die een goede tegenstander zou hebben.

| | `TitanDirector` | `ApexStrain` |
|---|---|---|
| Speelt | de wereld (cure, grenzen, laboratoria, vaccinatie) | de ziekte (evolutie, sporen, varianten) |
| Actief in | Pathogen-modus | Cure-modus |
| Kiest uit | de bestaande wereld-hefbomen (`CURE_ACTIONS`, grensbeleid) | de bestaande trait-boom (`buyNode`, `canBuy`-voorwaarden) |
| Begrensd door | hetzelfde budget en dezelfde inkomsten als de speler | dezelfde DNA-prijs, complexiteit en forks als de speler |

**Plaats en vorm.** `src/game/titanAi.ts`, zonder React-import. Elke run maakt één Titan met
`(seed, difficulty, mode)`; de Titan leest `GameState` en schrijft alleen via de bestaande
actiefuncties. Hij heeft geen eigen economie en geen eigen regels.

**Status (gebouwd).** `src/game/titanAi.ts` is een pure module (alleen type-imports, dus direct
importeerbaar in `node:test`). `TITAN_SETUP` legt per difficulty het geheugenvenster (15/18/20
dagen), de forecast (2/2/3 dagen), de cadans (4/2/1 dagen), de inkomsten, de schermbreedte en de
valstrik aan/uit. `TitanDirector` bestelt uit `screen`, `media`, `econ`, `quarantine` en
`trap-open`/`trap-close`; `ApexStrain` uit `pulse` en `spike`. `sim.ts` voert de zet uit via
bestaande levers (`RegionState.screening`, `alert`, `bordersClosed`, `CURE_ACTIONS` en `useUnique`)
en zet één `milestone` met `topic: "titan"`. De Titan is opt-in: `startGame({ titan: true })`, de
standaard is `null`, dus de gate en de cure-sweep meten exact de oude runs. De fixture kent
`?titan=1`; `src/App.tsx` zet hem voor een echte run aan.

**Per dag hooguit één besluit**, in deze volgorde:
1. lees de state en de eigen herinnering (stap 5);
2. kijk 2–3 dagen vooruit (stap 5);
3. kies uit een **playbook** van 6–8 benoemde zetten (geen vrije vorm): fonds vasthouden, labs
   clusteren, grens sluiten, grens openen, vaccinatie vooruit schuiven, reservoir uitbranden, een
   variant lokken, een valstrik opzetten;
4. voer de zet uit via de bestaande API en zet een `milestone` met `topic: "titan"` zodat de news het
   meldt.

**Wat de Titan niet mag.**
- Geen informatie die de speler niet zou hebben (geen verborgen reservoirs die de wereld niet kent).
- Geen actie zonder zichtbare aankondiging; elke zet is achteraf leesbaar in het nieuws.
- Geen oneindige middelen: de zet betaalt uit de bestaande begroting (cure) of het bestaande DNA
  (pathogeen), en een geblokkeerde zet is een gemiste beurt.
- Geen random: de keuze is een deterministische ranking met een tiebreak uit `hash(seed, day)`.

**Difficulty is de intelligentie, niet de cheat.** `casual`: kijkt 1 dag vooruit en onthoudt 10 dagen;
`normal`: 2 dagen, 20 dagen geheugen; `brutal`: 3 dagen, 40 dagen, en gebruikt de duurste zet vaker.
De voorspelling wordt dus korter of langer, niet "minder eerlijk".

**Gebouwd (en smaller dan het oorspronkelijke voorstel).** De voorspelling is een deterministische
risicoscore per regio (buurinfecties, open lucht/zee, `econStrain`, lage `compliance`), geen kloon
van `stepDay`: dat is O(regio's) per Titan-dag in plaats van een tweede simulatie, en de score is
begrensd op 100. De buurterm saturert bij 0,5% van de bevolking: een land naast een echte uitbraak
is een corridor lang voordat 12,5% besmet is. `screening` dempt air/sea tot 25% en zakt 12 per dag. De Director koopt geen labs
of rollout: dat zou een tweede cure-programma zijn; zijn budget gaat naar grensopsporing, media,
economie en quarantaine. `casual` zet geen valstrikken en spaart zijn Apex-pulsen; `normal` en
`brutal` wel. Tests: `scripts/titan.test.mjs` (geheugen, dominantie, radar-rangorde, schermen,
media/econ, valstrik open/dicht, Apex-drempels en onrustpiek, deterministiciteit) en de
integratietest in `scripts/features.test.mjs` (opt-in, replay, 90 dagen Director, 120 dagen Apex).

**Acceptatie.**
- Test: de Titan muteert de live state nooit via de voorspelling (kloon-isolatie).
- Test: dezelfde seed + dag geven dezelfde Titan-zet (replay).
- Test: een geblokkeerde zet kost een beurt en wordt als zodanig gemeld.
- Sweep `balance:titan` met `off` als vloer, zodat de winst van de AI meetbaar is en niet alleen
  "voelt".

---

## Stap 5 — Geheugen, vooruitkijken en gerichte valstrikken

**Doel.** De Titan moet de speler *herkennen* en 2–3 dagen vooruit spelen, zonder dat het aanvoelt als
een script dat de speler straft voor winnen.

### 5a. Geheugen van spelersgedrag

`TitanMemory` in de state (dus in de replay, niet in `localStorage`):

```ts
interface TitanMemory {
  /** Per actie: hoe vaak, wanneer voor het laatst, en hoe succesvol. */
  reads: Record<string, { n: number; lastDay: number; hit: number }>;
  /** Recency-gewichten (EWMA) over de laatste 40 dagen. */
  trends: Record<string, number>;
  /** Waargenomen patronen, met de dag waarop ze voor het eerst zichtbaar waren. */
  patterns: Array<{ id: TitanPattern; since: number; confidence: number }>;
}
```

Patronen die het waard zijn om te onthouden (allemaal uit bestaande signalen):
`border-reflex` (sluit bij elke uitbraak), `lab-rush` (koopt labs in de eerste dagen),
`vax-first` (vaccineert voor onderzoek), `op-spam` (herhaalt dezelfde operatie),
`cheap-traits` (koopt cheapest-first), `reservoir-blind` (laat slapende landen liggen),
`cure-hoarder` (spaart geld boven een drempel).

Geen profielnaam in de UI zolang de confidence onder 0,6 zit: een vermoeden is geen beschuldiging.

### 5b. Twee tot drie dagen vooruitkijken

- Kloon de state (gestructureerde kopie), draai de bestaande `stepDay` 2–3 keer met de *huidige* politiek
  van beide kanten, en vergelijk de uitkomsten van de playbook-zetten op één cijfer: verwachte
  dodelijke share, verwachte cure-voorsprong, of verwachte economische schade — afhankelijk van de stoel.
- De kloon wordt na de berekening weggegooid. Er wordt niets uit de toekomst in de echte state
  geschreven; alleen de *rangorde* van de zetten komt eruit.
- Budget: 34 regio's × 3 dagen is goedkoop; de test meet dat één Titan-dag onder ~2 ms blijft, zodat de
  klok in de tab niet gaat haperen.

### 5c. Gerichte valstrikken

Een valstrik is een zet die de speler een **keuze** voorlegt, geen die hem straft:

| Valstrik | Wat de speler ziet | Wat de Titan wint |
|---|---|---|
| `bait-labs` | een goedkope lab-financiering, net te mooi | de speler investeert in capaciteit die de Titan 2 dagen later neutraliseert |
| `funnel` | een grens die dicht lijkt te gaan | de smokkelroute verlegt zich naar het reservoir dat de speler niet bewaakt |
| `feint-variant` | een variant die "nog niet" uitbreekt | de speler vaccineert de verkeerde regio |
| `reservoir-trap` | een slapend land dat weer opflakkert | de speler brandt een reservoir uit terwijl een tweede opent |
| `trial-decoy` | een publicatie die de cure lijkt te vertragen | de echte vertraging zit in de instituties |

Elke valstrik heeft: een aankondiging (news, `topic: "titan"`), een geldige tegenspeler, een cooldown
(één valstrik per 5 dagen), en een maximale duur (na 3 dagen is hij opgelost of verlopen). De speler
moet achteraf kunnen zeggen *waarom* het misging.

**Acceptatie.**
- Test: een patroon wordt pas gerapporteerd boven de confidence-drempel.
- Test: een valstrik heeft altijd een tegenspeler en verloopt na 3 dagen.
- Test: de voorspelling schrijft niets weg (state-identiteit vóór/na).
- Sweep `balance:titan` met armen `memory-off`, `forecast-1`, `forecast-3`, `traps-on`: de winst per arm
  is het bewijs, niet de indruk.

**Status (gebouwd).** Het geheugen is een rollend venster van `TitanReading`-regels (geen 40-daagse
EWMA-historie): per dag één meting van stille verspreiding, onrust/desinfo, smokkel en
lockdown-reflex. Het dominante patroon is het gemiddelde boven 0,35; daaronder is er geen profiel
(en dus geen beschuldiging). De radar rangschikt de regio's met de hoogste score; screening verlaagt
de score, omdat een bewaakte route minder waarschijnlijk is. De valstrik opent één corridor
(`bordersClosed = false`, `alert` omlaag, `screening = 0`), en sluit hem na 2 dagen met
`alert = 100`, `screening = 100` en een testgolf die een deel van de gevallen opruimt. Op normal
hooguit één per 24 dagen, op brutal één per 14. De Apex-puls gebruikt voor virus/bacterie
`useUnique` (drift/biofilm) en voor schimmel een gerichte sporenbloei in de laagste
`compliance`-regio's; zonder uniek valt hij terug op een gedwongen mutatie. De onrustpiek mikt op
regio's met `econStrain > 65` en `unrest > 60`, gesorteerd op de som. `casual` houdt zijn
Apex-pulsen in de bank (`pulseThresholds: []`), zodat de makkelijke stoel niet meteen een
drift-race op 50% begint. Gemeten met `npm run balance:titan` (54 runs, 41/54, geen timeouts,
elke cel boven de vloer) en `npm run balance:titan:cure` (36 runs, 36/36, geen timeouts).

---

## Stap 6 — Beschermingsregels voor de gates

Deze stap is de reden dat het plan überhaupt in stappen is geknipt: elke laag moet meetbaar blijven.

### 6a. De balans-gate (`npm run balance`, 222/288)

- **De gate is een kalibratieband, geen golden path.** Elke difficulty × pathogeen-cel wordt vergeleken
  met het niveau dat dezelfde meetopstelling haalt (`GATE` in `scripts/lib/table.mjs`); een cel faalt
  alleen onder dat niveau min 1,645 binomiale standaardfouten. Een verliezende seed binnen de band is
  het gekalibreerde resultaat.
- **Nieuwe systemen staan default uit.** `meters`, `events`, `pathogenMechanics` en `titan` krijgen een
  per-run vlag met default `false`; de gate meet dus exact dezelfde 288 runs als vandaag. Een systeem
  aanzetten in de default-config mag pas als (a) de gate ≥ 222/288 blijft, (b) elke cel `ok` is, en
  (c) `npm run balance:cure` groen is.
- **Elke knop heeft een sweep.** Nieuwe assen volgen de bestaande vorm: een script, een banner die de
  levers noemt, een parse-test, en een tabel met `ok`/band per cel. Geen constante verschuiven op
  gevoel; het commentaar bij de constante noemt de sweep.
- **Invarianten die tests bewaken:**
  - één `Math.random` (seedkeuze) — geen enkele nieuwe;
  - `stepDay` blijft puur: dezelfde state + dag geeft dezelfde state;
  - geen klok voor gameplay;
  - een fixture/share-link reproduceert de run inclusief meters, reservoirs en Titan-geheugen;
  - de Titanvoorspelling muteert de live state niet.
- **Rapportage:** een systeem dat de gate niet haalt, wordt niet "bijgesteld tot hij past" maar
  vastgelegd als bevinding in `docs/status.md` met de meetarm erbij.

### 6b. De UI-gate (`npm run ui:gate`, 5/5)

- **`ui-contract.json` is de enige bron van waarheid** voor de vijf schermen (`start`,
  `world-pathogen`, `world-cure`, `lab`, `end`). Nieuwe UI krijgt **checks erbij**; bestaande
  drempels worden nooit verzwakt en een `skip` nooit als bewijs geteld.
- **De vijf schermen blijven 5/5 PASS** (exit 0). Nieuwe kaartlagen (smokkelroutes, reservoirs,
  onrust) leven binnen `.map-svg`/`.map-area` en mogen `world.mapFill`, `world.row`, `world.legend` en
  `world.labels` niet breken.
- **Vastgelegde visuele taal** (uit `AGENTS.md`): matte leisteen-palet (`--bg #101317`, `--panel
  #171c22`, `--panel-2 #1e242c`, `--dna #e08244`, `--holo #4b96e6`, `--cure #3b82f6`, `--radius 6px`),
  labels ≥ 11px, geen neon, geen `backdrop-filter`-glas, geen corner brackets, geen ticker. Nieuwe
  events krijgen een eigen icoon/kleur binnen dat palet, geen nieuwe kleurenfamilie.
- **Layout-bewust:** CLASSIC controleert alle 15 punten per world-scherm; THEATRE slaat de
  rail-afhankelijke checks over met een expliciete reden (`.sidebar` bestaat daar bewust niet). Een
  nieuwe check mag geen valse FAIL in één van de twee layouts geven.
- **De UI leest flags, geen proza:** een nieuw event verschijnt omdat `milestone`/`topic` het zegt,
  niet omdat er een woord in de tekst staat.
- **Acceptatie:** `npm run ui:gate` → 5/5, exit 0; `npm run check` → exit 0 (130+ tests, build, gate,
  balans); `.inspector-out/ui-fixes.md` bevat geen openstaande orders. Bij een nieuwe check: contract-
  versie omhoog en de check in `ui-contract.json`, niet in de script-hardloop.

### 6c. De volgorde als poort

Elke stap landt alleen als de vorige groen is:

| Na stap | Moet groen zijn |
|---|---|
| 1 | `npm test`, `npm run balance`, replay-test, meters-sweep-arm |
| 2 | idem + events-sweep-arm + drie event-tests |
| 3 | idem + pathogen-sweep-arm (A/B per pathogeen) |
| 4 | idem + titan-sweep met `off`-vloer + kloon-isolatietest |
| 5 | idem + geheugen/valstrik-tests + forecast-budgettest |
| 6 | `npm run ui:gate` 5/5 en `npm run check` exit 0 met alle systeemvlaggen uit |

**Definition of done voor het hele plan.** De zes stappen staan, elke stap heeft zijn sweep en zijn
tests, `npm run check` is exit 0 met de systeemvlaggen uit, en `docs/status.md` noemt per systeem de
meetarm waarmee het aan/uit is vergeleken. Wat niet gehaald is, staat daar als bevinding — niet als
stilzwijgend uitgezette code.
