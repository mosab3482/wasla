import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { MAX_CONDITIONS, MAX_RULES } from "../../../shared/routing.ts";
import { DEVICES, SYSTEMS, type Condition, type ConditionKind, type Rule, type TimeWindow } from "../../../shared/types.ts";
import { usePrefs } from "../prefs.tsx";
import { COMMON_LANGUAGES } from "./Simulator.tsx";
import { Button, Chips, Field, IconButton } from "./ui.tsx";

const KINDS: ConditionKind[] = ["os", "device", "language", "time", "share"];
export const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const ZONES = Intl.supportedValuesOf("timeZone");

function blank(kind: ConditionKind): Condition {
  switch (kind) {
    case "os": return { kind, in: ["ios"] };
    case "device": return { kind, in: ["mobile"] };
    case "language": return { kind, in: ["ar"] };
    case "time": return { kind, from: "09:00", to: "17:00", days: [0, 1, 2, 3, 4], timeZone: HERE };
    case "share": return { kind, percent: 50 };
  }
}

const newRule = (): Rule => ({ id: crypto.getRandomValues(new Uint32Array(2)).reduce((id, n) => id + n.toString(36), ""), label: "", when: [blank("os")], to: "" });

export function RuleEditor({ rules, onChange, errorAt }: { rules: Rule[]; onChange(rules: Rule[]): void; errorAt(field: string): string | undefined }) {
  const { t, f } = usePrefs();
  const r = t.routing;
  const replace = (index: number, rule: Rule) => onChange(rules.with(index, rule));
  const move = (index: number, by: number) => {
    const next = rules.toSpliced(index, 1);
    next.splice(index + by, 0, rules[index]!);
    onChange(next);
  };
  return (
    <div className="rules">
      {rules.length === 0 && <p className="hint">{r.empty}</p>}
      <ol>
        {rules.map((rule, i) => (
          <li key={rule.id} className="rule">
            <header>
              <h3>{rule.label || r.untitled(f.number(i + 1))}</h3>
              <IconButton label={r.up} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp aria-hidden /></IconButton>
              <IconButton label={r.down} disabled={i === rules.length - 1} onClick={() => move(i, 1)}><ArrowDown aria-hidden /></IconButton>
              <IconButton label={r.removeRule} onClick={() => onChange(rules.toSpliced(i, 1))}><Trash2 aria-hidden /></IconButton>
            </header>
            <ul className="conditions">
              {rule.when.map((condition, c) => (
                <li key={c}>
                  <div className="condition-head">
                    <span className="hint">{c === 0 ? r.when : r.and}</span>
                    <select aria-label={r.when} value={condition.kind} onChange={(event) => replace(i, { ...rule, when: rule.when.with(c, blank(event.target.value as ConditionKind)) })}>
                      {KINDS.map((kind) => <option key={kind} value={kind}>{r.kinds[kind]}</option>)}
                    </select>
                    {rule.when.length > 1 && (
                      <IconButton label={r.removeCondition} onClick={() => replace(i, { ...rule, when: rule.when.toSpliced(c, 1) })}><X aria-hidden /></IconButton>
                    )}
                  </div>
                  <ConditionFields condition={condition} onChange={(next) => replace(i, { ...rule, when: rule.when.with(c, next) })} />
                </li>
              ))}
            </ul>
            {rule.when.length < MAX_CONDITIONS && (
              <Button kind="quiet" onClick={() => replace(i, { ...rule, when: [...rule.when, blank(KINDS.find((kind) => !rule.when.some((w) => w.kind === kind)) ?? "os")] })}>
                <Plus aria-hidden />{r.addCondition}
              </Button>
            )}
            <div className="fields two">
              <Field label={r.to} error={errorAt(`rules.${i}.to`)}>
                {(ids) => <input {...ids} type="text" inputMode="url" dir="ltr" placeholder="example.com/page" value={rule.to} onChange={(event) => replace(i, { ...rule, to: event.target.value })} />}
              </Field>
              <Field label={r.label} optional>
                {(ids) => <input {...ids} type="text" dir="auto" maxLength={60} value={rule.label} onChange={(event) => replace(i, { ...rule, label: event.target.value })} />}
              </Field>
            </div>
          </li>
        ))}
      </ol>
      {rules.length < MAX_RULES && <Button onClick={() => onChange([...rules, newRule()])}><Plus aria-hidden />{r.add}</Button>}
    </div>
  );
}

export function TimeFields({ value, onChange }: { value: TimeWindow; onChange(value: TimeWindow): void }) {
  const { t, f } = usePrefs();
  const r = t.routing;
  return (
    <div className="time-fields">
      <Field label={r.from}>{(ids) => <input {...ids} type="time" required value={value.from} onChange={(event) => event.target.value && onChange({ ...value, from: event.target.value })} />}</Field>
      <Field label={r.until}>{(ids) => <input {...ids} type="time" required value={value.to} onChange={(event) => event.target.value && onChange({ ...value, to: event.target.value })} />}</Field>
      <Field label={r.timeZone}>
        {(ids) => (
          <select {...ids} value={value.timeZone} onChange={(event) => onChange({ ...value, timeZone: event.target.value })}>
            {[...new Set([HERE, value.timeZone, ...ZONES])].map((zone) => <option key={zone}>{zone}</option>)}
          </select>
        )}
      </Field>
      <Chips label={r.days} values={value.days} options={[0, 1, 2, 3, 4, 5, 6].map((day) => [day, f.weekday(day)])}
        onChange={(days) => days.length > 0 && onChange({ ...value, days })} />
    </div>
  );
}

function ConditionFields({ condition, onChange }: { condition: Condition; onChange(condition: Condition): void }) {
  const { t, f } = usePrefs();
  const r = t.routing;
  /** A condition without a choice would match nobody, so the last one stays. */
  const keepOne = <T,>(values: T[], apply: (values: T[]) => Condition) => values.length > 0 && onChange(apply(values));
  switch (condition.kind) {
    case "device":
      return <Chips label={r.kinds.device} values={condition.in} options={DEVICES.map((d) => [d, r.devices[d]])} onChange={(v) => keepOne(v, (list) => ({ kind: "device", in: list }))} />;
    case "os":
      return <Chips label={r.kinds.os} values={condition.in} options={SYSTEMS.map((s) => [s, r.systems[s]])} onChange={(v) => keepOne(v, (list) => ({ kind: "os", in: list }))} />;
    case "language":
      return (
        <Chips label={r.kinds.language} values={condition.in} onChange={(v) => keepOne(v, (list) => ({ kind: "language", in: list }))}
          options={[...new Set([...COMMON_LANGUAGES, ...condition.in])].map((code) => [code, f.language(code) ?? code])} />
      );
    case "time":
      return <TimeFields value={condition} onChange={(window) => onChange({ ...window, kind: "time" })} />;
    case "share":
      return (
        <Field label={`${r.percent}: ${f.number(condition.percent)}%`} hint={r.shareHint}>
          {(ids) => <input {...ids} type="range" min={1} max={99} value={condition.percent} onChange={(event) => onChange({ kind: "share", percent: event.target.valueAsNumber })} />}
        </Field>
      );
  }
}
