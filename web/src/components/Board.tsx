import { displayUrl } from "../../../shared/url.ts";
import { useLiveClicks } from "../live.tsx";
import { usePrefs } from "../prefs.tsx";
import { DEVICE_ICONS } from "./LiveFeed.tsx";

/** An arrivals board. It shows labelled examples until there is a link to listen to. */
export function Board({ linkId }: { linkId: string | undefined }) {
  const { t, f } = usePrefs();
  const { clicks, connected } = useLiveClicks(linkId);
  const b = t.home.board;
  const rows = linkId
    ? clicks.slice(0, 5).map((click) => ({
        key: `${click.at}${click.browser}`, device: click.device, time: f.time(click.at),
        visitor: [t.routing.systems[click.os], f.language(click.language)].filter(Boolean).join(t.routing.list),
        from: click.referrer ?? t.link.direct, to: displayUrl(click.to),
      }))
    : b.examples.map((example) => ({ key: example.time, ...example }));
  return (
    <div className="board" role="region" aria-label={t.home.liveTitle}>
      <p className={`board-state ${linkId && connected ? "on" : ""}`}>{!linkId ? b.example : connected ? t.link.live : t.link.liveOff}</p>
      <table>
        <thead><tr><th scope="col">{b.time}</th><th scope="col">{b.visitor}</th><th scope="col">{b.from}</th><th scope="col">{b.to}</th></tr></thead>
        <tbody aria-live="polite">
          {rows.length === 0 && <tr className="waiting"><td colSpan={4}>{t.home.liveNone}</td></tr>}
          {rows.map((row) => {
            const Icon = DEVICE_ICONS[row.device];
            return (
              <tr key={row.key}>
                <td className="mono"><time>{row.time}</time></td>
                <td><Icon aria-hidden />{row.visitor}</td>
                <td><bdi>{row.from}</bdi></td>
                <td><bdi dir="ltr">{row.to}</bdi></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
