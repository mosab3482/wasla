import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { Download, QrCode as QrIcon, Search, Upload } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { Link, useNavigate } from "react-router";
import { LINK_STATES, type LinkDto } from "../../../shared/types.ts";
import { displayUrl } from "../../../shared/url.ts";
import { api, errorText, refreshWorkspace, useMe } from "../api.ts";
import { CreateLink } from "../components/CreateLink.tsx";
import { QrDialog } from "../components/QrCode.tsx";
import { Button, CopyButton, Empty, IconButton, useToast } from "../components/ui.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";

const START = { search: "", tag: "", state: "", sort: "newest", page: 1 };

export function LinksPage() {
  const { t, f } = usePrefs();
  const navigate = useNavigate();
  const toast = useToast();
  const { data: me } = useMe();
  const [filters, setFilters] = useState(START);
  const deferred = useDeferredValue(filters);
  const [qr, setQr] = useState<LinkDto | null>(null);
  useTitle(t.links.title);

  const hasWorkspace = Boolean(me?.id);
  const links = useQuery({ queryKey: ["links", deferred], queryFn: () => api.links(deferred), enabled: hasWorkspace, placeholderData: keepPreviousData });
  const onError = (error: Error) => toast({ text: errorText(error, t), tone: "error" });
  const sample = useMutation({ mutationFn: (add: boolean) => (add ? api.addSample() : api.removeSample()), onSuccess: () => void refreshWorkspace(), onError });

  const set = (change: Partial<typeof START>) => setFilters({ ...filters, page: 1, ...change });
  const filtered = filters.search !== "" || filters.tag !== "" || filters.state !== "";
  const empty = me !== undefined && (!hasWorkspace || (me.linkCount === 0 && !filtered));
  const pages = links.data ? Math.max(1, Math.ceil(links.data.total / links.data.pageSize)) : 1;

  return (
    <div className="page">
      <header className="page-head">
        <h1>{t.links.title}</h1>
        <div className="row">
          <Link className="button quiet" to="/app/import"><Upload aria-hidden />{t.links.importCsv}</Link>
          {!empty && <a className="button quiet" href="/api/v1/links/export.csv" download><Download aria-hidden />{t.links.exportCsv}</a>}
        </div>
      </header>

      <section className="card"><CreateLink options onCreated={(link) => void navigate(`/app/links/${link.id}`)} /></section>

      {me?.id && !me.email && me.linkCount > 0 && <p className="notice info">{t.links.guest} <Link to="/app/account">{t.links.guestCta}</Link></p>}
      {me?.hasSampleData && (
        <p className="notice sample-notice">{t.links.sampleBanner} <Button kind="quiet" busy={sample.isPending} onClick={() => sample.mutate(false)}>{t.links.sampleRemove}</Button></p>
      )}

      {empty ? (
        <Empty title={t.links.empty}>
          <p>{t.links.emptyHint}</p>
          <Button busy={sample.isPending} onClick={() => sample.mutate(true)}>{t.links.sampleAdd}</Button>
        </Empty>
      ) : (
        <>
          <div className="filters" role="search">
            <span className="search-field">
              <Search aria-hidden />
              <input type="search" dir="auto" aria-label={t.links.searchLabel} placeholder={t.links.searchPlaceholder} value={filters.search} onChange={(event) => set({ search: event.target.value })} />
            </span>
            <select aria-label={t.links.allStates} value={filters.state} onChange={(event) => set({ state: event.target.value })}>
              <option value="">{t.links.allStates}</option>
              {LINK_STATES.map((state) => <option key={state} value={state}>{t.links.states[state]}</option>)}
            </select>
            {(links.data?.tags.length ?? 0) > 0 && (
              <select aria-label={t.links.allTags} value={filters.tag} onChange={(event) => set({ tag: event.target.value })}>
                <option value="">{t.links.allTags}</option>
                {links.data!.tags.map((tag) => <option key={tag}>{tag}</option>)}
              </select>
            )}
            <select aria-label={t.links.sort} value={filters.sort} onChange={(event) => set({ sort: event.target.value })}>
              {(["newest", "clicks", "recent"] as const).map((sort) => <option key={sort} value={sort}>{t.links.sorts[sort]}</option>)}
            </select>
          </div>

          {links.isError ? (
            <Empty title={errorText(links.error, t)}><Button onClick={() => void links.refetch()}>{t.common.retry}</Button></Empty>
          ) : !links.data ? (
            <ul className="link-list" aria-busy="true" aria-label={t.common.loading}>{[1, 2, 3].map((i) => <li key={i} className="skeleton" />)}</ul>
          ) : links.data.items.length === 0 ? (
            <Empty title={t.links.none}><p>{t.links.noneHint}</p><Button onClick={() => setFilters(START)}>{t.links.clear}</Button></Empty>
          ) : (
            <ul className="link-list">{links.data.items.map((link) => <LinkRow key={link.id} link={link} onQr={() => setQr(link)} />)}</ul>
          )}

          {pages > 1 && (
            <nav className="pager" aria-label={t.links.title}>
              <Button disabled={filters.page <= 1} onClick={() => setFilters({ ...filters, page: filters.page - 1 })}>{t.links.previous}</Button>
              <span>{t.links.page(f.number(filters.page), f.number(pages))}</span>
              <Button disabled={filters.page >= pages} onClick={() => setFilters({ ...filters, page: filters.page + 1 })}>{t.links.next}</Button>
            </nav>
          )}
        </>
      )}
      <QrDialog url={qr?.shortUrl ?? "http://localhost"} slug={qr?.slug ?? ""} open={qr !== null} onClose={() => setQr(null)} />
    </div>
  );
}

function LinkRow({ link, onQr }: { link: LinkDto; onQr(): void }) {
  const { t, f } = usePrefs();
  return (
    <li className={`link-row ${link.state}`}>
      <div className="link-main">
        <Link to={`/app/links/${link.id}`} className="link-name"><bdi>{link.title || `/${link.slug}`}</bdi></Link>
        <p className="link-meta">
          {link.title && <bdi dir="ltr" className="mono">/{link.slug}</bdi>}
          <bdi dir="ltr" className="link-destination">{displayUrl(link.destination)}</bdi>
        </p>
        {(link.sample || link.tags.length > 0 || link.rules.length > 0) && (
          <ul className="tags">
            {link.sample && <li className="tag sample">{t.links.sample}</li>}
            {link.rules.length > 0 && <li className="tag">{t.links.rules(link.rules.length, f.number(link.rules.length))}</li>}
            {link.tags.map((tag) => <li key={tag} className="tag" dir="auto">{tag}</li>)}
          </ul>
        )}
      </div>
      <StateMark link={link} />
      <p className="link-clicks"><strong>{f.number(link.clicks)}</strong> <span>{link.lastClickAt ? f.ago(link.lastClickAt) : t.common.never}</span></p>
      <div className="link-actions">
        <CopyButton text={link.shortUrl} label={`${t.common.copy} /${link.slug}`} className="icon-button" />
        <IconButton label={`${t.links.qr} /${link.slug}`} onClick={onQr}><QrIcon aria-hidden /></IconButton>
      </div>
    </li>
  );
}

export function StateMark({ link }: { link: LinkDto }) {
  const { t } = usePrefs();
  return <span className={`state ${link.state}`}>{t.links.states[link.state]}</span>;
}
