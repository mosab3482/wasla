import { useQuery } from "@tanstack/react-query";
import { Code2, Home, KeyRound, Languages, Link2, List, Moon, Search, Upload } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router";
import { api } from "../api.ts";
import { usePrefs } from "../prefs.tsx";

interface Item {
  id: string;
  group: string;
  text: string;
  detail?: string;
  icon: typeof Home;
  run(): void;
}

/** Ctrl+K or Cmd+K: pages, commands, and links by name. */
export function Palette({ open, onClose }: { open: boolean; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  const { t } = usePrefs();
  return (
    <dialog ref={ref} className="palette" aria-label={t.palette.title} onClose={onClose} onClick={(event) => event.target === ref.current && onClose()}>
      {open && <PaletteBody onClose={onClose} />}
    </dialog>
  );
}

function PaletteBody({ onClose }: { onClose(): void }) {
  const { t, toggleLang, toggleTheme, theme } = usePrefs();
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const query = useDeferredValue(text.trim());
  const links = useQuery({
    queryKey: ["links", "palette", query],
    queryFn: () => api.links({ search: query, tag: "", state: "", sort: "recent", page: 1 }),
    enabled: query.length > 0,
  });

  const go = (path: string) => () => void navigate(path);
  const fixed: Item[] = [
    { id: "home", group: t.palette.pages, text: t.nav.home, icon: Home, run: go("/") },
    { id: "links", group: t.palette.pages, text: t.nav.links, icon: List, run: go("/app") },
    { id: "account", group: t.palette.pages, text: t.nav.account, icon: KeyRound, run: go("/app/account") },
    { id: "developers", group: t.palette.pages, text: t.nav.developers, icon: Code2, run: go("/developers") },
    { id: "import", group: t.palette.commands, text: t.links.importCsv, icon: Upload, run: go("/app/import") },
    { id: "theme", group: t.palette.commands, text: theme === "dark" ? t.nav.toLight : t.nav.toDark, icon: Moon, run: toggleTheme },
    { id: "language", group: t.palette.commands, text: t.nav.languageLabel, icon: Languages, run: toggleLang },
  ];
  const found: Item[] = (query ? (links.data?.items ?? []) : []).slice(0, 8).map((link) => ({
    id: link.id, group: t.palette.links, text: link.title || `/${link.slug}`, ...(link.title && { detail: `/${link.slug}` }), icon: Link2, run: go(`/app/links/${link.id}`),
  }));
  const items = [...fixed.filter((item) => item.text.toLowerCase().includes(query.toLowerCase())), ...found];
  const index = Math.min(active, items.length - 1);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") choose(items[index]);
    else if (event.key === "ArrowDown") setActive((index + 1) % items.length);
    else if (event.key === "ArrowUp") setActive((index - 1 + items.length) % items.length);
    else return;
    event.preventDefault();
  };

  return (
    <div className="palette-body">
      <div className="palette-input">
        <Search aria-hidden />
        <input autoFocus type="text" dir="auto" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-label={t.palette.title}
          aria-activedescendant={items[index] ? `palette-${items[index].id}` : undefined}
          placeholder={t.palette.placeholder} value={text} onKeyDown={onKeyDown} onChange={(event) => { setText(event.target.value); setActive(0); }} />
      </div>
      <ul id="palette-list" role="listbox" aria-label={t.palette.title}>
        {items.map((item, i) => (
          <li key={item.id} id={`palette-${item.id}`} role="option" aria-selected={i === index} onPointerMove={() => setActive(i)} onClick={() => choose(item)}>
            <item.icon aria-hidden />
            <span dir="auto">{item.text}</span>{item.detail && <bdi className="hint">{item.detail}</bdi>}
            <small>{item.group}</small>
          </li>
        ))}
        {items.length === 0 && <li className="hint" role="option" aria-selected="false">{links.isFetching ? t.common.loading : t.palette.none}</li>}
      </ul>
    </div>
  );
}
