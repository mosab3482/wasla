import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { parseCsv } from "../../../shared/csv.ts";
import { api, errorText, refreshWorkspace } from "../api.ts";
import { Button, Field } from "../components/ui.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";

const MAX = 200;
const NAMES = {
  destination: ["destination", "url", "long_url", "link", "الوجهة", "الرابط"],
  slug: ["alias", "slug", "الاسم"],
  title: ["title", "name", "العنوان"],
  tags: ["tags", "tag", "الوسوم"],
};
const EXAMPLE = `destination,alias,title,tags
https://example.com/summer,,Summer offers,campaign
https://example.com/jobs,,Open positions,"hiring, team"
not-a-link,,This row will fail,
`;

interface Row {
  destination: string;
  slug?: string;
  title?: string;
  tags?: string[];
}

/** Null when there is no destination column. */
function readRows(text: string): Row[] | null {
  const [header = [], ...lines] = parseCsv(text);
  const column = (names: string[]) => header.findIndex((cell) => names.includes(cell.trim().toLowerCase()));
  const at = { destination: column(NAMES.destination), slug: column(NAMES.slug), title: column(NAMES.title), tags: column(NAMES.tags) };
  if (at.destination < 0) return null;
  return lines.map((line) => {
    const slug = line[at.slug]?.trim();
    const title = line[at.title]?.trim();
    const tags = line[at.tags]?.split(/[,،;]/).map((tag) => tag.trim()).filter(Boolean);
    return { destination: line[at.destination] ?? "", ...(slug && { slug }), ...(title && { title }), ...(tags?.length && { tags }) };
  });
}

export function ImportPage() {
  const { t, f } = usePrefs();
  const [text, setText] = useState("");
  useTitle(t.import.title);
  const all = text.trim() ? readRows(text) : [];
  const rows = all?.slice(0, MAX) ?? [];
  const run = useMutation({ mutationFn: api.importLinks, onSuccess: () => void refreshWorkspace() });
  const failed = new Map(run.data?.failed.map(({ row, code }) => [row - 1, code]));
  const change = (value: string) => {
    setText(value);
    run.reset();
  };

  return (
    <div className="page import">
      <h1>{t.import.title}</h1>
      <p className="lead">{t.import.lead}</p>
      <section className="card">
        <div className="row">
          <label className="button plain file">
            {t.import.choose}
            <input type="file" accept=".csv,text/csv,text/plain" className="visually-hidden" onChange={(event) => {
              void event.target.files?.[0]?.text().then(change);
              event.target.value = "";
            }} />
          </label>
          <Button kind="quiet" onClick={() => change(EXAMPLE)}>{t.import.example}</Button>
        </div>
        <Field label={`${t.import.or}`} error={all === null ? t.import.noColumn : undefined}>
          {(ids) => <textarea {...ids} dir="ltr" rows={7} spellCheck={false} value={text} onChange={(event) => change(event.target.value)} />}
        </Field>
        {(all?.length ?? 0) > MAX && <p className="notice">{t.import.tooMany}</p>}
      </section>
      {rows.length > 0 && (
        <section className="card">
          <h2>{t.import.preview}</h2>
          <div className="table-scroll">
            <table>
              <thead><tr><th scope="col">{t.import.row}</th><th scope="col">{t.import.destination}</th><th scope="col">{t.import.alias}</th><th scope="col">{t.create.title}</th></tr></thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i} className={failed.has(i) ? "failed" : ""}>
                    <td>{f.number(i + 1)}</td>
                    <td><bdi dir="ltr">{row.destination}</bdi>{failed.has(i) && <p className="field-error">{t.errors[failed.get(i)!] ?? t.errors.fallback}</p>}</td>
                    <td><bdi>{row.slug}</bdi></td>
                    <td dir="auto">{row.title}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {run.isError && <p className="field-error" role="alert">{errorText(run.error, t)}</p>}
          {run.data ? (
            <p role="status" className="row"><strong>{t.import.done(f.number(run.data.created.length), f.number(run.data.failed.length))}</strong><Link className="button primary" to="/app">{t.import.view}</Link></p>
          ) : (
            <Button kind="primary" busy={run.isPending} onClick={() => run.mutate(rows)}>{t.import.submit(t.common.links(rows.length, f.number(rows.length)))}</Button>
          )}
        </section>
      )}
    </div>
  );
}
