"use client";

// Search the verified facts and checked statements, and how to use the open API and MCP endpoint.

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Fact, PublicClaim } from "@/lib/repository";
import { Nav } from "./Nav";
import { Meta } from "./Meta";
import { LinkIcon } from "./LinkIcon";

const BASIS = { beräknad: "Beräknad ur officiell statistik", dokument: "Ur riksdagsdokument", webb: "Ordagrant citat från betrodd källa" } as const;

export function FactsPage({ readOnly = false }: { readOnly?: boolean }) {
  const [q, setQ] = useState("");
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [claims, setClaims] = useState<PublicClaim[] | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(location.origin), []);
  useEffect(() => {
    const t = setTimeout(async () => {
      const enc = encodeURIComponent(q);
      const [f, c] = await Promise.all([fetch(`/api/v1/facts?q=${enc}&limit=30`).then((r) => r.json()), fetch(`/api/v1/claims?q=${enc}&limit=15`).then((r) => r.json())]).catch(() => [null, null]);
      setFacts(f?.facts ?? []);
      setClaims(c?.claims ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page rec">
        <h1>Fakta och API</h1>
        <p>
          Varje granskning lämnar fakta efter sig: siffror som programkod har räknat fram ur officiell statistik, belopp ur partiernas och regeringens egna dokument, och meningar som har citerats ordagrant från betrodda källor. De går att söka här och att hämta maskinellt, så att till exempel en AI-assistent kan stödja sina svar på dem.
        </p>
        <div className="sf__filters">
          <input autoFocus placeholder="Sök, t.ex. arbetslöshet ungdomar, barnbidrag, elpris…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <section className="rec__cols">
          <div>
            <h2>Fakta</h2>
            {facts === null ? (
              <p className="muted">Läser…</p>
            ) : !facts.length ? (
              <p className="muted">Inga träffar.</p>
            ) : (
              <ul className="rec__list">
                {facts.map((f) => (
                  <li key={f.id} className="rec__row">
                    <div className="rec__top">
                      <span className="tag">{BASIS[f.basis]}</span>
                      {f.period && f.period !== "okänd" && <span className="small muted">{f.period}</span>}
                    </div>
                    <div>{f.basis === "webb" ? `”${f.statement}”` : f.statement}</div>
                    <div className="small">
                      <a href={f.source.url} target="_blank" rel="noreferrer noopener">
                        {f.source.name}: {f.source.title}<LinkIcon />
                      </a>
                      {f.retrievedAt && <span className="muted">, hämtad {f.retrievedAt.slice(0, 10)}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h2>Påståenden</h2>
            {claims === null ? (
              <p className="muted">Läser…</p>
            ) : !claims.length ? (
              <p className="muted">Inga träffar.</p>
            ) : (
              <ul className="rec__list">
                {claims.map((c) => (
                  <li key={c.id} className={`rec__row v-${c.verdict ?? "pending"}`}>
                    <div className="rec__top">
                      <span className={`pill pill--small v-${c.verdict ?? "pending"}`}>{c.verdictLabel}</span>
                      <span className="small">
                        {c.speaker} {c.party && c.party !== "-" && <span className={`party party--${c.party}`}>{c.party}</span>}
                      </span>
                      <Meta className="small muted" items={[c.text.kindLabel, c.date]} />
                    </div>
                    <Link className="rec__quote" href={c.path}>
                      ”{c.quote}”
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="sf__prose">
          <h2>Öppet API</h2>
          <p>Allt som visas här finns som JSON, utan nyckel. Uppgifterna är maskinella bedömningar med källor; varje fel har prövats av en andra granskning. Ange källan när du använder dem.</p>
          <ul>
            <li>
              <code>GET /api/v1/facts?q=arbetslöshet</code>: fakta med källa
            </li>
            <li>
              <code>GET /api/v1/claims?q=&amp;party=S&amp;person=&amp;verdict=stämmer_inte&amp;kind=retorik</code>: granskade påståenden
            </li>
            <li>
              <code>GET /api/v1/parties</code>, <code>GET /api/v1/people?party=M</code>, <code>GET /api/v1/people/&#123;nyckel&#125;</code>: statistik per parti och person
            </li>
            <li>
              <a href="/api/v1/openapi.json">OpenAPI-beskrivning</a> och <a href="/llms.txt">llms.txt</a>
            </li>
          </ul>
          <h3>För AI-assistenter (MCP)</h3>
          <p>
            Lägg till sidan som en MCP-server så kan assistenten själv söka i fakta och påståenden. Adressen är <code>{origin}/api/mcp</code> (strömbar HTTP, bara läsning). Verktygen heter <code>search</code>, <code>search_facts</code>, <code>search_claims</code>, <code>party_stats</code>, <code>list_people</code> och <code>person_stats</code>.
          </p>
          <pre className="rec__code">{`claude mcp add --transport http stammer-siffrorna ${origin || "https://…"}/api/mcp`}</pre>
        </section>
      </main>
    </div>
  );
}
