import type { ReactNode } from "react";

export interface Branch {
  id: string;
  /** What leads here: a visitor or a condition. */
  via: ReactNode;
  place: ReactNode;
}

/**
 * A link drawn as an advance-direction sign: one road, an exit for every rule,
 * and the default destination straight ahead. `taken` lights up the route.
 */
export function Junction({ branches, straight, taken, className = "" }: { branches: Branch[]; straight: Branch; taken: string | null; className?: string }) {
  const rows = [...branches, straight];
  const index = taken === null ? -1 : rows.findIndex((row) => row.id === taken);
  return (
    <ol className={`junction ${index < 0 ? "undecided" : ""} ${className}`}>
      {rows.map((row, i) => {
        const last = i === rows.length - 1;
        const state = index < 0 ? "" : i === index ? "taken" : i < index ? "passed" : "beyond";
        return (
          <li key={row.id} className={`${last ? "straight" : "exit"} ${state}`} aria-current={i === index || undefined}>
            <span className="road" aria-hidden>
              <i className="trunk-in" />
              {last ? <i className="arrow-end" /> : <><i className="trunk-out" /><i className="ramp" /><i className="arrow-exit" /></>}
            </span>
            <span className="place">
              <span className="via">{row.via}</span>
              <span className="to">{row.place}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

