import { CLONE_INFECTIVITY, CLONE_IDS } from "../game/evolution";

interface Props {
  /** The strain under the lens, for the bay's label. */
  strain: string;
  /** How many clone cultures are standing in the incubators. */
  owned: number;
  /** The next culture's price, or null once the bench is full. */
  cost: number | null;
  /**
   * Set when this difficulty leaves no time for a culture: the name to show and the reason the
   * trait data gives. Null means the bench is open.
   */
  closed?: { where: string; note: string } | null;
  /** A pathogen that cannot be cultured at all: the bank stays in the panel, switched off. */
  standby?: string | null;
  dna: number;
  onClone: () => void;
}

/**
 * The clone bank: the incubator slots as status LEDs, the two numbers a culture moves, and the one
 * action the bank exists for.
 *
 * Every pathogen carries the panel — the workbench is the same instrument rack whichever strain is
 * loaded — so a bacterium reads `NOT APPLICABLE` instead of leaving a hole in the column.
 * Only the virus can spend DNA here, and only when the difficulty leaves time for a culture to grow.
 */
export function LabBench({
  strain,
  owned,
  cost,
  closed = null,
  standby = null,
  dna,
  onClone,
}: Props) {
  const full = cost === null;
  const applicable = !standby;
  const affordable = applicable && !closed && !full && Math.floor(dna) >= cost;
  const shortfall = full ? 0 : cost - Math.floor(dna);
  const action = standby
    ? standby
    : closed
      ? "NO BENCH TIME"
      : full
        ? "BANK FULL"
        : affordable
          ? "DEPLOY CLONE CULTURE"
          : `NEED ${shortfall} MORE DNA`;
  const sub = standby
    ? "culturing is a virus rule"
    : closed
      ? closed.note
      : full
        ? "no free incubator"
        : `+${CLONE_INFECTIVITY} infectivity${full ? "" : ` · ${cost} DNA`}`;
  const slots = Array.from({ length: CLONE_IDS.length }, (_, i) => i);

  return (
    <section
      className={`lb-bay${standby ? " is-standby" : ""}`}
      aria-label={`Clone bank: ${strain}`}
    >
      <div className="lb-bay-head">
        <span className="wb-micro">INCUBATORS</span>
        <span className="lb-count">
          {applicable ? `${owned}/${CLONE_IDS.length} IN CULTURE` : "STANDBY"}
        </span>
      </div>

      <ul className="lb-leds" aria-label={`${owned} of ${CLONE_IDS.length} incubators running`}>
        {slots.map((i) => (
          <li key={i} className={i < owned ? "is-on" : ""}>
            <span className="sr-only">
              {i < owned ? `culture ${i + 1} running` : `culture ${i + 1} empty`}
            </span>
          </li>
        ))}
      </ul>

      <dl className="lb-readouts">
        <div>
          <dt>INFECTIVITY</dt>
          <dd>{owned > 0 ? `+${owned * CLONE_INFECTIVITY}` : "—"}</dd>
        </div>
        <div>
          <dt>LYTIC EVENTS</dt>
          <dd>{applicable ? owned * 3 : "—"}</dd>
        </div>
      </dl>

      <button
        type="button"
        className={`lb-clone${affordable ? " ready" : ""}`}
        onClick={onClone}
        disabled={!affordable}
        title={
          standby
            ? `${standby}: only a virus can be grown in culture`
            : closed
              ? `${closed.where} leaves no time for a culture to grow: ${closed.note}`
              : full
                ? `All ${CLONE_IDS.length} culture slots are full`
                : affordable
                  ? "Grow one more clone culture"
                  : `Need ${shortfall} more DNA`
        }
      >
        <span className="lb-clone-main">{action}</span>
        <span className="lb-clone-sub">{sub}</span>
      </button>
    </section>
  );
}
