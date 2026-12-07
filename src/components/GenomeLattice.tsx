import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CATEGORY_LABEL,
  COMPLEXITY_PER_TRAIT,
  NODES,
  NODE_BY_ID,
  PATHOGENS,
  blockedBy,
  nodeCost,
} from "../game/evolution";
import { ensureUnique, uniqueBlocked, uniqueFor } from "../game/unique";
import {
  HEX_H,
  HEX_W,
  TREE_HEX_H,
  TREE_HEX_W,
  layoutLattice,
  layoutTree,
} from "../game/lattice";
import {
  CONTAMINATION,
  CULTURE_REFUND,
  devolveBlocked,
  incubationDays,
  isLocked,
  refundFor,
  slotCapacity,
} from "../game/sim";
import { activeSynergies, synergyOf } from "../game/evolution";
import type { EvolutionNode, GameState } from "../game/types";
import { BioScan25D, projectedImpact } from "./BioScan25D";
import { DeltaList } from "./DeltaList";
import { traitDeltas } from "../game/preview";

interface Props {
  st: GameState;
  nodes: EvolutionNode[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onBuy: (nodeId: string) => void;
  onSell: (nodeId: string) => void;
  /** The laboratory's culture slot: cancel it for half the price back. */
  onCancelCulture?: (nodeId?: string) => void;
  /** Hex scale: the summoned lab has room for bigger cells than the rail. */
  scale?: number;
  /** The laboratory page draws the dossier in its own right-hand column. */
  showDossier?: boolean;
  /** Hand the dossier's synergy partner to the matrix: the other half of the pair is one click away. */
  onJump?: (nodeId: string) => void;
  /** The cell to scroll to and focus after a jump; `n` makes a repeat jump the same node fire again. */
  focusNode?: { id: string; n: number } | null;
  /** Rows a tier may stack before it spills into a new column; the lab page fans out sooner. */
  maxRows?: number;
  /** The laboratory page: 104×114 cells with a fixed gap and straight links between them. */
  spread?: boolean;
}

/**
 * One glyph per trait type, 24×24 so it reads across a room: the waves a pathogen rides, the fluid
 * it leaves, the biology it rewrites, the dose that stops it, the culture it is banked in.
 */
function TraitIcon({ category }: { category: EvolutionNode["category"] }) {
  const glyphs: Record<string, ReactNode> = {
    transmission: (
      <>
        <path d="M3 8h9a3 3 0 1 0-3-3" />
        <path d="M3 13h13a3 3 0 1 1-3 3" />
        <path d="M3 18h6" />
      </>
    ),
    symptom: <path d="M12 2.6c4 4.7 6.2 7.7 6.2 10.4a6.2 6.2 0 0 1-12.4 0C5.8 10.3 8 7.3 12 2.6Z" />,
    ability: <path d="M13.6 2.4 6.2 13.2h4.6L9.4 21.6 16.8 10.8h-4.6z" />,
    vaccine: (
      <>
        <path d="M12 2.6 20 5.4v6.1c0 4.5-3.4 8.3-8 9.5-4.6-1.2-8-5-8-9.5V5.4z" />
        <path d="M12 8.4v6M9 11.4h6" />
      </>
    ),
    cloning: (
      <>
        <path d="M7.4 2.2c9.2 4.6 0 15 9.2 19.6" />
        <path d="M16.6 2.2C7.4 6.8 16.6 17.2 7.4 21.8" />
        <path d="M7.8 6.4h8.4M7.8 17.6h8.4" />
      </>
    ),
  };
  return (
    <svg className="hex-icon" viewBox="0 0 24 24" aria-hidden="true">
      {glyphs[category] ?? glyphs.transmission}
    </svg>
  );
}

/** A sharp padlock for a closed cell, drawn small enough to sit in the hex's corner. */
function LockGlyph() {
  return (
    <svg className="hex-lock" viewBox="0 0 12 14" aria-hidden="true">
      <rect x="2" y="6" width="8" height="6.4" rx="1.1" />
      <path d="M3.9 6V4.2a2.1 2.1 0 0 1 4.2 0V6" />
    </svg>
  );
}

/**
 * The trait dossier: the right-hand column of the laboratory. One trait at a time — what it costs the
 * world, what it costs the institutions, what it costs the genome — and one copper button that does
 * the only thing there is to do here.
 *
 * All six dials keep their row even when a trait does not turn them: an em dash and an empty track
 * say "no effect" where a filled zero would claim one. Prerequisites name their own state, so a
 * locked cell reads as the reason it is locked rather than as a blank panel.
 */
export function TraitDossier({
  st,
  node,
  onBuy,
  onSell,
  onCancelCulture,
  onJump,
}: {
  st: GameState;
  node: EvolutionNode | null;
  onBuy: (nodeId: string) => void;
  onSell: (nodeId: string) => void;
  onCancelCulture?: (nodeId?: string) => void;
  /** Open the other half of a pair in the matrix, switching rooms when it lives in another one. */
  onJump?: (nodeId: string) => void;
}) {
  if (!node) {
    return (
      <aside className="lab-dossier-panel lat-dossier is-hint">
        <span className="dossier-badge">NO TRAIT SELECTED</span>
        <p className="dossier-hint">
          Hover a cell to read its dossier. Click to evolve — and remember that every trait you evolve
          raises the price of all the others.
        </p>
      </aside>
    );
  }

  const cost = nodeCost(node, st.pathogen, st.purchased, st.taxScope);
  const owned = Boolean(st.purchased[node.id]);
  const locked = isLocked(st, node);
  const committed: Record<string, true> = st.cultures.length
    ? { ...st.purchased, ...Object.fromEntries(st.cultures.map((c) => [c.nodeId, true as const])) }
    : st.purchased;
  const blockers = blockedBy(node, committed)
    .map((id) => NODE_BY_ID[id]?.name)
    .filter(Boolean);
  const affordable = !owned && !locked && Math.floor(st.dna) >= cost;
  // A purchased child or one still on the bench: the button says so before the click does.
  const hasChildren = devolveBlocked(st, node.id);
  // The hypothesis on the table: what this trait would do to the body, while it is still unbought.
  const projected = owned ? "" : projectedImpact(node);

  // The matrix: this trait has its own dish, or every dish is taken by somebody else's culture.
  const culture = st.cultures.find((entry) => entry.nodeId === node.id) ?? null;
  const slotBusy = !culture && st.cultures.length >= slotCapacity(st);
  const cultureDays = culture ? culture.totalDays : incubationDays(node, st.pathogen);
  const culturePct = culture
    ? Math.round(((culture.totalDays - culture.daysLeft) / Math.max(1, culture.totalDays)) * 100)
    : 0;
  // Synergy link: the pairs this trait is half of, and which of them are already live.
  const pairs = synergyOf(node.id);
  const live = activeSynergies(st.purchased, st.incubated, st.mode).filter(
    (s2) => s2.a === node.id || s2.b === node.id,
  );

  const prereqs = [
    ...(node.requires ?? []).map((id) => ({ id, any: false })),
    ...(node.requiresAny ?? []).map((id) => ({ id, any: true })),
  ].map((p) => ({ ...p, name: NODE_BY_ID[p.id]?.name ?? p.id, evolved: Boolean(st.purchased[p.id]) }));

  // The six dials the card is read by. `cureDrag` is what the trait takes off the world's cure
  // machinery: the rollout conversions for tier 1, the lab stock for tier 2.
  const cureDrag = Math.round(((node.vaccineSlow ?? 0) + (node.researchDrain ?? 0)) * 100);
  const alertGain = node.shock ? CONTAMINATION.alert : 0;
  const complexity = Math.round(COMPLEXITY_PER_TRAIT[st.pathogen]);
  const dials = [
    {
      label: "REPLICATION RATE",
      text: node.infectivity ? `+${node.infectivity}` : "—",
      pct: (node.infectivity ?? 0) * 4,
      tone: "inf",
    },
    {
      label: "SEVERITY",
      text: node.severity ? `+${node.severity}` : "—",
      pct: (node.severity ?? 0) * 4,
      tone: "sev",
    },
    {
      label: "LETHALITY",
      text: node.lethality ? `+${node.lethality}` : "—",
      pct: (node.lethality ?? 0) * 4,
      tone: "let",
    },
    {
      label: "CURE ATTENUATION",
      text: cureDrag ? `−${cureDrag}%` : "—",
      pct: cureDrag,
      tone: "cure",
    },
    {
      label: "INSTITUTION ALERT",
      text: alertGain ? `+${alertGain}` : "—",
      pct: alertGain * 4,
      tone: "alert",
    },
    { label: "GENOME COMPLEXITY", text: `+${complexity}`, pct: complexity * 20, tone: "complexity" },
  ];
  // Flags a bar cannot draw — mutation, stealth, the DNA a trait pays back — stay as chips.
  const extra: string[] = [];
  if (node.mutation) extra.push("mutates");
  if (node.active) extra.push("active");
  if (node.detect) extra.push(`+${node.detect} stealth`);
  if (node.dna) extra.push(`+${Math.round(node.dna * 100)}% DNA`);

  // The reason a locked trait is locked, in the names the player already reads in the tree: a hard
  // prerequisite chain reads "A + B", an either/or fork reads "A OR B". The button says it, so a
  // grey cell never sends the player hunting through the matrix for the missing piece.
  const missingHard = (node.requires ?? [])
    .filter((id) => !st.purchased[id])
    .map((id) => (NODE_BY_ID[id]?.name ?? id).toUpperCase());
  const missingAny = (node.requiresAny ?? [])
    .filter((id) => !st.purchased[id])
    .map((id) => (NODE_BY_ID[id]?.name ?? id).toUpperCase());
  const lockedReason = missingHard.length
    ? `REQUIRES ${missingHard.join(" + ")}`
    : missingAny.length
      ? `REQUIRES ${missingAny.join(" OR ")}`
      : "LOCKED";

  const action = culture
    ? `INCUBATING // ${culture.daysLeft}D`
    : slotBusy
      ? `INCUBATION MATRIX FULL // ${st.cultures.length}/${slotCapacity(st)}`
      : owned
    ? hasChildren
      ? "DEVOLVE • DEPENDANTS FIRST"
      : `DEVOLVE • +${refundFor(node.id, st.pathogen, st.purchased, st.taxScope)} DNA`
    : blockers.length > 0
      ? `BLOCKED BY ${String(blockers[0]).toUpperCase()}`
      : locked
        ? lockedReason
        : affordable
          ? `EVOLVE MUTATION // ${cost} DNA`
          : `NEED ${cost - Math.floor(st.dna)} MORE DNA`;

  // The same reason as a sentence, for the button's tooltip when it is not clickable.
  const disabled = culture ? true : slotBusy ? true : owned ? hasChildren : !affordable;
  const why = culture
    ? `A culture of ${node.name} is already growing`
    : slotBusy
      ? `All ${slotCapacity(st)} incubation dishes are growing another trait`
      : owned
        ? hasChildren
          ? "Devolve the traits it unlocks first"
          : "Devolve this trait"
        : blockers.length > 0
          ? `A trait you evolved closes this fork (${blockers.join(", ")})`
          : locked
            ? `${lockedReason.charAt(0)}${lockedReason.slice(1).toLowerCase()} before it can be evolved`
            : affordable
              ? "Evolve this mutation"
              : `Needs ${cost - Math.floor(st.dna)} more DNA`;

  return (
    <aside className="lab-dossier-panel lat-dossier">
      <div className="dossier-head">
        <h2 className="dossier-title">{node.name.toUpperCase()}</h2>
        <span className="dossier-badge">
          {CATEGORY_LABEL[node.category].toUpperCase()} • TIER {node.tier}
        </span>
      </div>

      <p className="dossier-desc">{node.desc}</p>

      {/* The hypothesis, named: what the trait under the cursor would do to the body, from the same
          tissue lists the scan lights. A bought trait has nothing left to project. */}
      {!owned && projected && (
        <p className="dossier-projected">
          <b>PROJECTED IMPACT</b> <span aria-hidden="true">//</span> {projected}
        </p>
      )}

      {/* The tissue plate and the effect report, side by side: the scan says where the strain does
          its damage, the rows say what it spends. The scan is the run's own 2.5D body (the same
          component the rail reads), scaled down to a thumbnail — no second anatomy. */}
      <div className="dossier-tissue">
        <div className="dossier-scan">
          <BioScan25D st={st} previewNode={owned ? null : node} />
        </div>
        <dl className="dossier-effects">
          {dials.map(({ label, text, pct, tone }) => (
            <div className={`dossier-stat${text === "—" ? " is-zero" : ""}`} key={label}>
              <dt className="ds-label">{label}</dt>
              <dd className="ds-value">{text}</dd>
              <span className="ds-track">
                <span
                  className="ds-fill"
                  style={{ width: `${pct <= 0 ? 0 : Math.max(2, Math.min(100, pct))}%` }}
                  data-tone={tone}
                />
              </span>
            </div>
          ))}
        </dl>
      </div>

      {extra.length > 0 && (
        <div className="insp-chips dossier-chips">
          {extra.map((chip) => (
            <span key={chip}>{chip}</span>
          ))}
        </div>
      )}

      {/* The dials above say what the trait adds; these rows say what the body goes from and to, so a
          purchase is read as a move on the run rather than a number on a card. */}
      {!owned && <DeltaList lines={traitDeltas(st, node)} title="AFTER EVOLUTION" />}

      <div className="dossier-req">
        <span>PREREQUISITES:</span>
        {prereqs.length === 0 ? (
          <b className="req-none">None</b>
        ) : (
          <ul className="req-rows">
            {prereqs.map((p) => (
              <li key={p.id} className={p.evolved ? "evolved" : "locked"}>
                <b>{p.name}</b>
                {p.any && <em>alternate</em>}
                <i>{p.evolved ? "Evolved" : "Locked"}</i>
              </li>
            ))}
          </ul>
        )}
      </div>

      {blockers.length > 0 && (
        <div className="insp-line danger dossier-blocked">Transmuted into {blockers.join(", ")}</div>
      )}
      {node.shock && (
        <div className="insp-line muted shock">One-shot: lab + regulator +25 alert</div>
      )}

      {/* INCUBATION — what the culture costs in days, and where it stands. */}
      {!owned && (
        <div className={`dossier-culture${culture ? " is-running" : ""}`}>
          {culture ? (
            <>
              <div className="dc-line">
                <span className="dc-key">SEQUENCING IN PROGRESS</span>
                <b className="dc-days">
                  {culture.daysLeft === 1 ? "1 DAY REMAINING" : `${culture.daysLeft} DAYS REMAINING`}
                </b>
              </div>
              <span
                className="dc-track"
                role="img"
                aria-label={`${culturePct}% of the culture's ${culture.totalDays} days`}
              >
                <span className="dc-fill" style={{ width: `${Math.max(3, culturePct)}%` }} />
              </span>
              <button
                type="button"
                className="dc-cancel"
                onClick={() => onCancelCulture?.(node.id)}
                title={`Abandon the culture: ${Math.floor(culture.paid * CULTURE_REFUND)} of its ${culture.paid} DNA comes back`}
              >
                CANCEL CULTURE · +{Math.floor(culture.paid * CULTURE_REFUND)} DNA
              </button>
            </>
          ) : (
            <div className="dc-line">
              <span className="dc-key">INCUBATION TIME</span>
              <b className="dc-days">
                {cultureDays} {cultureDays === 1 ? "DAY" : "DAYS"}
              </b>
              {slotBusy && <span className="dc-busy">SLOT BUSY</span>}
            </div>
          )}
        </div>
      )}

      {/* SYNERGY LINK — the half of the pair this trait is, and whether the pair is live. */}
      {pairs.length > 0 && (
        <div className={`dossier-synergy${live.length ? " is-live" : ""}`}>
          <span className="ds-key">{live.length ? "ACTIVE SYNERGY" : "SYNERGY POTENTIAL"}</span>
          {live.length > 0
            ? live.map((pair) => (
                <p className="ds-row" key={pair.id}>
                  <b>{pair.name}</b> <span>{pair.line}</span>
                </p>
              ))
            : pairs.map((pair) => {
                const otherId = pair.a === node.id ? pair.b : pair.a;
                const other = NODE_BY_ID[otherId];
                const ready = Boolean(st.purchased[otherId]) && Boolean(st.incubated[otherId]);
                return (
                  <p className="ds-row" key={pair.id}>
                    <b>{pair.name}</b>{" "}
                    <span className="ds-pair">
                      PAIR WITH{" "}
                      {onJump ? (
                        <button
                          type="button"
                          className="ds-jump"
                          onClick={() => onJump(otherId)}
                          title={`Open ${other?.name ?? otherId} on the matrix`}
                        >
                          {other?.name ?? otherId}
                        </button>
                      ) : (
                        (other?.name ?? otherId)
                      )}
                    </span>
                    <i>{ready ? "ready" : st.purchased[otherId] ? "needs a culture" : "missing"}</i>
                  </p>
                );
              })}
        </div>
      )}

      <button
        type="button"
        className={`dossier-cta${owned ? " is-owned" : ""}${culture ? " is-culture" : ""}`}
        disabled={disabled}
        title={disabled ? `${node.desc} — ${why}` : node.desc}
        onClick={() => (owned ? onSell(node.id) : onBuy(node.id))}
      >
        {action}
      </button>
    </aside>
  );
}

/**
 * The disease screen: a tree of traits with a link drawn between every pair of prerequisites, and a
 * dossier for whichever cell is picked. Clicking an affordable cell evolves it — one click, as in the
 * game this borrows from; devolving lives in the dossier.
 *
 * `spread` is the laboratory's reading of the same tree: fixed 104×114 cells, a 48/32 gap and
 * straight links, so a tier is a rank you read across instead of a column that presses on the next.
 */
/**
 * The laboratory's fourth room, per pathogen: one power, one sentence, one button. It lives beside the
 * tree because it is the same decision — spend DNA on the genome — and because a room of its own would
 * be a second screen for one button. The button is the only way to switch the pathogen's unique rules
 * on; until it is fired, the run plays exactly the numbers the balance gate measures.
 */
export function UniqueBench({ st, onUnique }: { st: GameState; onUnique: () => string | null }) {
  // What the last firing did, in the run's own words: the panel is the only place the player can
  // read the effect without hunting for the number it moved.
  const [last, setLast] = useState<string | null>(null);
  const action = uniqueFor(st.pathogen);
  const unique = ensureUnique(st);
  const blocked = uniqueBlocked(st, action);
  const status = !unique.active
    ? "DORMANT"
    : action.id === "drift"
      ? `DRIFT ${Math.round(unique.level)}%`
      : action.id === "biofilm"
        ? `RESISTANCE ${Math.round(unique.level)}%`
        : `${unique.uses} BURST${unique.uses === 1 ? "" : "S"}`;
  // Spores have no pressure to fill; the bar would be a lie for them, so it is only drawn where the
  // state it reports exists.
  const hasPressure = action.id !== "spores";

  return (
    <section className="ub" aria-label={`${action.tab}: ${action.name}`}>
      <header className="ub-head">
        <span className="ub-kicker">
          {action.tab} • {PATHOGENS[st.pathogen].name.toUpperCase()}
        </span>
        <h2 className="ub-name">{action.name}</h2>
      </header>

      <p className="ub-line">{action.oneLiner}</p>
      <p className="ub-desc">{action.desc}</p>

      <div className="ub-status">
        <span className="ub-label">POWER</span>
        {hasPressure ? (
          <span className="ub-track" role="img" aria-label={`${status}, ${Math.round(unique.level)} of 100`}>
            <span className="ub-fill" style={{ width: `${Math.max(2, Math.min(100, unique.level))}%` }} />
          </span>
        ) : (
          <span className="ub-track ub-track-empty" aria-hidden="true">
            <span className="ub-fill" style={{ width: `${Math.min(100, unique.uses * 12)}%` }} />
          </span>
        )}
        <span className="ub-value">{status}</span>
      </div>

      <button
        type="button"
        className={`ub-cta${blocked ? "" : " is-ready"}`}
        disabled={Boolean(blocked)}
        title={blocked ?? action.desc}
        onClick={() => {
          const line = onUnique();
          if (line) setLast(line);
        }}
        data-unique={action.id}
      >
        {blocked ?? `TRIGGER • ${action.cost} DNA`}
      </button>

      {last && <p className="ub-last">{last}</p>}

      <p className="ub-note">
        {unique.uses > 0
          ? `Fired ${unique.uses} time${unique.uses === 1 ? "" : "s"}. The ${action.tab.toLowerCase()} rules stay on for the rest of the run.`
          : "Firing it switches this pathogen's own rules on for the rest of the run."}
      </p>
    </section>
  );
}

export function GenomeLattice({
  st,
  nodes,
  selected,
  onSelect,
  onBuy,
  onSell,
  onCancelCulture,
  scale = 1,
  showDossier = true,
  onJump,
  focusNode,
  maxRows,
  spread = false,
}: Props) {
  // The plate a jump scrolls: the tree is wider than its stage, so the partner can sit off-screen.
  const plateRef = useRef<HTMLDivElement>(null);

  // A synergy jump hands the matrix a cell to show. It is a request, not a selection: the hover that
  // follows is the player's, so this only runs when the jump itself changes.
  useEffect(() => {
    if (!focusNode) return;
    const el = plateRef.current?.querySelector<HTMLElement>(`[data-node="${focusNode.id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    el.focus({ preventScroll: true });
  }, [focusNode]);
  const lat = useMemo(
    () => (spread ? layoutTree(nodes, maxRows ?? 5) : layoutLattice(nodes, scale, maxRows)),
    [nodes, scale, maxRows, spread],
  );

  const w = spread ? TREE_HEX_W : HEX_W * scale;
  const h = spread ? TREE_HEX_H : HEX_H * scale;
  const sel = selected ? (NODE_BY_ID[selected] ?? null) : null;

  // The owned set is mutated in place, so a sorted scalar tells both `evidence` and the pulse
  // effect when a trait was bought or devolved while the laboratory stayed open.
  const ownedKey = Object.keys(st.purchased)
    .filter((id) => st.purchased[id])
    .sort()
    .join("|");

  // The evidence log: every trait the strain carries gets an exhibit number, in alphabetical order
  // so the same genome always numbers the same way. The cell under the cursor takes the next number,
  // which is what the dossier is examining — bought or not.
  const evidence = useMemo(() => {
    const log = new Map<string, number>();
    (ownedKey ? ownedKey.split("|") : []).forEach((id, i) => log.set(id, i + 1));
    return log;
  }, [ownedKey]);

  // The active trace: the selected cell back through every prerequisite that links to it. It is the
  // same `requires`/`requiresAny` walk the lock rule uses, so the traced line is exactly the path a
  // purchase would have to travel.
  const trace = useMemo(() => {
    const nodes = new Set<string>();
    const edges = new Set<string>();
    if (!selected) return { nodes, edges };
    const seen = new Set<string>();
    const stack = [selected];
    while (stack.length) {
      const id = stack.pop() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      nodes.add(id);
      const node = NODE_BY_ID[id];
      if (!node) continue;
      for (const parent of [...(node.requires ?? []), ...(node.requiresAny ?? [])]) {
        edges.add(`${parent}->${id}`);
        stack.push(parent);
      }
    }
    return { nodes, edges };
  }, [selected]);

  // A purchase lights the synapses around the trait that was just bought: the lines it grew out of
  // and the follow-ups it opened.
  const ownedRef = useRef<Set<string> | null>(null);
  const [pulsing, setPulsing] = useState<Set<string>>(new Set());

  useEffect(() => {
    const owned = new Set(ownedKey ? ownedKey.split("|") : []);
    const before = ownedRef.current;
    ownedRef.current = owned;
    if (!before) return;
    const added = [...owned].filter((id) => !before.has(id));
    if (!added.length) return;
    const lit = new Set<string>();
    for (const node of NODES) {
      for (const parent of [...(node.requires ?? []), ...(node.requiresAny ?? [])]) {
        if (added.includes(parent) || added.includes(node.id)) lit.add(`${parent}->${node.id}`);
      }
    }
    if (!lit.size) return;
    setPulsing(lit);
    const timer = window.setTimeout(() => setPulsing(new Set()), 720);
    return () => window.clearTimeout(timer);
  }, [ownedKey]);

  return (
    <>
      <div className="lat-wrap" ref={plateRef}>
        <div className={`lat${spread ? " lat-tree" : ""}`} style={{ width: lat.width, height: lat.height }}>
          {/* The links are drawn in the lattice's own coordinate space, so the viewBox is that field
              exactly and `meet` keeps the strokes from being squeezed if a stylesheet ever sizes the
              plate differently: one unit is one CSS pixel at every window, and the cells below sit
              on the same coordinates. */}
          <svg
            className="lat-edges"
            width={lat.width}
            height={lat.height}
            viewBox={`0 0 ${lat.width} ${lat.height}`}
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            {lat.edges.map((e) => {
              const from = NODE_BY_ID[e.from];
              const to = NODE_BY_ID[e.to];
              // Copper runs between two cells that are open to the player; a closed cell is linked in
              // slate, so the tree still shows where it hangs without pretending it is reachable.
              const open =
                Boolean(st.purchased[e.from] || (from && !isLocked(st, from))) &&
                Boolean(st.purchased[e.to] || (to && !isLocked(st, to)));
              return (
                <line
                  key={e.id}
                  className={`lat-edge${open ? " on" : ""}${pulsing.has(e.id) ? " is-pulsing" : ""}${
                    trace.edges.has(e.id) ? " trace" : ""
                  }`}
                  x1={e.x1}
                  y1={e.y1}
                  x2={e.x2}
                  y2={e.y2}
                />
              );
            })}
          </svg>
          {lat.nodes.map(({ node, x, y }) => {
            const cost = nodeCost(node, st.pathogen, st.purchased, st.taxScope);
            const owned = Boolean(st.purchased[node.id]);
            const locked = isLocked(st, node);
            const dish = st.cultures.find((entry) => entry.nodeId === node.id) ?? null;
            const affordable = !owned && !locked && !dish && Math.floor(st.dna) >= cost;
            const cls = [
              "hex",
              owned ? "owned" : "",
              locked ? "locked" : "",
              affordable ? "affordable" : "",
              selected === node.id ? "sel" : "",
              trace.nodes.has(node.id) ? "is-traced" : "",
              dish ? "is-incubating" : "",
            ]
              .filter(Boolean)
              .join(" ");
            const ev = evidence.get(node.id);
            return (
              // The exhibit tag is drawn outside the button in the lab tree: the hexagon clips its
              // own children, so a tag that floats above the top edge cannot live inside it.
              <Fragment key={node.id}>
              <button
                type="button"
                className={cls}
                data-node={node.id}
                style={{ left: x, top: y, width: w, height: h }}
                onMouseEnter={() => onSelect(node.id)}
                onFocus={() => onSelect(node.id)}
                onClick={() => {
                  onSelect(node.id);
                  if (owned) return;
                  if (affordable) onBuy(node.id);
                }}
                aria-disabled={!owned && !affordable}
                aria-label={`${node.name}, ${owned ? "evolved" : `${cost} DNA${locked ? ", locked" : ""}`}`}
                title={node.desc}
              >
                <span className="hex-inner">
                  <span className="hex-contour" aria-hidden="true" />
                  {/* The cell's state as a lamp: amber when the strain carries the trait, dark when
                      it does not — the one reading that survives a glance at a full tier. */}
                  <span className="hex-led" aria-hidden="true" />
                  {/* The exhibit tag, on the specimen's flat top edge: a carried trait keeps its
                      number, and the cell under the cursor carries the number it would take. */}
                  {!spread && (ev !== undefined || selected === node.id) ? (
                    <span className="hex-ev">{`[EV-${String(
                      ev ?? evidence.size + 1,
                    ).padStart(2, "0")}]`}</span>
                  ) : null}
                  <TraitIcon category={node.category} />
                  <span className="hex-name">{node.name}</span>
                  {dish ? (
                    <span
                      className="hex-culture"
                      title={`Incubating: ${dish.daysLeft} of ${dish.totalDays} days left`}
                    >
                      <svg className="hc-ring" viewBox="0 0 20 20" aria-hidden="true">
                        <circle className="hc-track" cx="10" cy="10" r="7.5" />
                        <circle
                          className="hc-fill"
                          cx="10"
                          cy="10"
                          r="7.5"
                          style={{
                            strokeDasharray: `${
                              ((dish.totalDays - dish.daysLeft) / Math.max(1, dish.totalDays)) * 47.1
                            } 47.1`,
                          }}
                        />
                      </svg>
                      <b>{dish.daysLeft}D</b>
                    </span>
                  ) : (
                    <span className="hex-cost">{owned ? "✓" : cost}</span>
                  )}
                  {locked && !owned && <LockGlyph />}
                </span>
              </button>
              {spread && (ev !== undefined || selected === node.id) ? (
                <span
                  className={`hex-ev is-float${selected === node.id ? " is-sel" : ""}${
                    locked && !owned ? " is-locked" : ""
                  }`}
                  style={{ left: x + w / 2, top: y - 12 }}
                  aria-hidden="true"
                >{`[EV-${String(ev ?? evidence.size + 1).padStart(2, "0")}]`}</span>
              ) : null}
              </Fragment>
            );
          })}
        </div>
      </div>

      {showDossier && (
        <TraitDossier
          st={st}
          node={sel}
          onBuy={onBuy}
          onSell={onSell}
          onCancelCulture={onCancelCulture}
          onJump={onJump}
        />
      )}
    </>
  );
}
