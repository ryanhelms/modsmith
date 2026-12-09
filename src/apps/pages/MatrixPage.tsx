/* The capability matrix: one row per community mod, one column per $ noun,
 * and the events each mod listens for. A cell opens the mod's code
 * (mod_source); a column heading searches GitHub for the name
 * (find_capability). */
import type { MatrixData } from "../../contract/mod-views.ts";
import { Button, EmptyState, Heading, Pill } from "../components/ui.tsx";
import { cx } from "../components/ui.tsx";
import { licenseRisk } from "../lib/format.ts";
import type { Actions } from "./actions.ts";
import s from "./pages.module.css";

export function MatrixPage({ data, act }: { data: MatrixData; act: Actions }) {
  if (data.rows.length === 0) return <EmptyState title="No mods match" body={data.notice ?? undefined} />;
  const filters = [data.filter.noun && `use ${data.filter.noun}`, data.filter.event && `listen for ${data.filter.event}`, data.filter.mod && `match "${data.filter.mod}"`].filter(Boolean);
  const methodsOf = (row: MatrixData["rows"][number], noun: string): string[] =>
    row.methods
      .map((i) => data.methods[i]?.name ?? "")
      .filter((m) => m.startsWith(`$.${noun}.`))
      .map((m) => m.slice(noun.length + 3));
  return (
    <>
      <Heading sub={`${data.rows.length} of ${data.total} community mods${filters.length ? ` that ${filters.join(" and ")}` : ""}. Names checked against Claude Code ${data.build ?? "(unknown build)"}.`}>
        Capability matrix
      </Heading>
      <p className={s.muted}>Open a cell to read that mod's code. Open a column heading to search all of GitHub for it.</p>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">Mod</th>
              {data.nouns.map((n) => (
                <th key={n.name} scope="col">
                  <Button variant="link" onClick={() => act.text("find_capability", { pattern: `$.${n.name}.` }, `Mods on GitHub using $.${n.name}`)} label={`Search GitHub for $.${n.name}, used by ${n.mods} mods`}>
                    {n.name}
                  </Button>
                </th>
              ))}
              <th scope="col">Events</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.slug} data-testid="matrix-row">
                <th scope="row">
                  <Button variant="link" onClick={() => act.view("get_mod", { slug: r.slug })}>
                    {r.slug}
                  </Button>{" "}
                  {licenseRisk(r.license) ? <Pill tone="warn">{r.license ?? "No license"}</Pill> : null}
                </th>
                {data.nouns.map((n) => {
                  const used = methodsOf(r, n.name);
                  return (
                    <td key={n.name} className={cx(s.cell, used.length > 0 && s.used)}>
                      {used.length ? (
                        <Button variant="link" onClick={() => act.text("mod_source", { mod: r.slug }, `Files of ${r.slug}`)} label={`${r.slug} uses $.${n.name}: ${used.join(", ")}. Read its code.`}>
                          {used.length}
                        </Button>
                      ) : null}
                    </td>
                  );
                })}
                <td>
                  {r.events
                    .map((i) => data.events[i]?.name)
                    .filter((e): e is string => !!e)
                    .join(", ") || "None"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className={s.section}>Events, by how many mods listen for them</h3>
      <div className={s.row}>
        {data.events.map((e) => (
          <Button key={e.name} variant="ghost" size="sm" onClick={() => act.view("capability_matrix", { event: e.name })} label={`Mods that listen for ${e.name}`}>
            {e.name} ({e.mods})
          </Button>
        ))}
      </div>
    </>
  );
}
