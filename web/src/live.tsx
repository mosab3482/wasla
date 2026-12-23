import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LiveClick } from "../../shared/types.ts";
import { queryClient, useMe } from "./api.ts";

interface Live {
  clicks: LiveClick[];
  connected: boolean;
}
const Context = createContext<Live>({ clicks: [], connected: false });
const KEEP = 40;

/** One event stream for the whole app. It opens once the visitor has a workspace. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { data: me } = useMe();
  const workspace = me?.id ?? null;
  const [clicks, setClicks] = useState<LiveClick[]>([]);
  const [connected, setConnected] = useState(false);
  const refresh = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!workspace) return;
    const source = new EventSource("/api/v1/live");
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false); // The browser reconnects by itself.
    source.addEventListener("click", (event) => {
      const click = JSON.parse((event as MessageEvent<string>).data) as LiveClick;
      setClicks((previous) => [click, ...previous].slice(0, KEEP));
      // Clicks are stored in batches a moment later, so read the totals after that, once per burst.
      clearTimeout(refresh.current);
      refresh.current = setTimeout(() => {
        for (const key of ["links", "link", "stats"]) void queryClient.invalidateQueries({ queryKey: [key] });
      }, 700);
    });
    return () => {
      source.close();
      clearTimeout(refresh.current);
      setConnected(false);
      setClicks([]);
    };
  }, [workspace]);

  return <Context value={useMemo(() => ({ clicks, connected }), [clicks, connected])}>{children}</Context>;
}

export function useLiveClicks(linkId?: string): Live {
  const live = use(Context);
  return useMemo(
    () => (linkId ? { ...live, clicks: live.clicks.filter((click) => click.linkId === linkId) } : live),
    [live, linkId],
  );
}
