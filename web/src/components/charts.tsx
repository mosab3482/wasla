import { useState } from "react";
import type { Breakdown } from "../../../shared/types.ts";
import { usePrefs } from "../prefs.tsx";

/** A round number at or above the largest value, with whole-number steps. */
export function niceScale(max: number): number[] {
  if (max <= 4) return [0, 1, 2, 3, 4].slice(0, Math.max(2, max + 1));
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough && Number.isInteger(s))!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

export function Columns({ data, label }: { data: { at: string; clicks: number }[]; label: string }) {
  const { t, f } = usePrefs();
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceScale(Math.max(...data.map((d) => d.clicks)));
  const top = ticks.at(-1)!;
  const every = data.length > 12 ? Math.ceil(data.length / 6) : 1;
  const point = active === null ? null : data[active]!;
  return (
    <figure className="chart">
      <div className="columns" dir="ltr" role="group" aria-label={label} onPointerLeave={() => setActive(null)}>
        <div className="grid" aria-hidden>{ticks.map((tick) => <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>{f.number(tick)}</span>)}</div>
        <div className="plot">
          {data.map((d, i) => (
            <button type="button" key={d.at} className="column" aria-label={`${f.bucket(d.at)}: ${t.common.clicks(d.clicks, f.number(d.clicks))}`}
              onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} data-active={active === i || undefined}>
              <i style={{ height: `${(d.clicks / top) * 100}%` }} />
            </button>
          ))}
          {point && active !== null && (
            <div className="tooltip" style={{ insetInlineStart: `clamp(56px, ${((active + 0.5) / data.length) * 100}%, calc(100% - 56px))` }}>
              <strong>{f.number(point.clicks)}</strong>
              <span>{f.bucket(point.at)}</span>
            </div>
          )}
        </div>
        <div className="ticks" aria-hidden>{data.map((d, i) => <span key={d.at}>{(data.length - 1 - i) % every === 0 ? f.bucket(d.at) : ""}</span>)}</div>
      </div>
    </figure>
  );
}

export function Bars({ title, rows, name }: { title: string; rows: Breakdown[]; name(key: string): string }) {
  const { f } = usePrefs();
  const total = rows.reduce((sum, row) => sum + row.clicks, 0);
  const max = rows[0]?.clicks ?? 1;
  if (total === 0) return null;
  return (
    <section className="bars">
      <h3>{title}</h3>
      <ul>
        {rows.map((row) => (
          <li key={row.key} title={f.percent(row.clicks / total)}>
            <span className="bar-name" dir="auto">{name(row.key)}</span>
            <span className="bar-track"><i style={{ inlineSize: `${(row.clicks / max) * 100}%` }} /></span>
            <span className="bar-value">{f.number(row.clicks)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const LEVELS = 5;

export function Week({ week, timeZone }: { week: number[][]; timeZone: string }) {
  const { t, f } = usePrefs();
  const [active, setActive] = useState<[number, number] | null>(null);
  const max = Math.max(...week.flat());
  const level = (clicks: number) => (clicks === 0 ? 0 : Math.max(1, Math.ceil((clicks / max) * LEVELS)));
  const describe = (day: number, hour: number) => `${f.longWeekday(day)} ${String(hour).padStart(2, "0")}:00`;
  return (
    <section className="week">
      <header>
        <h3>{t.link.week}</h3>
        <p className="hint" aria-live="polite">
          {active ? `${describe(...active)}: ${t.common.clicks(week[active[0]]![active[1]]!, f.number(week[active[0]]![active[1]]!))}` : t.link.weekHint(timeZone)}
        </p>
      </header>
      <div className="week-scroll">
        <table dir="ltr" onPointerLeave={() => setActive(null)}>
          <thead><tr><td />{week[0]!.map((_, hour) => <th key={hour} scope="col">{hour % 6 === 0 ? String(hour).padStart(2, "0") : <span className="visually-hidden">{hour}</span>}</th>)}</tr></thead>
          <tbody>
            {week.map((hours, day) => (
              <tr key={day}>
                <th scope="row">{f.weekday(day)}</th>
                {hours.map((clicks, hour) => (
                  <td key={hour} data-level={level(clicks)} onPointerEnter={() => setActive([day, hour])}><span className="visually-hidden">{f.number(clicks)}</span></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="scale" aria-hidden>{t.link.less}{Array.from({ length: LEVELS + 1 }, (_, i) => <i key={i} data-level={i} />)}{t.link.more}</p>
    </section>
  );
}
