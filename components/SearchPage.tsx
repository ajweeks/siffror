// Search results, grouped: people, texts, statements. Recognized filters are shown as chips; each
// chip links to the same search without it.

import Link from "next/link";
import { records } from "@/lib/repository";
import { search, withoutFacet } from "@/lib/search";
import { Meta } from "./Meta";
import { PartyChip, StatementRow } from "./Record";
import { SearchBox } from "./SearchBox";

const FACET_NAME = { party: "Parti", format: "Format", verdict: "Bedömning", date: "Datum" } as const;

export function SearchPage({ q }: { q: string }) {
  const rows = records().filter((r) => r.evidence.stage === "done");
  const res = q.trim() ? search(q, rows) : null;
  const empty = res && !res.people.length && !res.texts.length && !res.statements.length;
  return (
    <main id="main" className="sf__page rec">
      <h1>Sök</h1>
      <SearchBox defaultValue={q} autoFocus={!q} large />
      {!res && (
        <p className="muted">
          Skriv namn, parti, ämne, format eller datum, i vilken ordning som helst. Till exempel: <Link href="/sok?q=SD+debattartikel+2026">SD debattartikel 2026</Link>,{" "}
          <Link href="/sok?q=arbetsl%C3%B6shet+fel">arbetslöshet fel</Link> eller <Link href="/sok?q=november+2026+M">november 2026 M</Link>.
        </p>
      )}
      {res && res.query.facets.length > 0 && (
        <ul className="chips" aria-label="Filter">
          {res.query.facets.map((f, i) => (
            <li key={i} className="chip">
              <span className="muted">{FACET_NAME[f.type]}</span> {f.label}
              <Link href={`/sok?q=${encodeURIComponent(withoutFacet(q, f))}`} aria-label={`Ta bort filtret ${f.label}`} className="chip__x">
                ×
              </Link>
            </li>
          ))}
        </ul>
      )}
      {empty && <p>Inga träffar.</p>}
      {res && res.people.length > 0 && (
        <section aria-labelledby="hit-people">
          <h2 id="hit-people">Personer</h2>
          <ul className="rec__items">
            {res.people.map((p) => (
              <li key={p.key}>
                <Link href={`/personer/${p.key}`}>
                  <b>
                    {p.name} <PartyChip party={p.party} />
                  </b>
                  <span className="muted">{p.statements} granskade uttalanden</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {res && res.texts.length > 0 && (
        <section aria-labelledby="hit-texts">
          <h2 id="hit-texts">Texter och debatter</h2>
          <ul className="rec__items">
            {res.texts.map((t) => (
              <li key={t.key}>
                <Link href={t.href}>
                  <b>{t.heading}</b>
                  <Meta
                    className="muted"
                    items={[
                      t.who && (
                        <span key="w">
                          {t.who} <PartyChip party={t.party} />
                        </span>
                      ),
                      t.format,
                      t.date,
                    ]}
                  />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {res && res.statements.length > 0 && (
        <section aria-labelledby="hit-statements">
          <h2 id="hit-statements">Uttalanden {res.total > res.statements.length && <span className="muted">({res.statements.length} av {res.total})</span>}</h2>
          <ul className="rec__list">
            {res.statements.map((r) => (
              <StatementRow key={r.evidence.claim.claimId} r={r} />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
