// The front page: a search, the latest checked statements whatever their verdict, and the latest
// checked texts. No per-party numbers here: those are on /partier, with their minimum.

import Link from "next/link";
import { records, type RecordRow } from "@/lib/repository";
import { TEXT_KIND_LABEL } from "@/lib/types";
import { Meta } from "./Meta";
import { Nav } from "./Nav";
import { nameOf, PartyChip, settled, StatementRow, textPath, whereLabel } from "./Record";
import { SearchBox } from "./SearchBox";


interface Item {
  key: string;
  href: string;
  where: string;
  heading: string;
  who: string;
  party: string;
  date: string;
  statements: number;
}

/** Checked texts, a debate's turns counted as one. */
function items(rows: RecordRow[]): Item[] {
  const byKey = new Map<string, Item>();
  for (const r of rows) {
    const debate = r.source?.debateId;
    const key = debate ?? r.evidence.claim.speechId;
    let it = byKey.get(key);
    if (!it) {
      it = {
        key,
        href: debate ? `/debatt/${debate}` : textPath(r.evidence.claim.speechId),
        where: debate ? `${TEXT_KIND_LABEL.debatt}${r.source?.outlet ? ` i ${r.source.outlet}` : ""}` : whereLabel(r),
        heading: r.heading,
        who: debate ? "" : nameOf(r.speaker),
        party: debate ? "" : r.party,
        date: r.date,
        statements: 0,
      };
      byKey.set(key, it);
    }
    it.statements++;
  }
  return [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function HomePage({ readOnly = false }: { readOnly?: boolean }) {
  const rows = records().filter((r) => r.evidence.stage === "done");
  const latest = rows
    .filter(settled)
    .sort((a, b) => b.date.localeCompare(a.date) || b.runCreatedAt - a.runCreatedAt)
    .slice(0, 10);
  const list = items(rows);
  const media = list.filter((i) => i.where !== "Riksdagen").slice(0, 10);
  const riksdag = list.filter((i) => i.where === "Riksdagen").slice(0, 6);

  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main id="main" className="sf__page rec">
        <header className="rec__hero">
          <h1>Vad politiker säger, och vad som stämmer</h1>
          <p>Påståenden i debatter, debattartiklar, inlägg och riksdagen, granskade mot officiell statistik, partiernas egna dokument och betrodda källor.</p>
          <SearchBox autoFocus={false} large />
        </header>

        <section aria-labelledby="latest">
          <h2 id="latest">Senast granskat</h2>
          {latest.length ? (
            <ul className="rec__list">
              {latest.map((r) => (
                <StatementRow key={r.evidence.claim.claimId} r={r} />
              ))}
            </ul>
          ) : (
            <p className="muted">Inget ännu.</p>
          )}
          <p>
            <Link href="/claims">Alla granskade påståenden</Link>
          </p>
        </section>

        <section className="rec__cols">
          <div>
            <h2>Debatter, artiklar och inlägg</h2>
            <ItemList items={media} empty="Inget ännu." />
            <p>
              <Link href="/granska">Begär granskning av en text</Link>
            </p>
          </div>
          <div>
            <h2>Riksdagen</h2>
            <ItemList items={riksdag} empty="Inget ännu." />
            <p>
              <Link href="/texter">Alla anföranden</Link>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}

function ItemList({ items, empty }: { items: Item[]; empty: string }) {
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="rec__items">
      {items.map((i) => (
        <li key={i.key}>
          <Link href={i.href}>
            <b>{i.heading}</b>
            <Meta
              className="muted"
              items={[
                i.who && (
                  <span key="w">
                    {i.who} <PartyChip party={i.party} />
                  </span>
                ),
                i.where !== "Riksdagen" && i.where,
                i.date,
                `${i.statements} ${i.statements === 1 ? "uttalande" : "uttalanden"}`,
              ]}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
