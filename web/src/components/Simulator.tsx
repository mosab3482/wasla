import { Check, X } from "lucide-react";
import { useState } from "react";
import { resolveRoute } from "../../../shared/routing.ts";
import type { Device, OperatingSystem, Rule, Visitor } from "../../../shared/types.ts";
import { displayUrl } from "../../../shared/url.ts";
import { describeActual, describeCondition } from "../describe.ts";
import { usePrefs } from "../prefs.tsx";
import { Junction } from "./Junction.tsx";
import { Button, Field, Segmented } from "./ui.tsx";

type Preset = "iphone" | "android" | "ipad" | "windows" | "mac" | "linux";
const PRESETS: Record<Preset, [Device, OperatingSystem]> = {
  iphone: ["mobile", "ios"], android: ["mobile", "android"], ipad: ["tablet", "ios"],
  windows: ["desktop", "windows"], mac: ["desktop", "macos"], linux: ["desktop", "linux"],
};
export const COMMON_LANGUAGES = ["ar", "en", "fr", "ur", "tr", "es", "de", "hi", "id", "zh"];

const localInput = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** Shows where a visitor would end up, using the function the server uses. */
export function Simulator({ destination, rules, presets = Object.keys(PRESETS) as Preset[] }: { destination: string; rules: Rule[]; presets?: Preset[] }) {
  const { t, f, lang } = usePrefs();
  const [preset, setPreset] = useState<Preset>("iphone");
  const [language, setLanguage] = useState<string>(lang);
  const [when, setWhen] = useState(() => localInput(new Date()));
  const [person, setPerson] = useState(1);

  const [device, os] = PRESETS[preset];
  const visitor: Visitor = { id: `simulated-${person}`, device, os, language };
  const now = new Date(when);
  const decision = resolveRoute({ destination, rules }, visitor, Number.isNaN(now.getTime()) ? new Date() : now);
  const uses = (kind: string) => rules.some((rule) => rule.when.some((condition) => condition.kind === kind));
  const place = (url: string) => <bdi dir="ltr">{displayUrl(url) || "…"}</bdi>;

  return (
    <div className="simulator">
      <div className="simulator-controls">
        <Segmented label={t.routing.visitor} value={preset} onChange={setPreset} options={presets.map((name) => [name, t.routing.presets[name]])} />
        <Field label={t.routing.language}>
          {(ids) => (
            <select {...ids} value={language} onChange={(event) => setLanguage(event.target.value)}>
              {COMMON_LANGUAGES.map((code) => <option key={code} value={code}>{f.language(code)}</option>)}
            </select>
          )}
        </Field>
        <Field label={t.routing.time}>
          {(ids) => <input {...ids} type="datetime-local" value={when} onChange={(event) => setWhen(event.target.value)} />}
        </Field>
        {uses("share") && <Button onClick={() => setPerson(person + 1)} title={t.routing.anotherHint}>{t.routing.another}</Button>}
      </div>
      <div className="sign">
        <Junction
          taken={decision.ruleId ?? "default"}
          branches={rules.map((rule, i) => ({
            id: rule.id,
            via: rule.label || rule.when.map((condition) => describeCondition(condition, t, f)).join(" + ") || t.routing.untitled(f.number(i + 1)),
            place: place(rule.to),
          }))}
          straight={{ id: "default", via: t.routing.default, place: place(destination) }}
        />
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
