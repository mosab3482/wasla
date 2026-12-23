import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { ExternalLink, Pause, Play, QrCode as QrIcon, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { RANGES, type LinkDto, type Range, type Rule } from "../../../shared/types.ts";
import { displayUrl } from "../../../shared/url.ts";
import { api, errorField, errorText, queryClient, refreshWorkspace, RequestError } from "../api.ts";
import { Bars, Columns, Week } from "../components/charts.tsx";
import { LimitFields, readLimits } from "../components/CreateLink.tsx";
import { OpenHours } from "../components/OpenHours.tsx";
import { LiveFeed } from "../components/LiveFeed.tsx";
import { QrDialog } from "../components/QrCode.tsx";
import { HERE, RuleEditor } from "../components/RuleEditor.tsx";
import { Simulator } from "../components/Simulator.tsx";
import { Button, CopyButton, Empty, Field, Segmented, useToast } from "../components/ui.tsx";
import { XRay } from "../components/XRay.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";
import { StateMark } from "./Links.tsx";

const TABS = ["overview", "routing", "xray", "settings"] as const;
type Tab = (typeof TABS)[number];

export function LinkPage() {
  const { t } = usePrefs();
  const { id = "" } = useParams();
  const link = useQuery({ queryKey: ["link", id], queryFn: () => api.link(id) });
  useTitle(link.data ? link.data.title || `/${link.data.slug}` : t.links.title);

  if (link.isError) {
    const missing = link.error instanceof RequestError && link.error.status >= 400 && link.error.status < 500;
    return (
      <div className="page">
        <Empty title={missing ? t.link.notFound : errorText(link.error, t)}>
          {missing ? <><p>{t.link.notFoundHint}</p><Link className="button plain" to="/app">{t.nav.links}</Link></> : <Button onClick={() => void link.refetch()}>{t.common.retry}</Button>}
        </Empty>
      </div>
    );
  }
  if (!link.data) return <div className="page" aria-busy="true"><div className="skeleton tall" /></div>;
  return <LinkView link={link.data} />;
}

function LinkView({ link }: { link: LinkDto }) {
  const { t, f } = usePrefs();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((name) => name === params.get("tab")) ?? "overview";
  const [qr, setQr] = useState(false);
  const onError = (error: Error) => toast({ text: errorText(error, t), tone: "error" });
  const stored = (saved: LinkDto) => {
    queryClient.setQueryData(["link", saved.id], saved);
    void refreshWorkspace();
  };

  const pause = useMutation({ mutationFn: () => api.updateLink(link.id, { paused: !link.paused }), onSuccess: stored, onError });
  const remove = useMutation({
    mutationFn: () => api.deleteLink(link.id),
    onSuccess: () => {
      void navigate("/app");
      void queryClient.invalidateQueries({ queryKey: ["links"] });
      void queryClient.invalidateQueries({ queryKey: ["me"] });
      toast({ text: t.links.deleted, action: { label: t.common.undo, run: () => void api.restoreLink(link.id).then(stored, onError) } });
    },
    onError,
  });

  return (
    <div className="page link-page">
      <header className="link-head sign">
        <div>
          <h1 dir="auto">{link.title || `/${link.slug}`}</h1>
          <p className="link-url">
            <bdi dir="ltr" className="mono">{decodeURI(link.shortUrl).replace(/^https?:\/\//, "")}</bdi>
            <CopyButton text={link.shortUrl} className="icon-button" />
            <StateMark link={link} />
            {link.sample && <span className="tag sample">{t.links.sample}</span>}
          </p>
          <p className="hint">{t.link.leadsTo} <bdi dir="ltr">{displayUrl(link.destination)}</bdi></p>
        </div>
        <div className="row">
          <a className="button plain" href={link.shortUrl} target="_blank" rel="noreferrer"><ExternalLink aria-hidden />{t.links.open}</a>
          <Button onClick={() => setQr(true)}><QrIcon aria-hidden />{t.links.qr}</Button>
          <Button busy={pause.isPending} onClick={() => pause.mutate()}>{link.paused ? <Play aria-hidden /> : <Pause aria-hidden />}{link.paused ? t.link.resume : t.link.pause}</Button>
          <Button kind="danger" busy={remove.isPending} onClick={() => remove.mutate()}><Trash2 aria-hidden />{t.link.delete}</Button>
        </div>
      </header>

      <nav className="tabs" aria-label={link.title || link.slug}>
        {TABS.map((name) => (
          <button key={name} type="button" aria-current={name === tab ? "page" : undefined} onClick={() => setParams(name === "overview" ? {} : { tab: name }, { replace: true })}>{t.link.tabs[name]}</button>
        ))}
      </nav>

      {tab === "overview" && <Overview link={link} />}
      {tab === "routing" && <Routing key={link.updatedAt} link={link} onSaved={stored} />}
      {tab === "xray" && <section className="card"><XRay run={(scenario) => api.trace(link.id, scenario)} /></section>}
      {tab === "settings" && <Settings key={link.updatedAt} link={link} onSaved={stored} />}
      <p className="hint created">{t.link.created} {f.date(link.createdAt)}</p>
      <QrDialog url={link.shortUrl} slug={link.slug} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

function Overview({ link }: { link: LinkDto }) {
  const { t, f } = usePrefs();
  const [range, setRange] = useState<Range>("7d");
  const query = useQuery({ queryKey: ["stats", link.id, range], queryFn: () => api.stats(link.id, range, HERE), placeholderData: keepPreviousData });
  const stats = query.data;

  const change = !stats ? "" : stats.previousClicks === 0 ? t.link.fresh
    : stats.clicks === stats.previousClicks ? t.link.noChange
    : t.link.change(f.change(stats.clicks / stats.previousClicks - 1));
  const ruleName = (id: string) => {
    if (!id) return t.link.defaultRule;
    const index = link.rules.findIndex((rule) => rule.id === id);
    return index < 0 ? t.link.deletedRule : link.rules[index]!.label || t.routing.untitled(f.number(index + 1));
  };

  return (
    <>
      <div className="overview-bar">
        <Segmented label={t.link.range} value={range} onChange={setRange} options={RANGES.map((name) => [name, t.link.ranges[name]])} />
      </div>
      {query.isError ? (
        <Empty title={errorText(query.error, t)}><Button onClick={() => void query.refetch()}>{t.common.retry}</Button></Empty>
      ) : !stats ? (
        <div className="skeleton tall" aria-busy="true" />
      ) : (
        <div className="overview">
          <section className="card main-chart">
            <dl className="figures">
              <div><dt>{t.link.clicks}</dt><dd>{f.number(stats.clicks)}</dd><dd className="hint">{change}</dd></div>
              <div><dt>{t.link.visitors}</dt><dd>{f.number(stats.visitors)}</dd><dd className="hint">{t.link.visitorsHint}</dd></div>
              <div><dt>{t.link.bots}</dt><dd>{f.number(stats.bots)}</dd></div>
            </dl>
            <h2>{t.link.overTime}</h2>
            <Columns data={stats.series} label={t.link.overTime} />
            <details>
              <summary>{t.common.table}</summary>
              <table><tbody>{stats.series.map((point) => <tr key={point.at}><th scope="row">{f.bucket(point.at)}</th><td>{f.number(point.clicks)}</td></tr>)}</tbody></table>
            </details>
          </section>
          <section className="card"><LiveFeed linkId={link.id} empty={link.clicks > 0 ? t.link.waiting : t.home.waiting} /></section>
          {stats.clicks === 0 ? <section className="card"><p className="hint">{t.link.noClicks}</p></section> : (
            <>
              <section className="card wide breakdowns">
                {link.rules.length > 0 && <Bars title={t.link.rules} rows={stats.rules} name={ruleName} />}
                <Bars title={t.link.referrers} rows={stats.referrers} name={(key) => key || t.link.direct} />
                <Bars title={t.link.systems} rows={stats.systems} name={(key) => t.routing.systems[key as keyof typeof t.routing.systems]} />
                <Bars title={t.link.devices} rows={stats.devices} name={(key) => t.routing.devices[key as keyof typeof t.routing.devices]} />
                <Bars title={t.link.browsers} rows={stats.browsers} name={(key) => (key === "Other" ? t.link.unknown : key)} />
                <Bars title={t.link.languages} rows={stats.languages} name={(key) => f.language(key) ?? t.link.unknown} />
              </section>
              <section className="card wide"><Week week={stats.week} timeZone={stats.timeZone} /></section>
            </>
          )}
        </div>
      )}
    </>
  );
}

function Routing({ link, onSaved }: { link: LinkDto; onSaved(link: LinkDto): void }) {
  const { t } = usePrefs();
  const toast = useToast();
  const [rules, setRules] = useState<Rule[]>(link.rules);
  const save = useMutation({
    mutationFn: () => api.updateLink(link.id, { rules }),
    onSuccess: (saved) => {
      onSaved(saved);
      toast({ text: t.link.saved });
    },
  });
  const changed = JSON.stringify(rules) !== JSON.stringify(link.rules);
  const field = errorField(save.error);
  const inRule = /^rules\.\d+\.to$/.test(field ?? "");
  return (
    <div className="routing">
      <section className="card">
        <h2>{t.routing.title}</h2>
        <p className="hint">{t.routing.lead}</p>
        <RuleEditor rules={rules} onChange={setRules} errorAt={(name) => (save.isError && field === name ? errorText(save.error, t) : undefined)} />
        {save.isError && !inRule && <p className="field-error" role="alert">{errorText(save.error, t)}</p>}
        {changed && (
          <div className="save-bar">
            <span>{t.routing.unsaved}</span>
            <Button kind="quiet" onClick={() => { setRules(link.rules); save.reset(); }}>{t.routing.discard}</Button>
            <Button kind="primary" busy={save.isPending} onClick={() => save.mutate()}>{save.isPending ? t.common.saving : t.routing.save}</Button>
          </div>
        )}
      </section>
      <section className="card">
        <h2>{t.routing.simulator}</h2>
        <Simulator destination={link.destination} rules={rules} />
      </section>
    </div>
  );
}

function Settings({ link, onSaved }: { link: LinkDto; onSaved(link: LinkDto): void }) {
  const { t } = usePrefs();
  const toast = useToast();
  const [removePassword, setRemovePassword] = useState(false);
  const save = useMutation({ mutationFn: (input: Parameters<typeof api.updateLink>[1]) => api.updateLink(link.id, input) });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const { expiresAt, ...limits } = readLimits(data);
    const password = String(data.get("password") ?? "");
    // The field has minute precision. An unchanged date is not sent, so an expired link can still be edited.
    const sameExpiry = (expiresAt?.slice(0, 16) ?? null) === (link.expiresAt?.slice(0, 16) ?? null);
    save.mutate(
      {
        destination: String(data.get("destination")), ...limits, ...(!sameExpiry && { expiresAt }),
        ...(removePassword ? { password: null } : password ? { password } : {}),
      },
      { onSuccess: (saved) => { onSaved(saved); toast({ text: t.link.saved }); } },
    );
  };
  const field = errorField(save.error);
  const errorAt = (name: string) => (save.isError && field === name ? errorText(save.error, t) : undefined);
  const placed = ["destination", "expiresAt", "maxClicks", "password"].includes(field ?? "");
  return (
    <form className="card settings" onSubmit={submit} noValidate>
      <Field label={t.link.leadsTo} error={errorAt("destination")}>{(ids) => <input {...ids} name="destination" type="text" inputMode="url" dir="ltr" defaultValue={link.destination} />}</Field>
      <div className="fields two">
        <LimitFields link={link} errorAt={errorAt} />
        <Field label={link.hasPassword ? t.link.passwordChange : t.create.password} hint={link.hasPassword ? t.link.passwordKeep : undefined} error={errorAt("password")}>
          {(ids) => <input {...ids} name="password" type="password" autoComplete="new-password" disabled={removePassword} />}
        </Field>
        {link.hasPassword && <label className="check"><input type="checkbox" checked={removePassword} onChange={(event) => setRemovePassword(event.target.checked)} />{t.link.passwordRemove}</label>}
      </div>
      <OpenHours initial={link.openHours} />
      {save.isError && !placed && <p className="field-error" role="alert">{errorText(save.error, t)}</p>}
      <Button kind="primary" type="submit" busy={save.isPending}>{save.isPending ? t.common.saving : t.common.save}</Button>
    </form>
  );
}
