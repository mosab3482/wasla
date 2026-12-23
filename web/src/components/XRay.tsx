import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { SCENARIOS, type Scenario, type Span, type TraceResult, type TraceRun } from "../../../shared/types.ts";
import { errorText } from "../api.ts";
import { usePrefs } from "../prefs.tsx";
import { Button, Segmented } from "./ui.tsx";

type Series = "redis" | "waiting" | "mongo" | "background";

function seriesOf(span: Span): Series | null {
  if (span.background) return "background";
  if (span.status === "skipped") return null;
  if (span.name === "redis_get") return span.status === "timeout" ? "waiting" : "redis";
  if (span.name === "mongo_find") return "mongo";
  return null;
}

/** Runs a traced redirect on the server and draws the road it took and where the time went. */
export function XRay({ run, whenVisible = false }: { run(scenario: Scenario): Promise<TraceResult>; whenVisible?: boolean }) {
  const { t } = usePrefs();
  const [scenario, setScenario] = useState<Scenario>("warm");
  const [selected, setSelected] = useState(0);
  const trace = useMutation({ mutationFn: run, onSuccess: () => setSelected(0) });
  const root = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const { mutate } = trace;

  useEffect(() => {
    // The first run must not replace a scenario the visitor has already picked.
    const start = () => {
      if (!started.current) mutate("warm");
      started.current = true;
    };
    if (!whenVisible) {
      start();
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      start();
    }, { rootMargin: "120px" });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, [mutate, whenVisible]);

  const choose = (next: Scenario) => {
    started.current = true;
    setScenario(next);
    mutate(next);
  };
  const result = trace.data;
  const current = result?.runs[Math.min(selected, result.runs.length - 1)];

  return (
    <div className="xray" ref={root}>
      <div className="xray-bar">
        <Segmented label={t.xray.scenario} value={scenario} onChange={choose} options={SCENARIOS.map((name) => [name, t.xray.scenarios[name]])} />
        <Button onClick={() => trace.mutate(scenario)} busy={trace.isPending}>{trace.isPending ? t.xray.running : t.xray.run}</Button>
      </div>
      <p className="xray-explain">{t.xray.explain[scenario]}</p>
      {trace.isError && <p className="field-error" role="alert">{errorText(trace.error, t)}</p>}
      <Road run={current} key={`${result?.scenario}-${selected}-${trace.submittedAt}`} />
      {result && current && (
        <Timeline result={result} selected={result.runs.indexOf(current)} onSelect={setSelected} />
      )}
      <p className="hint">{t.xray.honest}</p>
    </div>
  );
}

const WIDE = {
  box: "0 0 800 272",
  nodes: { visitor: [70, 84], wasla: [250, 84], redis: [440, 84], mongo: [440, 196], destination: [730, 84] },
  main: "M70 84H250", toRedis: "M250 84H440", fromRedis: "M440 84H730",
  viaRedis: "M440 84V196", direct: "M250 84c60 0 60 112 120 112H440", fromMongo: "M440 196H520c60 0 60-112 120-112H730",
} as const;
const TALL = {
  box: "0 0 360 420",
  nodes: { visitor: [60, 30], wasla: [60, 124], redis: [60, 226], mongo: [236, 226], destination: [60, 384] },
  main: "M60 30V124", toRedis: "M60 124V226", fromRedis: "M60 226V384",
  viaRedis: "M60 226H236", direct: "M60 124c0 56 176 36 176 102", fromMongo: "M236 226v22c0 60-176 36-176 92V384",
} as const;

/** The redirect as a road. MongoDB is the detour, in the yellow that signs use for one. */
function Road({ run }: { run: TraceRun | undefined }) {
  const { t, f, lang } = usePrefs();
  const narrow = useNarrow();
  const g = narrow ? TALL : WIDE;
  const width = narrow ? 360 : 800;
  const flip = lang === "ar";

  const redis = run?.spans.find((span) => span.name === "redis_get");
  const mongo = run?.spans.find((span) => span.name === "mongo_find");
  const closed = redis?.status === "timeout" || redis?.status === "skipped" || redis?.status === "error";
  const skipped = redis?.status === "skipped";

  const route: string[] = !run ? [] : !mongo ? [g.main, g.toRedis, g.fromRedis] : skipped ? [g.main, g.direct, g.fromMongo] : [g.main, g.toRedis, g.viaRedis, g.fromMongo];
  const detour = new Set<string>(closed ? [g.viaRedis, g.direct, g.fromMongo] : []);
  const roads = [g.main, g.toRedis, g.fromRedis, g.viaRedis, g.direct, g.fromMongo];
  const place = ([x, y]: readonly [number, number]) => ({ x: flip ? width - x : x, y });

  const label = (name: keyof typeof g.nodes, title: string, note?: string) => {
    const { x, y } = place(g.nodes[name]);
    // Narrow: beside the stop, and for Redis on both sides of the road that leaves it. Wide: above the road, or below for MongoDB.
    const dx = narrow ? (flip ? -26 : 26) : 0;
    const [nameY, noteY] = narrow ? (name === "redis" ? [-14, 26] : [note ? -3 : 6, 19]) : name === "mongo" ? [44, 66] : [-34, -58];
    // "start" follows the page direction, so it is the side nearest the stop in both languages.
    const anchor = narrow ? "start" : "middle";
    return (
      <g>
        <text x={x + dx} y={y + nameY} textAnchor={anchor} className="node-name">{title}</text>
        {note && <text x={x + dx} y={y + noteY} textAnchor={anchor} className="node-note">{note}</text>}
      </g>
    );
  };

  const redisNote = !redis ? undefined : skipped ? t.xray.skipped : `${closed && !narrow ? `${t.xray.closed} ` : ""}${t.common.ms(f.ms(redis.duration))}`;
  const at = place(g.nodes.redis);
  return (
    <div className="road-map">
      <svg viewBox={g.box} role="img" aria-label={t.xray.explain[!run ? "warm" : !mongo ? "warm" : closed ? "redis_down" : "cold"]}>
        <g transform={flip ? `translate(${width} 0) scale(-1 1)` : undefined}>
          {roads.map((d) => <path key={d} d={d} className="lane" />)}
          {roads.filter((d) => route.includes(d)).map((d) => <path key={d} d={d} className={`lane active ${detour.has(d) ? "detour" : ""}`} pathLength={1} style={{ animationDelay: `${route.indexOf(d) * 160}ms` }} />)}
        </g>
        {(Object.keys(g.nodes) as (keyof typeof g.nodes)[]).map((name) => {
          const { x, y } = place(g.nodes[name]);
          return <circle key={name} cx={x} cy={y} r="13" className={`stop ${name === "redis" && closed ? "shut" : ""}`} />;
        })}
        {closed && <path d={`M${at.x - 7} ${at.y - 7}l14 14m0-14l-14 14`} className="shut-mark" />}
        {label("visitor", t.xray.visitor)}
        {label("wasla", "Wasla")}
        {label("redis", "Redis", redisNote)}
        {label("mongo", "MongoDB", mongo && t.common.ms(f.ms(mongo.duration)))}
        {label("destination", t.xray.destination, run && t.common.ms(f.ms(run.total)))}
      </svg>
    </div>
  );
}

function Timeline({ result, selected, onSelect }: { result: TraceResult; selected: number; onSelect(index: number): void }) {
  const { t, f } = usePrefs();
  const longest = Math.max(...result.runs.map((run) => Math.max(run.total, ...run.spans.map((span) => span.start + span.duration))), 1);
  const used = (["redis", "waiting", "mongo", "background"] as const).filter((series) => result.runs.some((run) => run.spans.some((span) => seriesOf(span) === series)));
  const run = result.runs[selected]!;
  return (
    <div className="timeline">
      <div className="timeline-head">
        <h3>{t.xray.timeline}</h3>
        <ul className="legend">{used.map((series) => <li key={series}><i className={series} />{t.xray.legend[series]}</li>)}</ul>
      </div>
      <ol>
        {result.runs.map((item, i) => (
          <li key={i}>
            <button type="button" aria-pressed={i === selected} onClick={() => onSelect(i)}>
              <span className="visit">{t.xray.visit(f.number(i + 1))}</span>
              <span className="track">
                {item.spans.map((span) => {
                  const series = seriesOf(span);
                  return series && span.duration > 0 && (
                    <i key={span.name} className={series} title={`${t.xray.spans[span.name]}: ${t.common.ms(f.ms(span.duration))}`}
                      style={{ insetInlineStart: `${(span.start / longest) * 100}%`, inlineSize: `${(span.duration / longest) * 100}%` }} />
                  );
                })}
              </span>
              <span className="total">{t.common.ms(f.ms(item.total))}</span>
            </button>
          </li>
        ))}
      </ol>
      <details>
        <summary>{t.common.table}</summary>
        <table>
          <caption>{t.xray.visit(f.number(selected + 1))}</caption>
          <thead><tr><th scope="col">{t.xray.step}</th><th scope="col">{t.xray.result}</th><th scope="col">{t.xray.duration}</th></tr></thead>
          <tbody>
            {run.spans.map((span) => (
              <tr key={span.name}><th scope="row">{t.xray.spans[span.name]}</th><td>{t.xray.statuses[span.status]}</td><td>{t.common.ms(f.ms(span.duration))}</td></tr>
            ))}
            <tr><th scope="row">{t.xray.total}</th><td /><td>{t.common.ms(f.ms(run.total))}</td></tr>
          </tbody>
        </table>
      </details>
    </div>
  );
}

function useNarrow(): boolean {
  const query = "(max-width: 640px)";
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}
