import { useQuery } from "@tanstack/react-query";
import { api, errorText, type JsonSchema, type OpenApi } from "../api.ts";
import { CopyButton } from "../components/ui.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";

export function DevelopersPage() {
  const { t } = usePrefs();
  useTitle(t.developers.title);
  const curl = `curl -X POST ${location.origin}/api/v1/links \\
  -H "Content-Type: application/json" \\
  -d '{"destination": "https://example.com/a/long/page"}'`;
  return (
    <div className="page developers">
      <h1>{t.developers.title}</h1>
      <p className="lead">{t.developers.lead}</p>
      <section className="card">
        <h2>{t.developers.start}</h2>
        <p>{t.developers.startLead}</p>
        <div className="code"><pre dir="ltr"><code>{curl}</code></pre><CopyButton text={curl} className="icon-button" /></div>
      </section>
      <ServerStatus />
      <section>
        <h2>{t.developers.decisions}</h2>
        <dl className="decisions">{t.developers.decisionList.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
      </section>
      <Reference />
    </div>
  );
}

function ServerStatus() {
  const { t, f } = usePrefs();
  const { data } = useQuery({ queryKey: ["status"], queryFn: api.status, refetchInterval: 5_000 });
  if (!data) return null;
  const { redirects } = data;
  const state = (value: "up" | "down") => <dd className={`health ${value}`}>{value === "up" ? t.developers.up : t.developers.down}</dd>;
  return (
    <section className="card">
      <h2>{t.developers.status}</h2>
      <dl className="figures">
        <div><dt>{t.developers.mongo}</dt>{state(data.mongo)}</div>
        <div><dt>{t.developers.redis}</dt>{state(data.redis)}</div>
        {redirects.p50 !== null && (
          <>
            <div><dt>{t.developers.hitRate}</dt><dd>{f.percent(redirects.cacheHitRate!)}</dd></div>
            <div><dt>{t.developers.median}</dt><dd>{t.common.ms(f.ms(redirects.p50))}</dd></div>
            <div><dt>{t.developers.p95}</dt><dd>{t.common.ms(f.ms(redirects.p95!))}</dd></div>
          </>
        )}
      </dl>
      <p className="hint">{redirects.sample === 0 ? t.developers.noRedirects : t.developers.measured(f.number(redirects.sample))}</p>
    </section>
  );
}

type Operation = OpenApi["paths"][string][string];
const access = (operation: Operation) => {
  const kinds = operation.security.map((entry) => Object.keys(entry)[0] ?? "none");
  if (kinds.length === 0) return "public";
  if (kinds.includes("none")) return "creates";
  return kinds.includes("key") ? "workspace" : "session";
};

function Reference() {
  const { t } = usePrefs();
  const { data, error } = useQuery({ queryKey: ["openapi"], queryFn: api.openApi, staleTime: Infinity });
  if (error) return <p className="field-error">{errorText(error, t)}</p>;
  if (!data) return <div className="skeleton tall" aria-busy="true" />;
  const operations = Object.entries(data.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ path, method, operation })));
  const groups = Object.entries(Object.groupBy(operations, ({ operation }) => operation.tags[0]!));
  return (
    <section className="reference">
      <header className="page-head"><h2>{t.developers.reference}</h2><a className="button quiet" href="/api/v1/openapi.json">{t.developers.download}</a></header>
      {groups.map(([tag, items]) => (
        <section key={tag} lang="en" dir="ltr">
          <h3>{tag}</h3>
          {items!.map(({ path, method, operation }) => {
            const body = operation.requestBody?.content["application/json"]?.schema;
            const query = operation.parameters.filter((parameter) => parameter.in === "query");
            return (
              <details key={method + path} className="operation">
                <summary><b className={method}>{method.toUpperCase()}</b><code>{path}</code><span>{operation.summary}</span></summary>
                <div>
                  <p className="hint"><bdi>{t.developers.access[access(operation)]}</bdi>{operation.description && <> · <bdi>{operation.description}</bdi></>}</p>
                  {query.length > 0 && <Properties title={t.developers.query} rows={query.map(({ name, schema, required }) => [name, schema, required])} />}
                  {body?.properties && <Properties title={t.developers.body} rows={Object.entries(body.properties).map(([name, schema]) => [name, schema, body.required?.includes(name) ?? false])} />}
                </div>
              </details>
            );
          })}
        </section>
      ))}
    </section>
  );
}

function typeOf(schema: JsonSchema): string {
  if (schema.enum) return schema.enum.map((value) => `"${value}"`).join(" | ");
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  const options = schema.anyOf ?? schema.oneOf;
  if (options) return [...new Set(options.map(typeOf))].join(" | ");
  if (schema.type === "array") return `${schema.items ? typeOf(schema.items) : "any"}[]`;
  return Array.isArray(schema.type) ? schema.type.join(" | ") : (schema.type ?? "any");
}

function Properties({ title, rows }: { title: string; rows: [string, JsonSchema, boolean][] }) {
  const { t } = usePrefs();
  return (
    <table>
      <caption>{title}</caption>
      <tbody>
        {rows.map(([name, schema, required]) => (
          <tr key={name}>
            <th scope="row"><code>{name}</code>{required && <small> {t.developers.required}</small>}</th>
            <td><code>{typeOf(schema)}</code>{schema.description && <p>{schema.description}</p>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
