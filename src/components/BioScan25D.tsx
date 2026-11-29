import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { assetUrl } from "../assetUrl.ts";
import { NODE_BY_ID } from "../game/evolution";
import type { EvolutionNode, GameState } from "../game/types";

type SystemId = "neuro" | "respiratory" | "cardio" | "digestive" | "skin";

interface SystemDef {
  id: SystemId;
  label: string;
  short: string;
  /** The one-line diagnosis uses a short anatomy name, not the full tooltip label. */
  lineLabel: string;
  /** The five anatomy targets, in percentages of the HD render's own frame. */
  zone: Pick<CSSProperties, "left" | "top" | "width" | "height">;
  traits: string[];
}

/**
 * The five systems the scan reads. A symptom belongs to the anatomy it attacks, not to its tab in
 * the lattice: coughing and fibrosis are both lung tissue, while a total organ failure is every
 * layer at once. The list is read-only data; nothing here changes a rule or a price.
 */
const SYSTEMS: SystemDef[] = [
  {
    id: "neuro",
    label: "Brain & nervous system",
    short: "NEURO",
    lineLabel: "Brain",
    zone: { left: "43%", top: "8.2%", width: "14%", height: "13%" },
    traits: ["s_insomnia", "s_paranoia", "s_seizures", "s_insanity", "s_coma", "s_prion"],
  },
  {
    id: "respiratory",
    label: "Airways & lungs",
    short: "LUNGS",
    lineLabel: "Airways",
    zone: { left: "38.5%", top: "21.5%", width: "23%", height: "14.5%" },
    traits: ["s_coughing", "s_pneumonia", "s_fibrosis", "s_bronchial", "s_haemoptysis"],
  },
  {
    id: "cardio",
    label: "Heart & blood vessels",
    short: "HEART",
    lineLabel: "Heart",
    zone: { left: "45%", top: "24.5%", width: "14.5%", height: "11.5%" },
    traits: [
      "s_fever",
      "s_inflammation",
      "s_anaemia",
      "s_haemophilia",
      "s_shock",
      "s_hyperpyrexia",
      "s_cytokine_storm",
    ],
  },
  {
    id: "digestive",
    label: "Digestion & stomach",
    short: "GUT",
    lineLabel: "Digestion",
    zone: { left: "40.5%", top: "34.5%", width: "19.5%", height: "15%" },
    traits: ["s_nausea", "s_vomiting", "s_diarrhoea"],
  },
  {
    id: "skin",
    label: "Lymph & skin",
    short: "SKIN",
    lineLabel: "Lymph & skin",
    zone: { left: "27%", top: "18%", width: "46%", height: "60%" },
    traits: ["s_rash", "s_sweating", "s_lesions", "s_necrosis", "s_immune_evasion"],
  },
];

/** A late symptom is not one organ's problem. */
const SYSTEMIC = new Set(["s_organfailure", "s_systemic_necrosis"]);

/**
 * The tissue a trait would hit, as the scan's own short names. The projection is a lookup in the
 * same five lists the glow zones read, so a hypothesis can never light a system its symptom would
 * not burden. `SYSTEMIC` is the one answer that is every organ at once.
 */
export function projectedImpact(node: EvolutionNode | null | undefined): string {
  if (!node) return "";
  if (SYSTEMIC.has(node.id)) return "SYSTEMIC";
  const hit = SYSTEMS.filter((system) => system.traits.includes(node.id));
  return hit.map((system) => system.short).join(" · ");
}

interface ReadSystem extends SystemDef {
  nodes: EvolutionNode[];
  pct: number;
  heat: string;
}

function readSystems(st: GameState): ReadSystem[] {
  const owned = Object.keys(st.purchased)
    .map((id) => NODE_BY_ID[id])
    .filter((node): node is EvolutionNode => Boolean(node));

  return SYSTEMS.map((def) => {
    const nodes = owned.filter((node) => def.traits.includes(node.id) || SYSTEMIC.has(node.id));
    const burden = nodes.reduce(
      (sum, node) =>
        sum + (node.severity ?? 0) + (node.lethality ?? 0) * 0.7 + (node.infectivity ?? 0) * 0.25,
      0,
    );
    // A single mild trait should read as a spot, not as a full organ. The floor is there so an
    // evolved system never says 0%; the global severity is the pathogen's own pressure on tissue.
    const pct = nodes.length
      ? Math.min(100, Math.round(8 + burden * 1.45 + Math.min(30, st.stats.severity) * 0.15))
      : 0;
    // Amber at a spot, a deeper clinical red once the tissue is badly burdened. No neon red.
    const heat = pct >= 70 ? "#c43d2f" : pct >= 40 ? "#ce6a43" : "#d8a05c";
    return { ...def, nodes, pct, heat };
  });
}

function rgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function zoneStyle(system: ReadSystem, heatScale: number): CSSProperties {
  const lit = system.pct > 0;
  if (!lit) {
    // A healthy system is invisible until inspected. The faint cyan is only revealed by hover or
    // focus, which keeps all five organs discoverable without putting five circles on the render.
    return {
      ...system.zone,
      "--heat": "#3db7e6",
      "--bio-fill": 0.1,
      "--zone-bg": `radial-gradient(ellipse at 50% 50%, ${rgba(
        "#3db7e6",
        0.2,
      )} 0%, ${rgba("#3db7e6", 0.09)} 42%, transparent 74%)`,
    } as CSSProperties;
  }
  // Active tissue glows warm and strong. The cure wave scales the warm fill down so the antibody
  // wash visibly pushes it back.
  const strength = Math.min(0.38, (0.14 + (system.pct / 100) * 0.34) * heatScale);
  return {
    ...system.zone,
    "--heat": system.heat,
    "--bio-fill": strength,
    "--zone-bg": `radial-gradient(ellipse at 50% 50%, ${rgba(system.heat, strength)} 0%, ${rgba(
      system.heat,
      strength * 0.58,
    )} 42%, transparent 74%)`,
  } as CSSProperties;
}

/**
 * A 2.5D anatomical scan read from the run itself. The HD hologram is the base plate; the five
 * organ systems are interactive glow zones on top of it. Every zone is a real focus target, so a
 * symptom can be traced to the tissue it burdens, and the same panel carries the cure wave in the
 * world's chair.
 */
export function BioScan25D({
  st,
  previewNode = null,
}: {
  st: GameState;
  /**
   * A trait the player is looking at but has not bought. Its tissue lights as a dashed, pulsing
   * steel-blue projection, beside the warm glow of the symptoms the strain already carries — the
   * one reading that says "this is where it would land", before any DNA is spent.
   */
  previewNode?: EvolutionNode | null;
}) {
  const systems = readSystems(st);
  const projected = new Set(
    previewNode
      ? systems
          .filter((system) => SYSTEMIC.has(previewNode.id) || system.traits.includes(previewNode.id))
          .map((system) => system.id)
      : [],
  );
  const [hovered, setHovered] = useState<SystemId | null>(null);
  const [pinned, setPinned] = useState<SystemId | null>(null);
  // The render lives at a fixed path. If it is ever unavailable, the stage keeps its quiet plate
  // instead of showing a browser's broken-image glyph or a hole in the rail.
  const [renderMissing, setRenderMissing] = useState(false);

  const strongest = systems.reduce((best, system) => (system.pct > best.pct ? system : best), systems[0]);
  const explicit = hovered ?? pinned;
  const active = systems.find((system) => system.id === explicit) ?? strongest;
  const affected = systems.filter((system) => system.pct > 0).length;
  // All five hitboxes share z-index 10; the body-wide skin layer comes first in the DOM so the
  // organ buttons above it receive the click at the chest, abdomen and head.
  const zoneLayer: Record<SystemId, number> = {
    skin: 0,
    respiratory: 1,
    cardio: 2,
    digestive: 3,
    neuro: 4,
  };
  const zoneSystems = [...systems].sort((a, b) => zoneLayer[a.id] - zoneLayer[b.id]);

  const cureWave = st.mode === "cure" && st.cure > 25;
  const cureStrength = cureWave ? Math.min(1, (st.cure - 25) / 75) : 0;
  // The antibody wave does not just paint over the infection: it visibly cools the heat map as the
  // programme advances, while the percentages keep reporting the damage underneath.
  const heatScale = st.mode === "cure" ? 1 - cureStrength * 0.58 : 1;
  // The heart starts around 44 bpm and reaches roughly 75 bpm at the pathogen's worst pressure.
  const pressure = Math.min(200, Math.max(0, st.stats.infectivity + st.stats.severity));
  const beat = Math.max(0.8, 1.35 - pressure * 0.00275);
  // A calm 4.2s breath; lung symptoms tighten the cycle, never into a pant.
  const lungs = systems.find((system) => system.id === "respiratory") ?? systems[0];
  const breath = 4.2 - Math.min(0.7, (lungs.pct / 100) * 0.7);

  const select = (id: SystemId) => setPinned((current) => (current === id ? null : id));
  const onKey = (event: KeyboardEvent<HTMLButtonElement>, id: SystemId) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    select(id);
  };

  const scanStyle = {
    "--bio-beat": `${beat.toFixed(2)}s`,
    "--bio-breath": `${breath.toFixed(2)}s`,
  } as CSSProperties;
  const names = active.nodes.map((node) => node.name);
  // One short line under the scan: two trait names carry the tissue, the count covers the rest.
  const shown = names.slice(0, 2).join(", ");
  const extra = names.length > 2 ? ` +${names.length - 2}` : "";

  return (
    <section
      className={`bio-scan${cureWave ? " has-cure" : ""}`}
      aria-label="2.5D anatomical body scan"
      style={scanStyle}
    >
      <div className="bio-scan-head">
        <span>
          BIO SCAN <b>2.5D</b>
        </span>
        {cureWave ? (
          <span className="bio-cure-tag">CURE {Math.round(st.cure)}%</span>
        ) : (
          <span>
            {affected}/{systems.length} SYSTEMS
          </span>
        )}
      </div>

      <div className="bio-frame">
        <div className="bio-stage">
          {renderMissing ? (
            <span className="bio-fallback" aria-hidden="true">
              HD SCAN · STANDBY
            </span>
          ) : (
            <img
              className="bio-hologram"
              src={assetUrl("news/bioscan-25d.png")}
              alt=""
              aria-hidden="true"
              width={896}
              height={1200}
              draggable={false}
              decoding="async"
              onError={() => setRenderMissing(true)}
            />
          )}

          <span className="bio-ct-line" aria-hidden="true" />

          <span className="bio-platform-ring" aria-hidden="true">
            <span className="bio-platform-ring-arc" />
          </span>

          <div className="bio-zones" role="group" aria-label="Organ systems">
            {zoneSystems.map((system) => (
              <button
                key={system.id}
                type="button"
                className={`bio-zone is-${system.id}${system.pct > 0 ? " is-lit" : ""}${
                  projected.has(system.id) ? " is-projected" : ""
                }${active.id === system.id && (explicit !== null || system.pct > 0) ? " is-focus" : ""
                }${explicit && active.id !== system.id && system.pct > 0 ? " is-dim" : ""}`}
                data-system={system.id}
                style={zoneStyle(system, heatScale)}
                aria-pressed={pinned === system.id}
                aria-label={`${system.label}: ${system.pct}% affected.${
                  system.nodes.length ? ` ${system.nodes.map((node) => node.name).join(", ")}.` : ""
                }${projected.has(system.id) && previewNode ? ` Projected impact: ${previewNode.name}.` : ""}`}
                title={system.label}
                onMouseEnter={() => setHovered(system.id)}
                onMouseLeave={() => setHovered((current) => (current === system.id ? null : current))}
                onFocus={() => setHovered(system.id)}
                onBlur={() => setHovered((current) => (current === system.id ? null : current))}
                onClick={() => select(system.id)}
                onKeyDown={(event) => onKey(event, system.id)}
              >
                <span className="bio-zone-frame" aria-hidden="true" />
                {projected.has(system.id) && (
                  <>
                    <span className="bio-zone-aim" aria-hidden="true" />
                    <span className="bio-zone-tag">PROJECTED IMPACT</span>
                  </>
                )}
              </button>
            ))}
          </div>

          {cureWave && (
            <span
              className="bio-cure-wave"
              style={{ opacity: 0.22 + cureStrength * 0.68 }}
              aria-hidden="true"
            />
          )}
        </div>

        <div className="bio-pills" role="group" aria-label="Organ systems">
          {systems.map((system) => (
            <button
              key={system.id}
              type="button"
              className={`bio-pill${system.pct > 0 ? " is-lit" : ""}${
                active.id === system.id ? " is-active" : ""
              }${pinned === system.id ? " is-pinned" : ""}`}
              style={{ "--heat": system.pct > 0 ? system.heat : "#728391" } as CSSProperties}
              aria-pressed={pinned === system.id}
              aria-controls="bio-diagnosis"
              title={system.label}
              onMouseEnter={() => setHovered(system.id)}
              onMouseLeave={() => setHovered((current) => (current === system.id ? null : current))}
              onFocus={() => setHovered(system.id)}
              onBlur={() => setHovered((current) => (current === system.id ? null : current))}
              onClick={() => select(system.id)}
              onKeyDown={(event) => onKey(event, system.id)}
            >
              <span>{system.short}</span>
              <b>{system.pct}%</b>
            </button>
          ))}
        </div>
      </div>

      <p
        className="bio-readout"
        id="bio-diagnosis"
        style={{ borderLeftColor: active.pct > 0 ? active.heat : "#41505d" }}
        title={names.length ? `${active.label}: ${names.join(", ")}` : active.label}
      >
        <b style={{ color: active.pct > 0 ? active.heat : "#aebac5" }}>{active.lineLabel}</b>
        {": "}
        {names.length ? `${shown}${extra}` : "no active traits"}
        {" • "}
        {active.pct}% affected
      </p>
    </section>
  );
}
