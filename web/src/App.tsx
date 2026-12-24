import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { Palette } from "./components/Palette.tsx";
import { Button, LanguageButton } from "./components/ui.tsx";
import { AccountPage } from "./pages/Account.tsx";
import { DevelopersPage } from "./pages/Developers.tsx";
import { HomePage } from "./pages/Home.tsx";
import { ImportPage } from "./pages/Import.tsx";
import { LinkPage } from "./pages/LinkDetail.tsx";
import { LinksPage } from "./pages/Links.tsx";
import { ResetPage } from "./pages/Reset.tsx";
import { usePrefs, useTitle } from "./prefs.tsx";

export function App() {
  const { t } = usePrefs();
  const { pathname } = useLocation();
  const [palette, setPalette] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // `code` is the physical key, so the shortcut also works with an Arabic keyboard layout.
      if ((event.ctrlKey || event.metaKey) && event.code === "KeyK") {
        event.preventDefault();
        setPalette((open) => !open);
      }
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    // The braces matter: newer browsers return a promise from scrollTo, and React would take it for a cleanup function.
    scrollTo({ top: 0, behavior: "instant" });
  }, [pathname]);

  return (
    <>
      <a className="skip" href="#main">{t.common.skip}</a>
      <header className="topbar">
        <Link to="/" className="brand" aria-label={`Wasla, ${t.nav.home}`}>
          <img src="/favicon.svg" alt="" width="34" height="34" />
          <span>Wasla</span>
          <span lang="ar">وصلة</span>
        </Link>
        <nav aria-label={t.nav.menu}>
          <NavLink to="/app" className={({ isActive }) => (isActive && !pathname.startsWith("/app/account") ? "active" : "")}>{t.nav.links}</NavLink>
          <NavLink to="/developers">{t.nav.developers}</NavLink>
          <NavLink to="/app/account">{t.nav.account}</NavLink>
        </nav>
        <div className="topbar-end">
          <button type="button" className="search-button" onClick={() => setPalette(true)} aria-label={t.nav.search} aria-keyshortcuts="Control+K Meta+K">
            <Search aria-hidden /><kbd dir="ltr">Ctrl K</kbd>
          </button>
          <LanguageButton />
        </div>
      </header>
      <Palette open={palette} onClose={() => setPalette(false)} />
      <main id="main" tabIndex={-1}>
        <ErrorBoundary key={pathname} fallback={<Crashed />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/app" element={<LinksPage />} />
            <Route path="/app/links/:id" element={<LinkPage />} />
            <Route path="/app/import" element={<ImportPage />} />
            <Route path="/app/account" element={<AccountPage />} />
            <Route path="/app/account/reset" element={<ResetPage />} />
            <Route path="/developers" element={<DevelopersPage />} />
            <Route path="*" element={<Missing />} />
          </Routes>
        </ErrorBoundary>
      </main>
    </>
  );
}

function Crashed() {
  const { t } = usePrefs();
  return (
    <div className="page empty" role="alert">
      <h1>{t.crash.title}</h1>
      <p>{t.crash.lead}</p>
      <Button kind="primary" onClick={() => location.reload()}>{t.crash.reload}</Button>
    </div>
  );
}

function Missing() {
  const { t } = usePrefs();
  useTitle(t.notFound.title);
  return (
    <div className="page empty">
      <h1>{t.notFound.title}</h1>
      <p>{t.notFound.lead}</p>
      <Link className="button primary" to="/">{t.notFound.home}</Link>
    </div>
  );
}
