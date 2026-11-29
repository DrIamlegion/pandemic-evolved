# pandemic-evolved — projectstatus

*Plague Inc–achtig browserspel. React 19 + TypeScript + Vite, geen backend. Status per 27 november 2026.*

Dit document is een volledige, zelfstandige status: wat het project is, wat er werkt, welke getallen
gemeten zijn en wat er bewust open is. Het is bedoeld om zonder de repository te lezen te begrijpen.

---

## 1. Wat het is

Een ziekte-uitbraakspel in de browser. De simulatie draait volledig in de tab (geen server, geen
accounts, geen opslag): de speler evolueert een pathogeen via een trait-boom, de wereld reageert
(detectie, aandacht, landsgrenzen, een cure-programma), en een run eindigt in winst of verlies.

Sinds kort is er een tweede stoel: **cure-modus**, waarin de speler niet de ziekte maar de wereld
speelt — laboratoria financieren, landen vaccineren, grenzen sluiten — met dezelfde simulatie en
dezelfde kaart.

### Techniek

- React 19 + TypeScript (strict, `noUnusedLocals`, `noUnusedParameters`) + Vite 7.
- `src/game/` bevat de run zonder enige React-import: `sim.ts` (`stepDay`), `types.ts`,
  `evolution.ts` (traits, pathogenen, difficulties), `ops.ts`, `cure.ts`, `regions.ts`, `map.ts`,
  `scenarios.ts`, `genes.ts`, `manifesto.ts`, `fixture.ts`.
- `src/components/` bevat de schermen; `App.tsx` componeren ze.
- `scripts/` bevat de tests, render-harnesses en de balans-sweeps; `public/` wordt op de root geserveerd.

### Deterministisch

Een run is een functie van zijn seed en dagteller. `Math.random` bestaat één keer in de codebase — om
een seed te kiezen als er geen gegeven is — en er wordt geen klok gelezen voor gameplay. Een test
(`scripts/replay.test.mjs`) houdt dat vast.

Een willekeurige state is te bekijken via de query string, die zowel de app als de test-suite via
dezelfde `replayFixture` afspelen:

```
?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal&scenario=fakenews&mode=cure&play=1
```

De dag is geclampt op 500; zonder `play=1` staat de run gepauzeerd.

---

## 2. Huidige staat: groen

`npm run check` = `npm test && npm run build && npm run balance` → **exit 0**.

| Commando | Uitkomst |
|---|---|
| `npm test` | 108 tests, 108 pass, 0 fail |
| `npm run build` | `tsc -b && vite build` ok (alleen de bekende chunk-waarschuwing >500 kB) |
| `npm run balance` | 222/288 runs won, elke cel `ok` |
| `npm run balance:cure -- --seeds=2 --difficulties=normal` | exit 0 |

### De balans-gate

De gate is een kalibratiecheck, geen golden path. Per difficulty × pathogeen-cel wordt de winstkans
vergeleken met het niveau dat dezelfde meetopstelling zelf haalt (`GATE` in `scripts/lib/table.mjs`);
een cel faalt alleen onder het niveau min 1,645 binomiale standaardfouten (eenzijdige 95%-band).

| Difficulty | Bacteria | Virus | Fungus |
|---|---|---|---|
| casual | 100,0% | 100,0% | 100,0% |
| normal | 60,5% | 59,5% | 44,5% |
| brutal | 92,0% | 88,0% | 97,5% |

Een verliezende seed binnen die band is het gekalibreerde resultaat, geen defect. Bij een niveau van
100% is de band nul, dus daar is elke seed nodig.

---

## 3. Wat er inhoudelijk in zit

| Onderdeel | Omvang / details |
|---|---|
| Evolutieboom | 64 nodes: 28 symptom, 21 ability, 12 transmission, 3 cloning |
| Ziekten | bacteria, virus, fungus — elk eigen stats en een complexiteit-surcharge per trait |
| Difficulty | casual, normal, brutal |
| Genen (loadout) | 8: ATP Boost, Darwinist, Creationist, Teracyte, Aerocyte, Aquacyte, Cryophile, Thermophile |
| Scenario's | standard, Frozen World, Anti-Vax, Fake News, Sealed Borders, Heatwave — via effecten op cureSpeed, detectie, lucht/water en warmte/koude |
| Operaties (pathogeen-stoel) | 5: Hack the lab, Bribe the regulator, Publish a bad trial (90 dagen, power 0,55), Release a variant (10% herbesmetting), Sabotage the rollout |
| Cure-modus (wereld-stoel) | 3 hefbomen: Fund the labs $6 (+10 onderzoekscapaciteit), Vaccinate $5 (3% van één land), Close the borders $4; inkomen 0,6 m/dag, geschaald met het deel van de mensheid dat nog leeft |
| Extra systemen | wereld-die-leert (`attention`), daily seed, Fake News-manifest (topic/motive/blame), variant-release, omgekeerde win/loss-framing in het eindscherm voor de cure-stoel |

### Spelregels van het project

- **De simulatie beslist, de UI leest nooit proza.** `milestone` en `topic` worden gezet waar de
  gebeurtenis ontstaat; componenten printen `text` en vertakken op die flags, nooit op woordkeus.
- **Geen constante verschuiven zonder sweep erachter.** Waar een getal getuned is, noemt het
  commentaar de sweep die het mat.
- **Tests renderen het echte spul**: harnesses mounten de werkelijke componenten, dus een scherm kan
  alleen slagen door correct te renderen.
- Commentaar argueert, het vertelt niet na.

---

## 4. Hoe de balans gemeten wordt

Per as bestaat een sweep: `npm run balance:<studie>` met `spread`, `lethality`, `treatment`, `traits`,
`quota`, `clones`, `care`, `walkover`, `probe`, `gap` en `cure`. Elke sweep speelt dezelfde
deterministische runs met een vaste policy in plaats van een hand, over meerdere origins en seeds.

Speler-profielen: `precise` (koopt zodra het kan) en `human-limited` (25% kans dat een sitting gemist
wordt), plus `cadence` als niet-speler-referentie (elke dag één aankoop, niets gemist) — die laatste
staat bewust niet in de profielenlijst, omdat "mens min precies" een strategie met een beperking zou
mengen.

### Cure-modus, doorgemeten

4 vaste policies (`idle`, `labs`, `vaccinate`, `mixed`) × 2 origins × 12 seeds = 24 runs per cel,
dagcap 2000, ziekte gespeeld door `autoEvolve`. Een cel is de winstkans van de wereld: de cure haalt
100% vóór de ziekte de collapse-share bereikt.

| Difficulty | Bacteria | Virus | Fungus |
|---|---|---|---|
| casual | 0% (idle bezwijkt ~dag 302) | 0% (idle ~dag 200) | 0% (idle 11/24; gefinancierde cure onbeslist op dag 2000) |
| normal | 100% (idle dag 906) | 79% idle → 92 / 100 / 100 | 100% (idle dag 763) |
| brutal | 100% (idle dag 420) | 0% idle → 96 / 100 / 92 | 100% (idle dag 320) |

*(policies in volgorde: labs, vaccinate, mixed. `idle` geeft niets uit en is dus het niveau van de
ziekte zelf: de vloer die een policy moet verslaan.)*

#### Wat de vier constanten waard zijn

- **Inkomen 0,6 m/dag is een schouder, geen vlakke lijn.** Halveren naar 0,3 kost de labs-policy
  16,7 pt gepoold (p=0,02; brutal labs wint 63% tegen 96%), verdubbelen naar 1,2 levert +4,2 pt
  (p=0,31, ruis). De beurs bepaalt hoeveel onderzoekscapaciteit de wereld kan opbouwen voordat de
  uitbraak die weer afbreekt; voorbij 0,6 is er niets meer te kopen.
- **De prijzen $6/$5/$4 bepalen het tempo, bijna nooit de afloop.** ×0,5 geeft 44,1 aankopen per run
  in plaats van 10,2 bij dezelfde 24/24 winst; ×2 geeft 21/24 op brutal in plaats van 24/24 (−6,3 pt,
  niet te scheiden van ruis bij dit seed-aantal, p=0,08). Bij deze kosten komt een policy dagen
  tekort, geen geld.
- **Geld is niet de knellende factor van de modus.** Met `idle` — nul aankopen — wint de wereld alsnog
  normal bacteria (dag 906), normal fungus (dag 763), brutal bacteria (dag 420) en brutal fungus
  (dag 320), omdat de priority-cure zichzelf financiert uit de uitbraak die hij bestrijdt. De aankoop
  is alleen iets waard op de cellen waar de ziekte óók een bedreiging is (virus overal, en de
  collapse-cellen).

Deze cijfers staan in het commentaar bij `CURE` in `src/game/cure.ts` en in de header van
`scripts/cure-sweep.mjs`.

---

## 5. Openstaand — bewust niet gefixt

Deze vier punten zijn geconstateerd en gedocumenteerd, niet opgelost. Ze zijn de reden dat dit
document bestaat.

1. **De difficulty-as is omgekeerd voor de cure-stoel.** Het difficulty-label is dat van de ziekte,
   niet van de wereld. Gevolg: casual is voor de cure-speler de zwaarste stoel (verlies in elke cel,
   de ziekte laat de wereld op dag 200–306 instorten en een fungus-run eindigt nooit) en brutal de
   makkelijkste (5 van 9 cellen winst). Een speler die brutal kiest, kiest het snelste
   onderzoeksprogramma.
2. **Zwaar vaccineren verhongert het onderzoeksprogramma.** Op casual fungus houdt `vaccinate` de
   doden op 0,0% en de cure op 34% na 2000 dagen (78% na 5000): de priority-cure wordt betaald door
   actieve uitbraken, en mensen beschermen krimpt precies de uitbraak die de cure financiert. Dat is
   een echte keuze (vaccineren en leven, of onderzoeken en afmaken), maar het scenario heeft geen
   einde.
3. **`autoEvolve` koopt cheapest-first.** Daardoor speelt de ziekte traag op casual, met cure-runs van
   4000+ dagen. Het is de goedkoopste regel die dezelfde `canBuy`-voorwaarden hergebruikt (geld,
   privilege, forks, requires, `closedOn`), maar niet de sterkste speler.
4. **Nog niet gedaan:** de cure-afloop visueel in de browser bekijken (de cijfers zijn gesimuleerd,
   niet nagelopen op scherm); en de drie instituties (lab, regulator, media) als objecten met eigen
   staat plus een "infiltrate the vaccine"-tak voor de pathogeen-stoel.

---

## 6. Waar een ontwerpvoorstel aan moet voldoen

- **Geen herkalibratie zonder sweep.** Elke constante die verschuift moet met een bestaande of nieuwe
  sweep gemeten worden; de gate (`npm run check`) moet groen blijven op 222/288.
- **Geen tweede simulatie.** De cure-kant speelt de bestaande `stepDay`: elke hefboom verschuift een
  getal dat de simulatie al leest (capaciteit, immuniteit, grens), geen apart model.
- **Meetbaar met de bestaande infrastructuur**: vaste policies, meerdere origins, seeds, winstkans
  per cel, en een `idle`-vloer om de policy van de ziekte te scheiden.
- **De speler mag geen geld met niets te kopen overhouden**, en de wereld mag niet winnen door alleen
  af te wachten — dat is precies de bevinding hierboven.

### Vraag

> Hier is de staat van een Plague Inc-alternatief met een cure-modus, met de gemeten cijfers erbij.
> Geef een ontwerpvoorstel voor bevinding 1 en 2 dat de bestaande constanten respecteert (geen
> herkalibratie zonder sweep) en dat meetbaar is met de bestaande sweep-infrastructuur.
