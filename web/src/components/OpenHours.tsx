import { useState } from "react";
import type { TimeWindow } from "../../../shared/types.ts";
import { usePrefs } from "../prefs.tsx";
import { HERE, TimeFields } from "./RuleEditor.tsx";

/** The days and hours a link works. Travels with the form as one hidden field. */
export function OpenHours({ initial }: { initial?: TimeWindow | null }) {
  const { t } = usePrefs();
  const [limited, setLimited] = useState(Boolean(initial));
  const [hours, setHours] = useState<TimeWindow>(initial ?? { from: "09:00", to: "17:00", days: [0, 1, 2, 3, 4, 5, 6], timeZone: HERE });
  const note = hours.from === hours.to ? t.create.hoursAllDay : hours.from > hours.to ? t.create.hoursOvernight(hours.to) : null;
  return (
    <div className="option-group">
      <label className="check"><input type="checkbox" checked={limited} onChange={(event) => setLimited(event.target.checked)} />{t.create.hours}</label>
      <p className="hint">{t.create.hoursHint}</p>
      {limited && (
        <>
          <TimeFields value={hours} onChange={setHours} />
          {note && <p className="hint" role="status">{note}</p>}
          <input type="hidden" name="openHours" value={JSON.stringify(hours)} />
        </>
      )}
    </div>
  );
}
