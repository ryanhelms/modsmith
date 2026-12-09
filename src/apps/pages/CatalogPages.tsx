/* The claudemod.com pages: the gallery of cards (search_mods, browse_new),
 * one mod in full (get_mod) and mods side by side (compare_mods). */
import { useState } from "react";

import type { CompareData, GalleryData, ModData } from "../../contract/mod-views.ts";
import { Button, Callout, CodeBlock, EmptyState, Facts, Heading, Pill } from "../components/ui.tsx";
import { categoryLabel, licenseRisk, short, stars } from "../lib/format.ts";
import type { Actions } from "./actions.ts";
import s from "./pages.module.css";

export function GalleryPage({ data, act }: { data: GalleryData; act: Actions }) {
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (slug: string): void => setPicked((p) => (p.includes(slug) ? p.filter((x) => x !== slug) : p.length >= 4 ? p : [...p, slug]));
  if (data.rows.length === 0) return <EmptyState title="No mods found" body={data.notice ?? undefined} />;
  return (
    <>
      <Heading sub={data.title}>{data.source === "new" ? "Newest on claudemod.com" : data.query ? `Mods for "${data.query}"` : "Mods on claudemod.com"}</Heading>
      <div className={s.bar}>
        <span className={s.muted}>{picked.length ? `${picked.length} picked to compare` : "Pick two to four mods to compare them."}</span>
        {picked.length >= 2 ? (
          <Button variant="primary" size="sm" onClick={() => act.view("compare_mods", { slugs: picked })}>
            Compare {picked.length}
          </Button>
        ) : null}
      </div>
      <ul className={s.cards}>
        {data.rows.map((c) => (
          <li className={s.card} key={c.slug} data-testid="mod-card">
            <div className={s.cardHead}>
              <h3 className={s.cardName}>{c.name}</h3>
              <span className={s.muted}>{stars(c.stars)}</span>
            </div>
            <div className={s.row}>
              {categoryLabel(c.category) ? <Pill>{categoryLabel(c.category)}</Pill> : null}
              {c.badges
                .filter((b) => b !== c.category)
                .map((b) => (
                  <Pill key={b}>{b}</Pill>
                ))}
            </div>
            <p className={s.summary}>{c.summary}</p>
            {c.access ? <p className={s.muted}>Access: {c.access}</p> : null}
            {c.author || c.published ? (
              <p className={s.muted}>
                {c.author ? `By ${c.author}` : ""}
                {c.author && c.published ? " · " : ""}
                {c.published ? c.published.slice(0, 10) : ""}
              </p>
            ) : null}
            <div className={s.actions}>
              <Button size="sm" onClick={() => act.view("get_mod", { slug: c.slug })} label={`Open ${c.name}`}>
                Open
              </Button>
              <Button variant="ghost" size="sm" onClick={() => toggle(c.slug)} label={`${picked.includes(c.slug) ? "Unpick" : "Pick"} ${c.name} to compare`}>
                {picked.includes(c.slug) ? "Picked" : "Compare"}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {data.source === "search" && data.hasNext ? (
        <div className={s.bar}>
          <Button
            size="sm"
            onClick={() =>
              act.view("search_mods", { ...(data.query ? { query: data.query } : {}), ...(data.category ? { category: data.category } : {}), page: data.page + 1 })
            }
          >
            Next page
          </Button>
        </div>
      ) : null}
    </>
  );
}

function LicenseNote({ license }: { license: string | null }) {
  const risk = licenseRisk(license);
  if (risk === "none") return <Callout title="No license">Its author grants no right to reuse this code. Ask before you copy any of it.</Callout>;
  if (risk === "copyleft") return <Callout title={`${license} license`}>Code you copy from it puts your mod under the same license.</Callout>;
  return null;
}

export function ModPage({ data, act }: { data: ModData; act: Actions }) {
  const link = (url: string, text: string) => (
    <Button variant="link" onClick={() => act.external(url)}>
      {text}
    </Button>
  );
  return (
    <>
      <Heading sub={`${data.slug} · ${stars(data.stars)}`}>{data.name}</Heading>
      <p className={s.prose}>{data.description}</p>
      <LicenseNote license={data.license} />
      <Facts
        rows={[
          ["Repository", data.repository ? link(data.repository, data.repository) : "Not listed"],
          ["Author", data.author ? (data.author.url ? link(data.author.url, data.author.name) : data.author.name) : "Not listed"],
          ["License", data.license ?? "None"],
          ["Category", categoryLabel(data.category) ?? "Unknown"],
          ["Language", data.language ?? "Unknown"],
          ["Access", data.access.length ? data.access.join(", ") : "Not listed"],
          ["Scanned at", data.scannedCommit ? (data.scannedCommitUrl ? link(data.scannedCommitUrl, data.scannedCommit) : data.scannedCommit) : "Not listed"],
          ["Page", link(data.url, "claudemod.com")],
        ]}
      />
      {data.installCommands.length ? (
        <>
          <h3 className={s.section}>Install</h3>
          <CodeBlock code={data.installCommands.join("\n")} label="install commands" onCopy={() => act.copy(data.installCommands.join("\n"), "The install commands")} />
        </>
      ) : null}
      <h3 className={s.section}>What its hooks use</h3>
      {data.capabilities ? (
        <>
          <p className={s.muted}>From modsmith's capability matrix, read at commit {short(data.capabilities.sha)}. Open a name to read its doc comment.</p>
          <div className={s.row}>
            {data.capabilities.methods.map((m) => (
              <Button key={m} variant="ghost" size="sm" onClick={() => act.view("api_lookup", { name: m })}>
                {m}
              </Button>
            ))}
          </div>
          <div className={s.row}>
            {data.capabilities.events.map((e) => (
              <Button key={e} variant="ghost" size="sm" onClick={() => act.view("api_lookup", { name: e })} label={`Event ${e}`}>
                on {e}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <p className={s.muted}>This mod is not in modsmith's capability matrix. Read its code to see.</p>
      )}
      <div className={s.bar}>
        <Button size="sm" onClick={() => act.text("mod_source", { mod: data.slug }, `Files of ${data.name}`)}>
          Read the code
        </Button>
        <Button variant="ghost" size="sm" onClick={() => act.view("capability_matrix", { mod: data.slug })}>
          Show in the matrix
        </Button>
      </div>
    </>
  );
}

export function ComparePage({ data, act }: { data: CompareData; act: Actions }) {
  const fields: [string, (r: CompareData["rows"][number]) => string][] = [
    ["Stars", (r) => stars(r.stars)],
    ["License", (r) => r.license ?? "None: no reuse rights"],
    ["Category", (r) => categoryLabel(r.category) ?? "Unknown"],
    ["Language", (r) => r.language ?? "Unknown"],
    ["Access", (r) => (r.access.length ? r.access.join(", ") : "Not listed")],
    ["Repository", (r) => r.repository ?? "Not listed"],
  ];
  return (
    <>
      <Heading sub="Side by side, from claudemod.com.">Compare {data.rows.length} mods</Heading>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <td />
              {data.rows.map((r) => (
                <th key={r.slug} scope="col">
                  {r.found ? (
                    <Button variant="link" onClick={() => act.view("get_mod", { slug: r.slug })}>
                      {r.name}
                    </Button>
                  ) : (
                    r.slug
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {fields.map(([label, f]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {data.rows.map((r) => (
                  <td key={r.slug}>
                    {!r.found ? (
                      label === "Stars" ? `Not found: ${r.error ?? ""}` : ""
                    ) : label === "License" && licenseRisk(r.license) ? (
                      <Pill tone="warn">{f(r)}</Pill>
                    ) : (
                      f(r)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
