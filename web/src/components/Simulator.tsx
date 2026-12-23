import { Check, X } from "lucide-react";
import { useId, useState } from "react";
import { influence, resolveRoute } from "../../../shared/routing.ts";
import type { Rule, Visitor } from "../../../shared/types.ts";
import { displayUrl } from "../../../shared/url.ts";
import { describeActual, describeCondition } from "../describe.ts";
import { usePrefs } from "../prefs.tsx";
import { clockChoices, momentAt, PRESETS, type Preset } from "../visitors.ts";
import { Junction } from "./Junction.tsx";
import { Button, Field, Segmented } from "./ui.tsx";

export const COMMON_LANGUAGES = ["ar", "en", "fr", "ur", "tr", "es", "de", "hi", "id", "zh"];

interface SimulatorProps {
  destination: string;
  rules: Rule[];
  presets?: Preset[];
  /** The hour to begin with. The current hour when left out. */
  startAt?: string;
  /** Off when the rules cover every visitor: the last rule is then the road straight ahead. */
  showDefault?: boolean;
}

/** Shows where a visitor would end up, using the function the server uses. */
export function Simulator({ destination, rules, presets = Object.keys(PRESETS) as Preset[], startAt, showDefault = true }: SimulatorProps) {
  const { t, f, lang } = usePrefs();
  const personId = useId();
  const [preset, setPreset] = useState<Preset>("iphone");
  const [language, setLanguage] = useState<string>(lang);
  const [clock, setClock] = useState(() => startAt ?? `${String(new Date().getHours()).padStart(2, "0")}:00`);
  const [day, setDay] = useState(() => new Date().getDay());
  const [person, setPerson] = useState(1);

  const [device, os] = PRESETS[preset];
  const visitor: Visitor = { id: `simulated-${person}`, device, os, language };
  const now = momentAt(day, clock);
  const decision = resolveRoute({ destination, rules }, visitor, now);
  const place = (url: string) => <bdi dir="ltr">{displayUrl(url) || "…"}</bdi>;

  const names = new Map(rules.map((rule, i) => [
    rule.id, rule.label || rule.when.map((condition) => describeCondition(condition, t, f)).join(" + ") || t.routing.untitled(f.number(i + 1)),
  ]));
  const using = (kind: "time" | "share") => rules.filter((rule) => rule.when.some((condition) => condition.kind === kind));
  const timed = using("time");
  const shared = using("share");
  const asksForDay = timed.some((rule) => rule.when.some((condition) => condition.kind === "time" && condition.days.length < 7));
  const effect = (kind: "time" | "share") => {
    const { matters, decidedBy } = influence(kind, { rules }, visitor, now);
    if (matters) return t.routing.affects(using(kind).map((rule) => names.get(rule.id)!));
    return decidedBy ? t.routing.decidedFirst(names.get(decidedBy)!) : t.routing.noEffect;
  };

  const rows = rules.map((rule) => ({ id: rule.id, via: names.get(rule.id), place: place(rule.to) }));
  if (showDefault) rows.push({ id: "default", via: t.routing.default, place: place(destination) });

  return (
    <div className="simulator">
      <div className="simulator-controls">
        <div className="field">
          <span className="field-name" aria-hidden>{t.routing.visitor}</span>
          <Segmented label={t.routing.visitor} value={preset} onChange={setPreset} options={presets.map((name) => [name, t.routing.presets[name]])} />
        </div>
        <Field label={t.routing.language}>
          {(ids) => (
            <select {...ids} value={language} onChange={(event) => setLanguage(event.target.value)}>
              {COMMON_LANGUAGES.map((code) => <option key={code} value={code}>{f.language(code)}</option>)}
            </select>
          )}
        </Field>
        {asksForDay && (
          <Field label={t.routing.day}>
            {(ids) => (
              <select {...ids} value={day} onChange={(event) => setDay(Number(event.target.value))}>
                {[0, 1, 2, 3, 4, 5, 6].map((index) => <option key={index} value={index}>{f.longWeekday(index)}</option>)}
              </select>
            )}
          </Field>
        )}
        {timed.length > 0 && (
          <Field label={t.routing.time} hint={effect("time")}>
            {(ids) => (
              <select {...ids} value={clock} onChange={(event) => setClock(event.target.value)}>
                {clockChoices(rules).map((choice) => <option key={choice}>{choice}</option>)}
              </select>
            )}
          </Field>
        )}
        {shared.length > 0 && (
          <div className="field">
            <span className="field-name">{t.routing.kinds.share}</span>
            <Button onClick={() => setPerson(person + 1)} aria-describedby={personId}>{t.routing.another}</Button>
            <p id={personId} className="hint">{effect("share")}</p>
          </div>
        )}
      </div>
      <div className="sign">
        <Junction taken={decision.ruleId ?? "default"} branches={rows.slice(0, -1)} straight={rows.at(-1)!} />
      </div>
      <div className="reason" aria-live="polite">
        <h3>{t.routing.because}</h3>
        {decision.ruleId === null && <p>{t.routing.noRule}</p>}
        <ul>
          {decision.steps.flatMap((step) =>
            step.checks.map((check, i) => (
              <li key={`${step.ruleId}-${i}`} className={check.passed ? "yes" : "no"}>
                {check.passed ? <Check aria-hidden /> : <X aria-hidden />}
                <span>
                  <strong>{describeCondition(check.condition, t, f)}</strong> {check.passed ? t.routing.matched : t.routing.notMatched}
                  <small>{describeActual(check.condition, check.actual, t, f)}</small>
                </span>
              </li>
            )),
          )}
        </ul>
      </div>
    </div>
  );
}
