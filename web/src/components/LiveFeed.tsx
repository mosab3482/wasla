import { Monitor, Smartphone, Tablet } from "lucide-react";
import type { Device } from "../../../shared/types.ts";
import { displayUrl } from "../../../shared/url.ts";
import { useLiveClicks } from "../live.tsx";
import { usePrefs } from "../prefs.tsx";

export const DEVICE_ICONS: Record<Device, typeof Monitor> = { mobile: Smartphone, tablet: Tablet, desktop: Monitor };

export function LiveFeed({ linkId, empty, limit = 6 }: { linkId?: string; empty: string; limit?: number }) {
  const { t, f } = usePrefs();
  const { clicks, connected } = useLiveClicks(linkId);
  return (
    <div className="feed">
      <p className={`feed-state ${connected ? "on" : ""}`}>{connected ? t.link.live : t.link.liveOff}</p>
      {clicks.length === 0 ? (
        <p className="hint">{empty}</p>
      ) : (
        <ol aria-live="polite">
          {clicks.slice(0, limit).map((click) => {
            const Icon = DEVICE_ICONS[click.device];
            const language = f.language(click.language);
            return (
              <li key={`${click.at}${click.slug}${click.browser}`}>
                <Icon aria-hidden />
                <span>
                  <strong>{t.routing.systems[click.os]}</strong>
                  <span>{[click.browser, language, click.referrer && t.live.from(click.referrer)].filter(Boolean).join(t.routing.list)}</span>
                </span>
                <span className="feed-to">
                  <bdi dir="ltr" className="mono">{displayUrl(click.to)}</bdi>
                  <time dateTime={click.at}>{f.time(click.at)}</time>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
