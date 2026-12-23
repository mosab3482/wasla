import { useMutation } from "@tanstack/react-query";
import { ExternalLink, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import type { LinkDto, Rule } from "../../../shared/types.ts";
import { api, errorText, refreshWorkspace } from "../api.ts";
import { Board } from "../components/Board.tsx";
import { CreateLink } from "../components/CreateLink.tsx";
import { Junction } from "../components/Junction.tsx";
import { LiveFeed } from "../components/LiveFeed.tsx";
import { isLocal, QrCode } from "../components/QrCode.tsx";
import { RoadSign, SIGNS } from "../components/RoadSign.tsx";
import { Simulator } from "../components/Simulator.tsx";
import { Button, CopyButton, useToast } from "../components/ui.tsx";
import { XRay } from "../components/XRay.tsx";
import { usePrefs, useTitle } from "../prefs.tsx";
import { CLICK_RECORD, type ClickField } from "../record.ts";

const SOURCE = "https://github.com/mosab3482/wasla";

export function HomePage() {
  const { t } = usePrefs();
  const [link, setLink] = useState<LinkDto | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLDivElement>(null);
  useTitle(t.home.title);

  const show = (created: LinkDto) => {
    setLink(created);
    requestAnimationFrame(() => result.current?.focus());
  };

  return (
    <div className="home">
      <section className="hero sign">
        <div className="hero-main">
          <h1>{t.home.title}</h1>
          <p>{t.home.lead}</p>
          {link ? (
            <Result link={link} ref={result} onAnother={() => { setLink(null); requestAnimationFrame(() => input.current?.focus()); }} />
          ) : (
            <CreateLink onCreated={show} inputRef={input} />
          )}
        </div>
        {link ? <Arrivals link={link} /> : <HeroJunction />}
      </section>

      <div className="journey">
        <span className="journey-road" aria-hidden><i /></span>
        <Stop title={t.home.xrayTitle} lead={t.home.xrayLead}><XRay run={api.showcaseTrace} whenVisible /></Stop>
        <Stop title={t.home.routeTitle} lead={t.home.routeLead}><RoutingExample /></Stop>
        <LiveStop />
        <ControlsStop />
        <RecordStop />
      </div>

      <Destinations />
      <footer className="footer"><p>{t.home.footer}</p></footer>
    </div>
  );
}

/** Three visitors take turns on the same sign. */
function HeroJunction() {
  const { t } = usePrefs();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setTurn((value) => (value + 1) % 3), 2_600);
    return () => clearInterval(timer);
  }, []);
  const branch = (i: number) => ({ id: String(i), via: t.home.heroVisitors[i], place: t.home.heroPlaces[i] });
  return <Junction className="hero-junction" branches={[branch(0), branch(1)]} straight={branch(2)} taken={String(turn)} />;
}

function Result({ link, onAnother, ref }: { link: LinkDto; onAnother(): void; ref: React.Ref<HTMLDivElement> }) {
  const { t } = usePrefs();
  return (
    <div className="result" ref={ref} tabIndex={-1} aria-label={t.create.created}>
      <a href={link.shortUrl} target="_blank" rel="noreferrer" className="result-url" title={t.common.newTab}>
        <bdi dir="ltr">{decodeURI(link.shortUrl).replace(/^https?:\/\//, "")}</bdi>
      </a>
      <div className="row">
        <CopyButton text={link.shortUrl} className="button primary" />
        <Link className="button on-sign" to={`/app/links/${link.id}`}>{t.home.manage}</Link>
        <button type="button" className="button on-sign bare" onClick={onAnother}>{t.home.another}</button>
      </div>
    </div>
  );
}

function Arrivals({ link }: { link: LinkDto }) {
  const { t } = usePrefs();
  return (
    <div className="arrivals">
      <QrCode text={link.shortUrl} label={t.qr.title} />
      <p>{isLocal(link.shortUrl) ? t.home.localOnly : t.home.scan}</p>
      <LiveFeed linkId={link.id} empty={t.home.waiting} limit={3} />
    </div>
  );
}

const EXAMPLE: { destination: string; rules: Rule[] } = {
  destination: "https://example.com/menu",
  rules: [
    { id: "ios", label: "", when: [{ kind: "os", in: ["ios"] }], to: "https://example.com/app-store" },
    { id: "arabic", label: "", when: [{ kind: "language", in: ["ar"] }, { kind: "device", in: ["desktop"] }], to: "https://example.com/ar/menu" },
    { id: "late", label: "", when: [{ kind: "time", from: "22:00", to: "07:00", days: [0, 1, 2, 3, 4, 5, 6], timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }], to: "https://example.com/closed-now" },
    { id: "test", label: "", when: [{ kind: "share", percent: 50 }], to: "https://example.com/new-menu" },
  ],
};
const RoutingExample = () => <Simulator {...EXAMPLE} presets={["iphone", "android", "windows"]} />;

/** A section of the page as an exit from the road that runs down its side. */
function Stop({ title, lead, action, children }: { title: string; lead?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="leg">
      <span className="turnoff" aria-hidden><i className="turnoff-arm" /><i className="turnoff-arrow" /></span>
      <header><h2>{title}</h2>{lead && <p>{lead}</p>}{action}</header>
      {children}
    </section>
  );
}

function LiveStop() {
  const { t } = usePrefs();
  const create = useMutation({
    mutationFn: () => api.createLink({ destination: SOURCE, title: "Wasla" }),
    onSuccess: () => void refreshWorkspace(),
  });
  const link = create.data;
  const action = link ? (
    <div className="live-link">
      <QrCode text={link.shortUrl} label={t.qr.title} />
      <div>
        {isLocal(link.shortUrl) && <p>{t.home.localOnly}</p>}
        <div className="row">
          <a className="button primary" href={link.shortUrl} target="_blank" rel="noreferrer">{t.links.open}<ExternalLink aria-hidden /></a>
          <CopyButton text={link.shortUrl} />
        </div>
      </div>
    </div>
  ) : (
    <>
      <Button kind="primary" busy={create.isPending} onClick={() => create.mutate()}>{t.home.liveCta}</Button>
      {create.isError && <p className="field-error" role="alert">{errorText(create.error, t)}</p>}
    </>
  );
  return <Stop title={t.home.liveTitle} lead={t.home.liveLead} action={action}><Board linkId={link?.id} /></Stop>;
}

function ControlsStop() {
  const { t } = usePrefs();
  const [active, setActive] = useState(2);
  return (
    <Stop title={t.home.controlTitle}>
      <div className="controls">
        <ul>
          {t.home.controls.map(([name, text], i) => (
            <li key={SIGNS[i]}>
              <button type="button" aria-pressed={i === active} onClick={() => setActive(i)} onFocus={() => setActive(i)}
                onPointerEnter={(event) => event.pointerType === "mouse" && setActive(i)}>
                <strong>{name}</strong><span>{text}</span>
              </button>
            </li>
          ))}
        </ul>
        <RoadSign kind={SIGNS[active]!} />
      </div>
    </Stop>
  );
}

function RecordStop() {
  const { t } = usePrefs();
  return (
    <Stop title={t.home.recordTitle} lead={t.home.recordLead}>
      <div className="record">
        <dl>
          {(Object.keys(CLICK_RECORD) as ClickField[]).map((field) => (
            <div key={field}>
              <dt dir="ltr"><code>{field}: <b>{CLICK_RECORD[field]}</b></code></dt>
              <dd>{t.home.record[field]}</dd>
            </div>
          ))}
        </dl>
        <div className="never">
          <h3>{t.home.neverTitle}</h3>
          <ul>{t.home.never.map((item) => <li key={item}><X aria-hidden />{item}</li>)}</ul>
        </div>
      </div>
    </Stop>
  );
}

/** The road ends at the kind of sign it started from, and this one is made of links. */
function Destinations() {
  const { t } = usePrefs();
  const navigate = useNavigate();
  const toast = useToast();
  const add = useMutation({
    mutationFn: api.addSample,
    onSuccess: async () => {
      await refreshWorkspace();
      void navigate("/app");
    },
    onError: (error) => toast({ text: errorText(error, t), tone: "error" }),
  });
  const { sample, api: docs, source, links } = t.home.next;
  return (
    <section className="destinations sign">
      <h2>{t.home.nextTitle}</h2>
      <Junction
        className="hero-junction"
        taken={null}
        branches={[
          { id: "sample", via: sample[0], place: <button type="button" disabled={add.isPending} onClick={() => add.mutate()}>{sample[1]}</button> },
          { id: "api", via: docs[0], place: <Link to="/developers">{docs[1]}</Link> },
          { id: "source", via: source[0], place: <a href={SOURCE}>{source[1]}</a> },
        ]}
        straight={{ id: "links", via: links[0], place: <Link to="/app">{links[1]}</Link> }}
      />
    </section>
  );
}
