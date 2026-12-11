"use client";

// Readers ask for a text to be checked: a link, what it is and who said it. The queue is public;
// a link is shown only once the maintainer approves it (lib/requests.ts). Locally the maintainer
// approves, declines, opens the text view with the link filled in, and closes the request.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CheckRequest } from "@/lib/db";
import { REQUEST_KINDS, REQUEST_STATUS_LABEL } from "@/lib/requestLabels";
import { TEXT_KIND_LABEL, type TextKind } from "@/lib/types";
import { dateSv } from "@/lib/ui";
import { Nav } from "./Nav";
import { Meta } from "./Meta";

type PublicRow = { id: string; status: CheckRequest["status"]; kind: string; host: string; url: string | null; speaker: string; reason: string; textIds: string[]; createdAt: number };

export function RequestPage({ readOnly = false }: { readOnly?: boolean }) {
  const [f, setF] = useState({ url: "", kind: "", speaker: "", note: "", website: "" });
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<(PublicRow | CheckRequest)[]>([]);
  const [admin, setAdmin] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const load = useCallback(async () => {
    const body = await fetch("/api/requests")
      .then((r) => r.json())
      .catch(() => null);
    setRows(body?.requests ?? []);
    setAdmin(!!body?.admin);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const send = async () => {
    setError(null);
    const res = await fetch("/api/requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { ok?: boolean; duplicate?: boolean; error?: string } | null;
    if (!res?.ok || !body?.ok) {
      setError(body?.error ?? "Förfrågan kunde inte skickas.");
      return;
    }
    setSent(body.duplicate ? "Den här länken väntar redan på granskning. Tack!" : "Tack! Förfrågan är mottagen och läses av en människa innan texten granskas.");
    setF({ url: "", kind: "", speaker: "", note: "", website: "" });
    load();
  };

  const patch = async (id: string, p: Record<string, unknown>) => {
    await fetch(`/api/requests/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
    load();
  };

  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page sf__prose">
        <h1>Begär granskning</h1>
        <p>
          Har en politiker sagt något i en debatt, en debattartikel, ett pressmeddelande eller ett inlägg som du vill få granskat? Skicka länken. Siffror jämförs med officiell statistik, påståenden om förslag med partiernas egna dokument och andra faktapåståenden med betrodda källor; tydliga retoriska grepp pekas ut. En människa läser varje förfrågan innan texten granskas, och alla partier behandlas lika.
        </p>
        <div className="sf__form">
          <input type="url" placeholder="Länk (https://…)" value={f.url} onChange={(e) => set("url", e.target.value)} />
          <div className="sf__row">
            <select value={f.kind} onChange={(e) => set("kind", e.target.value)} aria-label="Typ av text">
              <option value="">Vad är det?</option>
              {REQUEST_KINDS.map((k) => (
                <option key={k} value={k}>
                  {TEXT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
            <input placeholder="Vem sa det? (valfritt)" value={f.speaker} onChange={(e) => set("speaker", e.target.value)} />
          </div>
          <textarea rows={3} placeholder="Vad vill du få granskat? Ange gärna tidpunkten i en debatt. (valfritt)" value={f.note} onChange={(e) => set("note", e.target.value)} />
          <input className="sf__hp" tabIndex={-1} autoComplete="off" aria-hidden="true" placeholder="Lämna tomt" value={f.website} onChange={(e) => set("website", e.target.value)} />
          <button className="btn btn--primary" disabled={!f.url.trim() || !f.kind} onClick={send}>
            Skicka förfrågan
          </button>
          {sent && <p>{sent}</p>}
          {error && <p className="sf__error">{error}</p>}
        </div>
        <p className="small muted">Vi sparar länken och det du skriver, inte vem du är. Kommentaren visas inte publikt, och länken visas först när förfrågan har godkänts.</p>

        <h2>Förfrågningar</h2>
        {!rows.length && <p className="muted">Inga ännu.</p>}
        <ul className="req__list">
          {rows.map((r) => {
            const full = "note" in r;
            const url = full ? r.url : r.url;
            const kind = TEXT_KIND_LABEL[r.kind as TextKind] ?? r.kind;
            return (
              <li key={r.id} className={`req req--${r.status}`}>
                <div className="req__top">
                  <span className="tag">{REQUEST_STATUS_LABEL[r.status]}</span>
                  <Meta className="small muted" items={[kind, dateSv(r.createdAt)]} />
                </div>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer noopener nofollow">
                    {url}
                  </a>
                ) : (
                  <span className="muted">En länk till {"host" in r ? r.host : ""}</span>
                )}
                {r.speaker && <div className="small">Avsändare: {r.speaker}</div>}
                {full && r.note && <div className="small req__note">{r.note}</div>}
                {r.reason && <div className="small">{r.reason}</div>}
                {r.status === "kontrollerad" &&
                  r.textIds.map((id) => (
                    <Link key={id} className="small" href={`/texter?id=${id}`}>
                      Se granskningen{" "}
                    </Link>
                  ))}
                {admin && full && (
                  <div className="req__actions">
                    {r.status === "ny" && <button className="btn btn--small" onClick={() => patch(r.id, { status: "godkänd" })}>Godkänn</button>}
                    {r.status !== "kontrollerad" && !readOnly && (
                      <Link className="btn btn--small" href={`/texter?url=${encodeURIComponent(r.url)}&kind=${encodeURIComponent(r.kind)}&speaker=${encodeURIComponent(r.speaker)}`}>
                        Öppna i granskningen
                      </Link>
                    )}
                    {r.status !== "kontrollerad" && (
                      <button
                        className="btn btn--small"
                        onClick={() => {
                          const ids = prompt("Id för den eller de granskade texterna (txt_…), åtskilda med mellanslag:") ?? "";
                          patch(r.id, { status: "kontrollerad", textIds: ids.split(/[\s,]+/).filter(Boolean) });
                        }}
                      >
                        Markera kontrollerad
                      </button>
                    )}
                    {r.status !== "avböjd" && (
                      <button
                        className="btn btn--small"
                        onClick={() => {
                          const reason = prompt("Varför avböjs den? (visas publikt)");
                          if (reason !== null) patch(r.id, { status: "avböjd", reason });
                        }}
                      >
                        Avböj
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
