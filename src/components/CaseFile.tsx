import { caseFile } from "../game/casefile";
import type { GameState } from "../game/types";

/**
 * The strain dossier drawer: the run's proof, in one place, over the workbench it was gathered on.
 *
 * It is a drawer rather than a panel because the laboratory's plate is already full: opening it
 * covers part of the tree for a moment and closes again, so it cannot push the bay or the dossier
 * into a scrollbar. Everything in it is read from `caseFile(st)`, which is a pure function of the
 * run — the same numbers the tiles, the dossier and the rail are showing.
 */
export function CaseFile({ st, onClose }: { st: GameState; onClose: () => void }) {
  const file = caseFile(st);
  const groups = [
    { key: "specimens", label: "SPECIMENS", count: file.specimens.length },
    { key: "synergies", label: "SYNERGIES", count: file.synergies.length },
    { key: "counter", label: "COUNTER-INTEL", count: file.countermeasures.length },
    { key: "covert", label: "COVERT OPS", count: file.infiltrations.length },
    { key: "reports", label: "REPORTS", count: file.reports.length },
  ];

  return (
    <aside className="casefile" aria-label="Strain dossier">
      <div className="cf-head">
        <span className="cf-title">STRAIN DOSSIER</span>
        <span className="cf-count">
          {file.total} EXHIBIT{file.total === 1 ? "" : "S"}
        </span>
        <button type="button" className="cf-close" onClick={onClose} aria-label="Close strain dossier">
          ✕
        </button>
      </div>

      <div className="cf-tally" aria-hidden="true">
        {groups.map((g) => (
          <span key={g.key} className={`cf-tally-${g.key}`}>
            {g.label} {g.count}
          </span>
        ))}
      </div>

      <div className="cf-body">
        <section className="cf-sec">
          <h3 className="cf-sec-title">
            MUTATION INCUBATIONS <b>{file.cultured} BANKED</b>
            {file.protocols.length > 0 && <b>{file.protocols.length} LAB</b>}
          </h3>
          {file.specimens.length === 0 ? (
            <p className="cf-empty">No specimen has come out of the dish yet.</p>
          ) : (
            <ul className="cf-list">
              {file.specimens.map((s) => (
                <li key={s.tag} className={`cf-row${s.growing ? " is-growing" : ""}`}>
                  <span className="cf-tag">[{s.tag}]</span>
                  <span className="cf-name">{s.name}</span>
                  <span className="cf-state">
                    {s.growing ? `GROWING ${s.days}D` : "CULTURED"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {/* Bench work, kept as a detail under the dish it was run on: the two protocols touch the
              run (a day, two DNA) but they are evidence, not a resource the file reports. */}
          {file.protocols.length > 0 && (
            <ul className="cf-list cf-protocols">
              {file.protocols.map((p, i) => (
                <li key={`${p.day}-${p.name}-${i}`} className="cf-row is-protocol">
                  <span className="cf-tag">D{p.day}</span>
                  <span className="cf-name">{p.name}</span>
                  <span className="cf-state">{p.protocol}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cf-sec">
          <h3 className="cf-sec-title">GENETIC SYNERGIES</h3>
          {file.synergies.length === 0 ? (
            <p className="cf-empty">No pair has linked yet — two cultured traits can lock together.</p>
          ) : (
            <ul className="cf-list">
              {file.synergies.map((s) => (
                <li key={s.name} className="cf-row is-synergy">
                  <span className="cf-name">{s.name}</span>
                  <span className="cf-line">{s.line}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cf-sec">
          <h3 className="cf-sec-title">COUNTER-INTELLIGENCE</h3>
          {file.countermeasures.length === 0 ? (
            <p className="cf-empty">Every institution is still nominal.</p>
          ) : (
            <ul className="cf-list">
              {file.countermeasures.map((c) => (
                <li key={c.institution} className="cf-row is-counter">
                  <span className={`cf-level is-${c.level.toLowerCase()}`}>{c.level}</span>
                  <span className="cf-name">{c.name}</span>
                  <span className="cf-org">{c.institution}</span>
                  <span className="cf-line">{c.line}</span>
                  <span className="cf-reason">{c.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cf-sec">
          <h3 className="cf-sec-title">COVERT OPERATIONS</h3>
          {file.infiltrations.length === 0 ? (
            <p className="cf-empty">No order has gone through the terminal yet.</p>
          ) : (
            <ul className="cf-list">
              {file.infiltrations.map((entry, i) => (
                <li key={`${entry.day}-${entry.op}-${i}`} className="cf-row is-covert">
                  <span className="cf-day">D{String(entry.day).padStart(3, "0")}</span>
                  <span className={`cf-verdict is-${entry.verdict.toLowerCase()}`}>{entry.verdict}</span>
                  <span className="cf-name">{entry.op}</span>
                  <span className="cf-org">{entry.institution}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cf-sec">
          <h3 className="cf-sec-title">INTERCEPTED SITUATION REPORTS</h3>
          {file.reports.length === 0 ? (
            <p className="cf-empty">Nothing on the wire has been flagged yet.</p>
          ) : (
            <ul className="cf-list">
              {file.reports.map((r) => (
                <li key={r.id} className="cf-row is-report">
                  <span className="cf-day">D{String(r.day).padStart(3, "0")}</span>
                  <span className="cf-text">{r.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
