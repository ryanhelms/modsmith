/* The frame every page draws inside: an eyebrow naming the page, Back when
 * there is somewhere to go back to, a search field for claudemod.com, a
 * notice, and the body. */
import { type ReactNode, useState } from "react";

import s from "./Shell.module.css";
import { Button, NoticeBar, TextField } from "./ui.tsx";

export function Shell({
  kind,
  canBack,
  onBack,
  onSearch,
  busy = false,
  notice,
  onDismissNotice,
  children,
}: {
  kind: string;
  canBack: boolean;
  onBack: () => void;
  onSearch: (query: string) => void;
  busy?: boolean;
  notice?: string | undefined;
  onDismissNotice: () => void;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const go = (): void => {
    const q = query.trim();
    if (q) onSearch(q);
  };
  return (
    <main className={s.shell}>
      <header className={s.head}>
        <div className={s.titleRow}>
          {canBack ? (
            <Button variant="ghost" size="sm" onClick={onBack}>
              Back
            </Button>
          ) : null}
          <p className={s.eyebrow}>modsmith · {kind}</p>
        </div>
        <div className={s.search} role="search">
          <TextField label="Search mods" value={query} onChange={setQuery} onSubmit={go} placeholder="Search claudemod.com" />
          <Button size="sm" onClick={go}>
            Search
          </Button>
        </div>
      </header>
      {notice ? <NoticeBar text={notice} onDismiss={onDismissNotice} /> : null}
      <section className={s.body} aria-busy={busy || undefined}>
        {children}
      </section>
    </main>
  );
}
