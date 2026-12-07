import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CATEGORY_LABEL,
  CLONE_IDS,
  DIFFICULTIES,
  NODES,
  NODE_BY_ID,
  PATHOGENS,
  complexitySurcharge,
  isClosedOn,
  nodeCost,
} from "../game/evolution";
import { GENES } from "../game/genes";
import { SCENARIOS } from "../game/scenarios";
import { fmtCount, fmtFull } from "../game/format";
import { REGION_BY_ID } from "../game/regions";
import {
  BREACH,
  LAB_PROTOCOL,
  alignmentPuzzle,
  benchCulture,
  breachBlocked,
  breachTarget,
  globalFearPenalty,
  governmentResponse,
  isLocked,
  slotCapacity,
  slotCost,
  titrationReading,
  totals,
} from "../game/sim";
import type { DnaBase } from "../game/sim";
import { OPERATIONS, OPERATION_ORDER, opCost, operationBlocked } from "../game/ops";
import type { OperId } from "../game/ops";
import {
  INSTITUTIONS,
  INSTITUTION_ORDER,
  institutionEscalation,
  institutionReading,
  institutionStance,
} from "../game/institutions";
import { CURE_ACTIONS, CURE_ORDER, cureBlocked } from "../game/cure";
import type { CureActionId } from "../game/cure";
import { CURE_COPY, money } from "./cureCopy";
import { DeltaList } from "./DeltaList";
import { cureDeltas, operationDeltas } from "../game/preview";
import { playUiClick } from "../audio/soundscape";
import { BioScan25D } from "./BioScan25D";
import { DnaHelix } from "./DnaHelix";
import { FearMeter } from "./FearMeter";
import { GenomeLattice, TraitDossier, UniqueBench } from "./GenomeLattice";
import { HelpTip } from "./HelpTip";
import { LabBench } from "./LabBench";
import { labDoorLabel, labDoorStatus } from "./labDoorStatus";
import { MicroscopeView } from "./MicroscopeView";
import { READOUT_HELP } from "./readoutHelp";
import { RegionFeed } from "./RegionFeed";
import { ensureUnique, uniqueFor } from "../game/unique";
import { WorldSummary } from "./MapView";
import type { Category, EvolutionNode, GameState, InstitutionStance } from "../game/types";

/** The classic rail is three rooms: what the run is, what you can buy, and where you are. */
export type RailSection = "status" | "actions" | "region";

/** What the laboratory's status bar prints: the trait the dossier is reading, and its state. */
export interface LabSelection {
  name: string;
  tier: number;
  category: Category;
  status: string;
}

const RAIL_SECTIONS: Array<{ id: RailSection; label: string }> = [
  { id: "status", label: "Status" },
  { id: "actions", label: "Actions" },
  { id: "region", label: "Region" },
];

interface Props {
  st: GameState;
  onBuy: (nodeId: string) => void;
  /** The lab's own purchase: start a culture instead of landing the trait now. */
  onIncubate?: (nodeId: string) => void;
  /** Abandon a culture for half its price back; with no id, the dish on the bench. */
  onCancelCulture?: (nodeId?: string) => void;
  /** Buy the next dish in the incubation matrix. */
  onExpandIncubator?: () => void;
  /** Put one running culture under the bench lens (alignment and titration read it). */
  onFocusCulture?: (nodeId: string) => void;
  onSell: (nodeId: string) => void;
  onSpore: () => void;
  /** Force a vector corridor through the picked region's sealed border. */
  onBreach?: (region: string) => void;
  /** Credits are spent on operations against the cure programme, not on the pathogen. */
  onOperation: (id: OperId, region: string | null) => void;
  /** The world's chair spends money on the response instead. */
  onCure: (id: CureActionId, region: string | null) => void;
  /** The rail only summarises the genome; evolving happens on the laboratory page. */
  onOpenLab?: () => void;
  /** Fire the selected pathogen's unique power; returns the ticker line when it did. */
  onUnique: () => string | null;
  /** "rail" is the classic sidebar (summary + link); "lab" is the laboratory page. */
  variant?: "rail" | "lab";
  /** The country the map has picked; its dossier lives in the rail, not on the map. */
  pickedRegion?: string | null;
  /** Which room opens first. The harness renders each one; the app opens on the actions room. */
  initialTab?: RailSection;
  /** The laboratory's status bar lives in the page shell, so the panel reports its trait upwards. */
  onSelectTrait?: (sel: LabSelection | null) => void;
  /** Genomic sequence alignment: three bases, one day off the running culture. */
  onAlignSequence?: (answer: DnaBase[]) => void;
  /** Culture media titration: pH and temperature; true when they hit the window. */
  onTitrateCulture?: (ph: number, temp: number) => boolean;
}

const CATEGORIES: Category[] = ["transmission", "symptom", "ability", "vaccine"];

/**
 * The room the laboratory opens on. A late run can have spent or emptied its first tree — every
 * transmission trait bought, or the purse unable to reach any of them — so the opening room is the
 * first tree the player can still evolve something in. The cloning bench and the unique power are
 * never the opening room: neither draws a lattice, and the dossier's one live button belongs to a
 * trait (the contract's `lab.stage`, `lab.tree.width` and `lab.cta` all assume that).
 *
 * The chain mirrors the selection rule: buyable → free → unowned → the first tree, so a run with
 * nothing left to buy still opens on a readable tree instead of an empty bench.
 */
function openingTab(st: GameState): Category {
  const rooms = CATEGORIES.map((category) => ({
    category,
    nodes: NODES.filter((n) => n.category === category && (!n.only || n.only === st.pathogen)),
  }));
  const purse = Math.floor(st.dna);
  const evolvable = (n: EvolutionNode) =>
    !st.purchased[n.id] &&
    !isLocked(st, n) &&
    purse >= nodeCost(n, st.pathogen, st.purchased, st.taxScope);
  const free = (n: EvolutionNode) => !st.purchased[n.id] && !isLocked(st, n);
  return (
    rooms.find((r) => r.nodes.some(evolvable))?.category ??
    rooms.find((r) => r.nodes.some(free))?.category ??
    rooms.find((r) => r.nodes.some((n) => !st.purchased[n.id]))?.category ??
    "transmission"
  );
}

/**
 * What each order buys, in one badge, so a card can be read without the paragraph under it. Every
 * line restates a number the simulation already applies (`ops.ts` / `cure.ts`), never a new one.
 */
const OP_EFFECT: Record<OperId, string> = {
  hack: "−10 cure points",
  bribe: "−18 research capacity",
  trial: "cure ×0.55 · 90 days",
  variant: "+15% immunity escape",
  rollout: "−40% immunity in target",
};

/** One glyph per operation: a terminal, a handshake, a paper, a branch, a crate. */
const OP_ICONS: Record<OperId, ReactNode> = {
  hack: (
    <>
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M7 9l3 3-3 3M12.5 15H17" />
    </>
  ),
  bribe: (
    <>
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <circle cx="12" cy="12" r="2.4" />
      <path d="M6 10v4M18 10v4" />
    </>
  ),
  trial: (
    <>
      <path d="M6 3h7l5 5v13H6z" />
      <path d="M13 3v5h5M9 13h6M9 17h6" />
    </>
  ),
  variant: (
    <>
      <path d="M6 4v6a4 4 0 0 0 4 4h8" />
      <path d="M15 11l3 3-3 3M6 20v-6" />
    </>
  ),
  rollout: (
    <>
      <path d="M3 9h11l4 3-4 3H3z" />
      <path d="M8 9V6h5v3M5 15v3" />
    </>
  ),
};

/** What each lever buys, in the same one-badge form the operations use. */
const CURE_EFFECT: Record<CureActionId, string> = {
  lab: "+10 CAPACITY",
  rollout: "+15% IMMUNE IN TARGET",
  lockdown: "BORDERS CLOSED · ALERT 100",
};

/** One glyph per lever: a flask, a syringe, a barrier. */
const CURE_ICONS: Record<CureActionId, ReactNode> = {
  lab: (
    <>
      <path d="M9 3h6M10 3v6L5.6 17.4A2.4 2.4 0 0 0 7.8 21h8.4a2.4 2.4 0 0 0 2.2-3.6L14 9V3" />
      <path d="M7.6 15h8.8" />
    </>
  ),
  rollout: (
    <>
      <path d="M4 20l4.4-4.4M8.4 15.6 4.6 11.8M6.6 13.6 13 7.2" />
      <path d="M11.4 2.8 21.2 12.6M15.6 4.6 19.4 8.4M9.6 10.6l3.8 3.8" />
    </>
  ),
  lockdown: (
    <>
      <path d="M4 20V9l8-5 8 5v11" />
      <path d="M9 20v-6h6v6M4 20h16" />
    </>
  ),
};

/** The two states a body can be caught in, in the rail's own words. `normal` is the quiet one. */
const STANCE_LABEL: Record<InstitutionStance, string> = {
  normal: "NORMAL",
  compromised: "COMPROMISED",
  hardened: "HARDENED",
};

function StatBar({
  label,
  value,
  color,
  help,
}: {
  label: string;
  value: number;
  color: string;
  help?: string;
}) {
  const pct = Math.max(2, Math.min(100, value));
  const inner = (
    <>
      <span className="stat-label">{label}</span>
      <span className="stat-track">
        <span className="stat-fill" style={{ width: `${pct}%`, background: color }} />
      </span>
      <span className="stat-value">{Math.round(Math.min(100, value))}</span>
    </>
  );
  if (help) {
    return (
      <HelpTip className="stat" text={help} align="right">
        {inner}
      </HelpTip>
    );
  }
  return <div className="stat">{inner}</div>;
}

export function SidePanel({
  st,
  onBuy,
  onIncubate,
  onCancelCulture,
  onExpandIncubator,
  onFocusCulture,
  onSell,
  onSpore,
  onOperation,
  onBreach,
  onCure,
  onOpenLab,
  onUnique,
  variant = "rail",
  pickedRegion,
  initialTab,
  onSelectTrait,
  onAlignSequence,
  onTitrateCulture,
}: Props) {
  const [tab, setTab] = useState<Category>(() => openingTab(st));
  // The unique tab is a room of its own, not a trait category: it has no nodes, no dossier and no
  // EVOLVE button, so it is a sibling of the tab state rather than a member of its type.
  const [special, setSpecial] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // A synergy partner the dossier has handed to the matrix: the cell to scroll to and focus.
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null);
  const jumpSeq = useRef(0);
  // The rail opens on the orders you can give: the run is an operation, not a readout. A run also
  // starts with its origin selected on the map, which is the game's own state rather than a request
  // to read a country — so the effect below only follows a pick the player makes afterwards.
  const [section, setSection] = useState<RailSection>(initialTab ?? "actions");
  // On a phone the rail is a bottom sheet: collapsed to its grip so the map keeps the window, and
  // opened over the map when a room is asked for. On a desktop shell the grip is not in the flow at
  // all (styles.css hides it above 900px) and this state changes nothing.
  const [sheetOpen, setSheetOpen] = useState(false);
  // Picking a country is a request to read it, so the rail follows the map into the region room.
  // Only a change does that: opening a state with a country already picked stays where it was.
  // A pick also opens the sheet, because a collapsed grip would otherwise swallow the dossier.
  const lastPicked = useRef<string | null>(pickedRegion ?? null);
  useEffect(() => {
    if (pickedRegion && pickedRegion !== lastPicked.current) {
      setSection("region");
      setSheetOpen(true);
    }
    lastPicked.current = pickedRegion ?? null;
  }, [pickedRegion]);
  const pathogen = PATHOGENS[st.pathogen];
  const difficulty = DIFFICULTIES[st.difficulty];
  const uniqueAction = uniqueFor(st.pathogen);
  const uniqueState = ensureUnique(st);
  const fear = globalFearPenalty(st.stats.severity);
  // The world's chair reads the programme it funds, not the pathogen's specimen card. Its share is of
  // the people still alive: the dead are neither protected nor part of the denominator.
  const world = st.mode === "cure" ? totals(st) : null;
  const immuneShare = world
    ? Math.min(1, world.immune / Math.max(1, world.pop - world.dead))
    : 0;
  const responseReadings = [
    {
      label: "Research capacity",
      value: `${Math.round(st.researchCapacity)}%`,
      pct: st.researchCapacity,
      color: "var(--cure)",
      help: READOUT_HELP.capacity,
    },
    {
      label: "Global attention",
      value: `${Math.round(st.attention * 100)}%`,
      pct: st.attention * 100,
      color: "var(--holo)",
      help: READOUT_HELP.attention,
    },
    {
      label: "Vaccinated / immune",
      value: `${(immuneShare * 100).toFixed(1)}%`,
      pct: immuneShare * 100,
      color: "var(--dna)",
      help: READOUT_HELP.immune,
    },
  ];

  // A pathogen's signature trait only exists for that pathogen.
  const nodes = useMemo(
    () => NODES.filter((n) => n.category === tab && (!n.only || n.only === st.pathogen)),
    [tab, st.pathogen],
  );
  // The picked country's dossier: what the map's hover readout leaves out.
  const regionDef = variant === "rail" && pickedRegion ? REGION_BY_ID[pickedRegion] : null;
  const regionState = regionDef ? st.regions[regionDef.id] : null;
  const govResponse = regionState ? governmentResponse(regionState.alert) : null;
  // The dossier's "Cure rollout" is this country's own figure: the share of the people still alive
  // that doses or recovery have protected. The world's programme is already in the HUD and the news
  // desk, and printing it here read as if the picked country had been reached when it had not.
  const regionRollout =
    regionDef && regionState
      ? Math.min(1, regionState.immune / Math.max(1, regionDef.pop - regionState.dead))
      : 0;
  // A sealed border is a wall the strain can pay to go round. The reason is the simulation's own line,
  // so the button, the hint and the rule can never disagree.
  const breachReason = regionDef ? breachBlocked(st, regionDef.id) : "PICK A COUNTRY FIRST";
  const breachInto = regionDef ? breachTarget(st, regionDef.id) : null;
  const breachIntoDef = breachInto ? REGION_BY_ID[breachInto] : null;
  const sporeReady = st.purchased.a_fungal_spores && st.spores > 0 && st.day >= st.sporeReadyDay;
  // Cloning only exists for a virus: it is a live culture of the strain, and only a virus can be
  // banked that way. Every other pathogen simply has no bench, rather than a dead tab.
  // `purchased` is mutated in place, so its identity never changes: the trait count is what tells
  // these two memos that a purchase or a sale has happened.
  const traitCount = Object.keys(st.purchased).length;
  // The dossier is never empty: with nothing hovered it reads the first trait this tab still offers,
  // and the lattice outlines the same cell, so the right column always explains something.
  const activeNode = useMemo(() => {
    const picked = selected ? (NODE_BY_ID[selected] ?? null) : null;
    if (picked && picked.category === tab) return picked;
    // The default is the first trait this tab can actually evolve — unowned, unlocked and paid for.
    // When the purse cannot reach any of them, the first free trait beats a locked one: a LOCKED
    // dossier is something the player asks for by hovering, never what the room opens on.
    const purse = Math.floor(st.dna);
    return (
      nodes.find(
        (n) =>
          !st.purchased[n.id] &&
          !isLocked(st, n) &&
          purse >= nodeCost(n, st.pathogen, st.purchased, st.taxScope),
      ) ??
      nodes.find((n) => !st.purchased[n.id] && !isLocked(st, n)) ??
      nodes.find((n) => !st.purchased[n.id]) ??
      nodes[0] ??
      null
    );
    // `purchased` is mutated in place, so its identity never changes: the trait count is what tells
    // this memo that a purchase or a sale has happened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, nodes, tab, traitCount]);
  // The copper button must be live the moment a tab appears: opening the laboratory or changing tab
  // lands on the first trait this tab can actually evolve — unowned, unlocked (which is also what a
  // spent fork reports) and paid for. A bought, locked or fork-spent selection is replaced on the
  // same trigger, and a purchase is one: `purchased` is mutated in place, so the trait count is what
  // tells this effect the cell it was reading has just been taken. Hovering is the player's — a
  // hover or a DNA tick never re-picks, so a locked dossier stays readable while it is being read.
  const autoTab = useRef<string | null>(null);
  useEffect(() => {
    const key = `${tab}|${traitCount}`;
    if (autoTab.current === key) return;
    autoTab.current = key;
    const purse = Math.floor(st.dna);
    const evolvable = (n: EvolutionNode) =>
      !st.purchased[n.id] &&
      !isLocked(st, n) &&
      purse >= nodeCost(n, st.pathogen, st.purchased, st.taxScope);
    // A free trait is one this tab still offers and the lock rule allows. Buyable is the default;
    // while nothing is affordable the first free trait is still a better read than a locked one.
    const free = (n: EvolutionNode) => !st.purchased[n.id] && !isLocked(st, n);
    const current = selected ? (NODE_BY_ID[selected] ?? null) : null;
    const anyEvolvable = nodes.some(evolvable);
    // A pick the player made is kept while it is the right thing to read: evolvable, or free while
    // there is nothing to afford. A locked or spent pick falls back to the tab's default.
    if (current && current.category === tab && (evolvable(current) || (!anyEvolvable && free(current))))
      return;
    const first =
      nodes.find(evolvable) ??
      nodes.find(free) ??
      nodes.find((n) => !st.purchased[n.id]) ??
      nodes[0];
    if (first) setSelected(first.id);
    // `purchased` is mutated in place: the tab and the trait count are the triggers, and the purse
    // is read at that moment rather than being a dependency of its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, traitCount, nodes]);

  // A synergy partner is a cross-reference, so the dossier can open it: the matrix switches to the
  // room the partner lives in, selects it, and the lattice scrolls it into view. The pick is the
  // player's, so the tab effect above is told not to replace it with the first evolvable trait.
  const jumpToTrait = (id: string) => {
    const node = NODE_BY_ID[id];
    if (!node) return;
    setSpecial(false);
    setTab(node.category);
    setSelected(id);
    autoTab.current = `${node.category}|${traitCount}`;
    jumpSeq.current += 1;
    setJump({ id, n: jumpSeq.current });
  };

  // The status bar under the page: what the dossier is reading and whether it can be bought. It is
  // computed here because this is where the purse and the lock rule live, and sent up once per
  // change rather than recomputed by the shell.
  const labCost = activeNode ? nodeCost(activeNode, st.pathogen, st.purchased, st.taxScope) : 0;
  const labStatus = !activeNode
    ? ""
    : st.purchased[activeNode.id]
      ? "EVOLVED"
      : isLocked(st, activeNode)
        ? "LOCKED"
        : Math.floor(st.dna) >= labCost
          ? "READY TO EVOLVE"
          : `NEEDS ${labCost - Math.floor(st.dna)} DNA`;
  useEffect(() => {
    onSelectTrait?.(
      activeNode
        ? {
            name: activeNode.name,
            tier: activeNode.tier,
            category: activeNode.category,
            status: labStatus,
          }
        : null,
    );
  }, [activeNode, labStatus, onSelectTrait]);
  // Whether the bench exists here is trait data, not a rule in this component: if a culture is
  // closed on this difficulty (`closedOn`), the tab and the button follow, and the trait's own
  // note is what the closed button says.
  const closedBench = useMemo(() => {
    const shut = CLONE_IDS.map((id) => NODE_BY_ID[id]).find((n) => isClosedOn(n, st.difficulty));
    return shut
      ? {
          where: DIFFICULTIES[st.difficulty].name,
          note: shut.closedNote ?? "no time left to grow it",
        }
      : null;
  }, [st.difficulty]);
  const cloningOpen = st.pathogen === "virus" && !closedBench;
  const categories = useMemo<Category[]>(
    () => (cloningOpen ? [...CATEGORIES, "cloning"] : CATEGORIES),
    [cloningOpen],
  );
  // Genome complexity: the reason the tree cannot simply be bought out.
  const traits = Object.keys(st.purchased).length;
  const bench = benchCulture(st);
  const cultureNode = bench ? NODE_BY_ID[bench.nodeId] : null;
  const nextSlot = slotCost(st);
  const surcharge = complexitySurcharge(st.purchased, st.pathogen, st.taxScope);
  // The rail's summary: how much of each branch is already evolved. The lattice
  // itself lives on the laboratory page, so this only counts.
  const genome = useMemo(
    () =>
      categories.map((c) => {
        const pool = NODES.filter((n) => n.category === c && (!n.only || n.only === st.pathogen));
        return { category: c, owned: pool.filter((n) => st.purchased[n.id]).length, total: pool.length };
      }),
    [st.purchased, st.pathogen, categories, traitCount],
  );

  const statusCard =
    st.mode === "cure" ? (
      <div className="disease-card response-card">
        <div className="dc-top">
          <span className="dc-name response-name">Global Response</span>
          <span className="dc-meta">
            {pathogen.name} · {difficulty.name}
            {st.scenario !== "standard" ? ` · ${SCENARIOS[st.scenario].name}` : ""}
          </span>
        </div>
        {st.genes.length > 0 && (
          <div className="dc-genes">
            {st.genes.map((id) => (
              <span key={id}>{GENES[id].name}</span>
            ))}
          </div>
        )}
        <div className="response-readings">
          {responseReadings.map(({ label, value, pct, color, help }) => (
            <HelpTip className="response-row" key={label} text={help} align="right">
              <span className="response-label">{label}</span>
              <span className="response-value">{value}</span>
              <span className="response-track">
                <span
                  className="response-fill"
                  style={{ width: `${Math.max(2, Math.min(100, pct))}%`, background: color }}
                />
              </span>
            </HelpTip>
          ))}
        </div>
        <BioScan25D st={st} />
      </div>
    ) : (
      <div className="disease-card">
        <div className="dc-top">
          <span className="dc-name" style={{ color: pathogen.color }}>
            {st.diseaseName}
          </span>
          <span className="dc-meta">
            {pathogen.name} · {difficulty.name}
            {st.scenario !== "standard" ? ` · ${SCENARIOS[st.scenario].name}` : ""}
          </span>
        </div>
        {st.genes.length > 0 && (
          <div className="dc-genes">
            {st.genes.map((id) => (
              <span key={id}>{GENES[id].name}</span>
            ))}
          </div>
        )}
        <StatBar label="Infectivity" value={st.stats.infectivity} color="var(--inf)" help={READOUT_HELP.infectivity} />
        <StatBar label="Severity" value={st.stats.severity} color="var(--sev)" help={READOUT_HELP.severity} />
        <StatBar label="Lethality" value={st.stats.lethality} color="var(--let)" help={READOUT_HELP.lethality} />
        {fear > 0 && <FearMeter label="PUBLIC FEAR" value={fear} />}
        <BioScan25D st={st} />
        <div className="dc-note">
          Symptoms spread the pathogen faster, but severity funds the cure and keeps people home — it slows your own spread.
        </div>
      </div>
    );

  const sporeButton = st.purchased.a_fungal_spores ? (
    <button
      type="button"
      className="spore-btn"
      onClick={onSpore}
      disabled={!sporeReady}
      title="Seed one random uninfected region"
    >
      <span>SPORE BURST</span>
      <b>
        {st.spores > 0
          ? st.day < st.sporeReadyDay
            ? `READY IN ${st.sporeReadyDay - st.day}D`
            : `${st.spores} LEFT`
          : "SPENT"}
      </b>
    </button>
  ) : null;

  const genomeSummary = (
    <div className="lab-summary">
      <div className="ls-head">
        <span className="ls-title">GENOME</span>
        <span className="ls-traits">
          {traits} trait{traits === 1 ? "" : "s"}
        </span>
      </div>
      <ul className="ls-rows">
        {genome.map(({ category, owned, total }, i) => (
          <li key={category}>
            <i className="ls-idx">{String(i + 1).padStart(2, "0")}</i>
            <span className="ls-name">{CATEGORY_LABEL[category]}</span>
            <span className="ls-count">
              {owned}
              <i>/{total}</i>
            </span>
          </li>
        ))}
      </ul>
      {surcharge > 0 && <p className="ls-rule">+{surcharge} DNA to every trait</p>}
      <p className="ls-note">
        Evolve, devolve and read dossiers on the laboratory page; the clock holds while you are there.
      </p>
    </div>
  );

  // The rail's laboratory door names why the visit pays: a culture that just landed, or a trait the
  // purse can buy right now. The reading lives in `labDoorStatus`, shared with the theatre's card.
  const door = labDoorStatus(st);

  const responseActions = (
    <div className="ops">
      <div className="ls-head">
        <span className="ls-title">RESPONSE</span>
        <span className="ls-traits">${Math.floor(st.budget)}m</span>
      </div>
      <ul className="ops-rows cure-levers">
        {CURE_ORDER.map((id) => {
          const def = CURE_ACTIONS[id];
          const copy = CURE_COPY[id];
          const blocked = cureBlocked(st, id, pickedRegion);
          // What the money buys, in one badge; the country it is spent in is named under it, the
          // way the pathogen's orders name the body behind the operation.
          const badge = CURE_EFFECT[id] ?? copy.badge;
          return (
            <li key={id}>
              <article className={`op-card cure-card${blocked ? " is-blocked" : " is-ready"}`}>
                <div className="opc-head">
                  <svg className="opc-icon" viewBox="0 0 24 24" aria-hidden="true">
                    {CURE_ICONS[id]}
                  </svg>
                  <h4 className="opc-title">{copy.name}</h4>
                  <span className="opc-cost">{money(def.cost)}</span>
                </div>
                <span className="opc-badge">{badge}</span>
                <p className="opc-desc">{def.desc}</p>
                <DeltaList lines={cureDeltas(st, id, pickedRegion ?? null)} />
                {def.needsRegion && (
                  <div className="opc-targetline">
                    TARGET: {regionDef ? regionDef.name.toUpperCase() : "PICK A COUNTRY FIRST"}
                  </div>
                )}
                <button
                  type="button"
                  className="opc-cta cure"
                  disabled={Boolean(blocked)}
                  title={blocked ? `${def.desc} — ${blocked}` : `${copy.verb}: ${def.desc}`}
                  onClick={() => onCure(id, pickedRegion ?? null)}
                >
                  {blocked ?? copy.verb}
                </button>
              </article>
            </li>
          );
        })}
      </ul>
    </div>
  );

  const showEarlyOps = st.mode === "pathogen" && st.credits === 0 && st.detectedDay === null;
  const showPathogenGuide = st.mode === "pathogen" && st.day < 30 && traits === 0;
  const showCureGuide = st.mode === "cure" && st.day < 20 && st.cure < 5;

  const firstStepsCard = showPathogenGuide ? (
    <div className="first-steps" aria-label="First steps">
      <div className="fs-head">
        <span className="fs-kicker">FIRST STEPS</span>
        <span className="fs-sub">DAY {st.day}</span>
      </div>
      <ol className="fs-list">
        <li className={st.dna >= 12 || st.day >= 4 ? "is-done" : ""}>
          <b>Collect DNA</b> — click pulsing helix icons on the map.
        </li>
        <li className={traits > 0 || st.cultures.length > 0 ? "is-done" : ""}>
          <b>Open Laboratory (L)</b> — evolve your first Transmission trait.
          {onOpenLab && (
            <button type="button" className="fs-link-btn" onClick={onOpenLab}>
              Open Lab →
            </button>
          )}
        </li>
        <li>
          <b>Watch Detection</b> — Operations below unlock once the cure begins.
        </li>
      </ol>
    </div>
  ) : showCureGuide ? (
    <div className="first-steps is-cure" aria-label="First steps">
      <div className="fs-head">
        <span className="fs-kicker">FIRST STEPS</span>
        <span className="fs-sub">DAY {st.day}</span>
      </div>
      <ol className="fs-list">
        <li className={st.researchCapacity > 50 ? "is-done" : ""}>
          <b>Fund the Labs</b> below to accelerate global cure research.
        </li>
        <li>
          <b>Click an infected country</b> on the map to Vaccinate or Close Borders.
        </li>
      </ol>
    </div>
  ) : null;

  const operations = (
    <div className={`ops${showEarlyOps ? " is-early" : ""}`}>
      <HelpTip className="ls-head" text={READOUT_HELP.credits} align="right">
        <span className="ls-title">OPERATIONS</span>
        <span className="ls-traits">
          {showEarlyOps
            ? "0 credits · unlocks later"
            : `${st.credits} credit${st.credits === 1 ? "" : "s"}${
                st.attention >= 0.3 ? ` · ${Math.round(st.attention * 100)}% watched` : ""
              }`}
        </span>
      </HelpTip>
      <ul className="ops-rows">
        {OPERATION_ORDER.map((id) => {
          const def = OPERATIONS[id];
          const blocked = operationBlocked(st, id, pickedRegion);
          const stance = def.target ? institutionStance(st, def.target) : null;
          return (
            <li key={id}>
              <article className={`op-card${blocked ? " is-blocked" : " is-ready"}`}>
                <div className="opc-head">
                  <svg className="opc-icon" viewBox="0 0 24 24" aria-hidden="true">
                    {OP_ICONS[id]}
                  </svg>
                  <h4 className="opc-title">{def.name}</h4>
                  <span className="opc-cost">{opCost(st, id)}c</span>
                </div>
                <span className="opc-badge">{OP_EFFECT[id]}</span>
                <p className="opc-desc">{def.desc}</p>
                <DeltaList lines={operationDeltas(st, id, pickedRegion ?? null)} title="EFFECT" />
                {def.target && stance && (
                  // The body behind the operation, and what hitting it again would cost: the alert
                  // is the same number the status room draws, so the two rooms cannot disagree.
                  <i className={`op-target ${stance}`}>
                    <b>{INSTITUTIONS[def.target].short}</b>
                    <span>{STANCE_LABEL[stance]}</span>
                    {stance === "hardened" && <span className="op-surcharge">+35%</span>}
                    <span className="op-alert">{Math.round(st.institutions[def.target].alert)}</span>
                  </i>
                )}
                {def.needsRegion && (
                  <div className="opc-targetline">
                    TARGET: {regionDef ? regionDef.name.toUpperCase() : "PICK A COUNTRY FIRST"}
                  </div>
                )}
                <button
                  type="button"
                  className="opc-cta"
                  data-op={id}
                  disabled={Boolean(blocked)}
                  title={blocked ? `${def.desc} — ${blocked}` : def.desc}
                  onClick={() => onOperation(id, pickedRegion ?? null)}
                >
                  {blocked ?? "RUN OPERATION"}
                </button>
              </article>
            </li>
          );
        })}
      </ul>
      {st.variant.gen > 0 && (
        <p className="ls-note">
          Wave {st.variant.gen + 1} · {st.variant.name} ignores{" "}
          {Math.round(st.variant.escape * 100)}% of immunity
        </p>
      )}
    </div>
  );

  // The three bodies the operations are aimed at. They belong in the status room on both chairs:
  // the pathogen reads what it has bought, the world reads what is watching its own programme. One
  // row per body — a name, the state, and the alert as a 4px bar — so the block stays a readout and
  // not a second copy of the action buttons.
  const hardenedCount = INSTITUTION_ORDER.filter((id) => institutionStance(st, id) === "hardened").length;
  const institutionsBlock = (
    <div className="institutions">
      <div className="ls-head">
        <span className="ls-title">INSTITUTIONS</span>
        <span className="ls-traits">
          {hardenedCount > 0 ? `${hardenedCount} HARDENED` : "NONE HARDENED"}
        </span>
      </div>
      <ul className="inst-rows">
        {INSTITUTION_ORDER.map((id) => {
          const stance = institutionStance(st, id);
          const inst = st.institutions[id];
          const reading = institutionReading(st, id);
          const escalation = institutionEscalation(st, id);
          return (
            <li className={`inst inst-${stance}`} key={id}>
              <div className="inst-top">
                <span className="inst-name">{INSTITUTIONS[id].name}</span>
                <span className={`inst-badge ${stance}`}>{STANCE_LABEL[stance]}</span>
              </div>
              <div className="inst-meter">
                <span
                  className="inst-track"
                  role="img"
                  aria-label={`${INSTITUTIONS[id].short} alert ${Math.round(inst.alert)} of 100`}
                >
                  <span
                    className="inst-fill"
                    style={{ width: `${Math.max(2, Math.min(100, inst.alert))}%` }}
                  />
                </span>
                <span className="inst-alert">{Math.round(inst.alert)}</span>
              </div>
              {/* The body's job, not its memory: the number the run already keeps, and the word
                  for what that number is doing today. Both are read, never written. */}
              <div className="inst-read">
                <span className="inst-read-label">{reading.label}</span>
                <span className="inst-read-value">{Math.round(reading.value)}%</span>
                <span className="inst-read-note">{reading.note}</span>
              </div>
              {/* Counter-intelligence: what the body has done about being played for a fool. The
                  rung and its measure are read from the alert, the world's attention, the cure and
                  the operations that have run — the same numbers the meter above is showing. */}
              {escalation.countermeasure && (
                <div className={`inst-ci is-${escalation.level.toLowerCase()}`}>
                  <span className="inst-ci-badge">CI {escalation.level}</span>
                  <span className="inst-ci-name">{escalation.countermeasure.name}</span>
                  <span className="inst-ci-why">{escalation.reason}</span>
                  <span className="inst-ci-line">{escalation.countermeasure.line}</span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );

  const regionDossier =
    regionDef && regionState && govResponse ? (
      <div className="region-rail">
        {/* The dossier opens with the place, not with a table: one window, four bars, one line and
            the three ways in. The facts below it are the ones a decision needs; climate and density
            moved out of the rail when the field report took that space. */}
        <RegionFeed def={regionDef} rs={regionState} cure={st.cure} capacity={st.researchCapacity} />
        <div className="rr-head">
          <span className="rr-kicker">REGION · {regionDef.continent}</span>
          <span className="rr-name">{regionDef.name}</span>
        </div>
        <dl className="rr-rows">
          {[
            ["Population", fmtFull(regionDef.pop)],
            ["Dead", fmtCount(regionState.dead)],
            ["Immune", fmtCount(regionState.immune)],
            ["Government", govResponse.label],
            ["Cure rollout", regionRollout > 0 ? `${(regionRollout * 100).toFixed(1)}%` : "—"],
          ].map(([label, value]) => (
            <div className="rr-row" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {st.mode === "pathogen" && regionState.bordersClosed && (
          <div className={`rr-breach${breachReason ? " is-blocked" : ""}`}>
            <div className="rr-breach-head">
              <span className="rr-breach-title">VECTOR CORRIDOR</span>
              <span className="rr-breach-meta">
                {BREACH.cost} DNA · {BREACH.cooldown}D COOLDOWN
              </span>
            </div>
            <p className="rr-breach-note">
              {breachReason ??
                (breachIntoDef
                  ? `Fly the closure and seed ${breachIntoDef.name}.`
                  : "No corridor is open out of this country.")}
            </p>
            <button
              type="button"
              className="rr-breach-btn"
              disabled={Boolean(breachReason)}
              title={
                breachReason ??
                `Force a vector corridor into ${breachIntoDef?.name ?? "a neighbour"} for ${BREACH.cost} DNA.`
              }
              onClick={() => {
                if (regionDef) onBreach?.(regionDef.id);
              }}
            >
              {breachReason ?? `BREACH CONTAINMENT // ${BREACH.cost} DNA`}
            </button>
          </div>
        )}
      </div>
    ) : (
      <p className="side-empty">Click a country on the map to open its dossier here.</p>
    );

  // The workbench's read: how much of the genome is already grown, and the next culture the bay can
  // deploy. Both are counts of `purchased`, so the bay never keeps a number the run does not.
  const genomeOwned = genome.reduce((n, g) => n + g.owned, 0);
  const genomeTotal = genome.reduce((n, g) => n + g.total, 0);
  // The two bench protocols: boards that exist only while the bay holds a dish. Both read the same
  // culture the header is counting down, so a plate without one is exactly the old plate.
  const puzzle = bench ? alignmentPuzzle(st) : null;
  const alignment = puzzle
    ? { target: puzzle.target, start: puzzle.start, stabilized: bench?.stabilized ?? false }
    : null;
  const titration = bench
    ? {
        done: bench.titrated,
        window: LAB_PROTOCOL.resonance,
        read: (ph: number, temp: number) => titrationReading(st, ph, temp),
      }
    : null;
  const nextClone = CLONE_IDS.find((id) => !st.purchased[id]) ?? null;
  const cloneCost = nextClone
    ? nodeCost(NODE_BY_ID[nextClone], st.pathogen, st.purchased, st.taxScope)
    : null;

  // The world summary at the foot of the rail: the programme, the protected and the ill, as shares
  // of the people who are still alive to be counted.
  const allPeople = totals(st);
  const livingPeople = Math.max(1, allPeople.pop - allPeople.dead);
  const summaryImmune = Math.min(1, allPeople.immune / livingPeople);
  const summaryInfected = Math.min(1, allPeople.infected / Math.max(1, allPeople.pop));

  return (
    <aside
      className={
        variant === "lab" ? "lab-body" : `sidebar${sheetOpen ? " is-sheet-open" : ""}`
      }
    >
      {variant === "lab" ? (
        <>
          {/* SPECIMEN BAY — what the strain is right now: the lens, its genome, its three biometric
              readouts, and (for a virus) the culture bank that spends DNA on infectivity. */}
          <section className="wb-bay" aria-label="Specimen bay">
            <div className="wb-block">
              <header className="wb-head">
                <span className="wb-micro">OPTICAL ASSAY // VIROLOGY SCAN</span>
                <span className="wb-led is-live" aria-hidden="true" />
              </header>
              <div className="wb-lens">
                <span className="wb-corner is-tl" aria-hidden="true" />
                <span className="wb-corner is-tr" aria-hidden="true" />
                <span className="wb-corner is-bl" aria-hidden="true" />
                <span className="wb-corner is-br" aria-hidden="true" />
                <MicroscopeView
                  strain={st.diseaseName.toUpperCase()}
                  titration={titration}
                  onTitrate={onTitrateCulture}
                />
              </div>
            </div>

            <div className="wb-block">
              <header className="wb-head">
                <span className="wb-micro">GENOMIC STRUCTURE // SEQUENCE 260 DNA</span>
                {st.cultures.length > 0 && (
                  <span className="wb-meta is-culture">
                    DISHES: {st.cultures.length}/{slotCapacity(st)}
                    {bench && (
                      <>
                        {" "}
                        · BENCH: {cultureNode?.name.toUpperCase() ?? bench.nodeId} // {bench.daysLeft}D
                      </>
                    )}
                  </span>
                )}
              </header>
              <div className="wb-genome">
                <DnaHelix
                  dna={st.dna}
                  markers={traits}
                  pathogen={st.pathogen}
                  alignment={alignment}
                  onAlign={onAlignSequence}
                />
                <dl className="wb-reads">
                  <div>
                    <dt>INFECTIVITY</dt>
                    <dd>{Math.round(st.stats.infectivity)}</dd>
                  </div>
                  <div>
                    <dt>SEVERITY</dt>
                    <dd>{Math.round(st.stats.severity)}</dd>
                  </div>
                  <div>
                    <dt>MUTATION COMPLEXITY</dt>
                    <dd>+{surcharge}</dd>
                  </div>
                </dl>
              </div>
            </div>

            <div className="wb-block wb-block-bank">
              <header className="wb-head">
                <span className="wb-micro">CLONING SYSTEM // CLONE BANK</span>
              </header>
              <LabBench
                strain={st.diseaseName.toUpperCase()}
                owned={CLONE_IDS.filter((id) => st.purchased[id]).length}
                cost={cloneCost}
                closed={closedBench}
                standby={st.pathogen === "virus" ? null : "NOT APPLICABLE"}
                dna={st.dna}
                onClone={() => {
                  if (nextClone) onBuy(nextClone);
                }}
              />
            </div>
          </section>

          {/* PATHOGEN MUTATION MATRIX — the tabs and the hex field they open. */}
          <section className="wb-matrix" aria-label="Pathogen mutation matrix">
            <header className="wb-head">
              <span className="wb-micro">BSL-4 // MUTATION MATRIX</span>
              <span className="wb-meta">
                {genomeOwned}/{genomeTotal} TRAITS
              </span>
            </header>
          {/* INCUBATION MATRIX — how many dishes this run can grow at once, what is growing in each,
              which one the bench protocols tune, and the next dish for sale. The count is a reading
              of the run, so the matrix header and the dossier cannot disagree about capacity. */}
          <div className="lab-slots" role="group" aria-label="Incubation matrix">
            <span className="lab-slots-label">
              INCUBATION SLOTS <b>{st.cultures.length} / {slotCapacity(st)}</b>
            </span>
            <span className="lab-dishes">
              {st.cultures.map((culture) => {
                const dishNode = NODE_BY_ID[culture.nodeId];
                const benched = bench?.nodeId === culture.nodeId;
                return (
                  <button
                    key={culture.nodeId}
                    type="button"
                    className={`lab-dish${benched ? " is-benched" : ""}`}
                    aria-pressed={benched}
                    title={`Put ${dishNode?.name ?? culture.nodeId} under the bench lens`}
                    onClick={() => onFocusCulture?.(culture.nodeId)}
                  >
                    {dishNode?.name.toUpperCase() ?? culture.nodeId} // {culture.daysLeft}D
                  </button>
                );
              })}
              {Array.from({ length: Math.max(0, slotCapacity(st) - st.cultures.length) }, (_, i) => (
                <span key={`dish-empty-${i}`} className="lab-dish is-empty">
                  EMPTY
                </span>
              ))}
            </span>
            {nextSlot === null ? (
              <span className="lab-slots-max">MATRIX AT FULL WIDTH</span>
            ) : (
              <button
                type="button"
                className="lab-slot-buy"
                onClick={() => onExpandIncubator?.()}
                disabled={st.dna < nextSlot}
                title="Widen the incubation matrix by one dish for the rest of the run"
              >
                + DISH // {nextSlot} DNA
              </button>
            )}
          </div>
          <div className="lab-tabs" role="tablist" aria-label="Trait sections">
            {categories.map((c) => {
              const counts = genome.find((g) => g.category === c);
              return (
                <button
                  key={c}
                  type="button"
                  role="tab"
                  aria-selected={!special && tab === c}
                  className={`lab-tab${!special && tab === c ? " active" : ""}`}
                  onClick={() => {
                    playUiClick();
                    setSpecial(false);
                    setTab(c);
                    setSelected((cur) => (cur && NODE_BY_ID[cur]?.category === c ? cur : null));
                  }}
                >
                  <span className="lab-tab-name">{CATEGORY_LABEL[c].toUpperCase()}</span>
                  <span className="lab-tab-count">
                    {counts?.owned ?? 0}/{counts?.total ?? 0}
                  </span>
                </button>
              );
            })}
            {/* The fourth room changes with the pathogen: MUTATION, RESISTANCE or SPORES. It is a
                lab power, not a trait, so its count is how often it has been fired, not a tier. */}
            <button
              type="button"
              role="tab"
              aria-selected={special}
              className={`lab-tab is-unique${special ? " active" : ""}`}
              onClick={() => {
                playUiClick();
                setSpecial(true);
              }}
              title={uniqueAction.oneLiner}
              data-unique-tab={uniqueAction.id}
            >
              <span className="lab-tab-name">{uniqueAction.tab}</span>
              <span className="lab-tab-count">
                {uniqueState.uses > 0 ? `${uniqueState.uses}×` : "NEW"}
              </span>
            </button>
          </div>

          {special ? (
            <div className="lab-unique">
              <UniqueBench st={st} onUnique={onUnique} />
            </div>
          ) : (
            <div className="lat-stage">
              <GenomeLattice
                st={st}
                nodes={nodes}
                selected={activeNode?.id ?? null}
                onSelect={(id) => {
                  playUiClick();
                  setSelected(id);
                }}
                onBuy={onIncubate ?? onBuy}
                onCancelCulture={onCancelCulture}
                onSell={onSell}
                onJump={jumpToTrait}
                focusNode={jump}
                maxRows={5}
                spread
                showDossier={false}
              />
            </div>
          )}
          </section>

          {/* ASSAY DOSSIER — the one trait the matrix has picked, read as an assay: dials, the
              report line, prerequisites, and the pinned action at the foot. */}
          <section className="wb-assay" aria-label="Assay dossier">
            <header className="wb-head">
              <span className="wb-micro">BSL-4 // ASSAY DOSSIER</span>
            </header>
            <TraitDossier
              st={st}
              node={activeNode}
              onBuy={onIncubate ?? onBuy}
              onSell={onSell}
              onCancelCulture={onCancelCulture}
              onJump={jumpToTrait}
            />
          </section>
        </>
      ) : (
        <>
          {/* The sheet's grip: on a phone this is the whole rail while it is collapsed, and the
              same three rooms open over the map once it is tapped. Above 900px the grip is hidden
              and the rail is always open, exactly as it was before v1.3. */}
          <button
            type="button"
            className="side-grip"
            aria-expanded={sheetOpen}
            aria-controls={`side-panel-${section}`}
            title={sheetOpen ? "Fold the orders away" : "Open the orders over the map"}
            onClick={() => {
              playUiClick();
              setSheetOpen((open) => !open);
            }}
          >
            <span className="sg-handle" aria-hidden="true" />
            <span className="sg-label">ORDERS · {section.toUpperCase()}</span>
            <span className="sg-hint">{sheetOpen ? "FOLD" : "OPEN"}</span>
          </button>
          <div className="side-tabs" role="tablist" aria-label="Rail">
            {RAIL_SECTIONS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`side-tab-${id}`}
                aria-controls={`side-panel-${id}`}
                aria-selected={section === id}
                className={`side-tab${section === id ? " active" : ""}`}
                onClick={() => {
                  playUiClick();
                  setSection(id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {/* One door for the whole rail, under the tabs and above the room's own scroll layer: the
              lab is where the run is played, so it stays one click away on every tab. */}
          {st.mode === "pathogen" && (
            <button
              type="button"
              className={`rail-lab-door${door ? " is-ready" : ""}${door === "mutation" ? " is-mutation" : ""}`}
              data-lab-door="rail"
              onClick={onOpenLab}
              title={
                door === "mutation"
                  ? "A culture just landed: open the laboratory to read the new trait (L)"
                  : door === "ready"
                    ? "Open the laboratory: enough DNA for a new mutation (L)"
                    : "Open the laboratory: evolve, devolve and read every trait's dossier (L)"
              }
            >
              <span className="rld-row">
                <svg className="rld-helix" viewBox="0 0 12 18" aria-hidden="true">
                  <path d="M2.5 1.5c7 3.2 0 6.3 7 9.5s0 4.6-7 5.5" />
                  <path d="M9.5 1.5c-7 3.2 0 6.3-7 9.5s0 4.6 7 5.5" />
                  <path d="M3 4.5h6M3 7.5h6M3 11h6M3 14h6" />
                </svg>
                <span className="rld-label">OPEN LABORATORY</span>
                <span className="rld-dot" aria-hidden="true">
                  •
                </span>
                <span className="rld-dna">{Math.floor(st.dna)} DNA</span>
                <span className="rld-go" aria-hidden="true">
                  →
                </span>
              </span>
              {door && <span className="rld-flag">{labDoorLabel(door)}</span>}
            </button>
          )}
          <div
            className="side-body"
            role="tabpanel"
            id={`side-panel-${section}`}
            aria-labelledby={`side-tab-${section}`}
          >
            {section === "status" && (
              <>
                {statusCard}
                {institutionsBlock}
                {st.mode === "pathogen" && genomeSummary}
              </>
            )}
            {section === "actions" &&
              (st.mode === "cure" ? (
                <>
                  {firstStepsCard}
                  {responseActions}
                </>
              ) : (
                <>
                  {firstStepsCard}
                  {sporeButton}
                  {operations}
                </>
              ))}
            {section === "region" && regionDossier}
          </div>
          <WorldSummary cure={st.cure} immune={summaryImmune} infected={summaryInfected} />
        </>
      )}
    </aside>
  );
}
