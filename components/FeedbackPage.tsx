"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { Feedback, FeedbackStatus } from "@/lib/db";
import { dateSv } from "@/lib/ui";
import { Nav } from "./Nav";

const KIND_LABEL: Record<string, string> = { fel_bedömning: "Bedömningen är fel", fel_tolkning: "Feltolkad", fel_i_verktyget: "Något fungerar inte", annat: "Annat" };
const STATUSES: [FeedbackStatus, string][] = [
  ["ny", "Ny"],
  ["åtgärdad", "Åtgärdad"],
  ["avfärdad", "Avfärdad"],
];
const TOKEN_KEY = "siffror.adminToken";

/** Readers' reports, for whoever runs the tool. On the published site it asks for SIFFROR_ADMIN_TOKEN. */
export function FeedbackPage({ readOnly }: { readOnly: boolean }) {
  const [items, setItems] = useState<Feedback[] | null>(null);
  const [token, setToken] = useState("");
  const [needToken, setNeedToken] = useState(false);
  const [filter, setFilter] = useState<FeedbackStatus | "">("ny");
  const [error, setError] = useState<string | null>(null);

  const headers = useCallback((t: string): Record<string, string> => (t ? { "x-admin-token": t } : {}), []);
  const load = useCallback(
    async (t: string) => {
      const res = await fetch("/api/feedback", { headers: headers(t) }).catch(() => null);
      if (res?.status === 403) {
        setNeedToken(true);
        setItems(null);
        return;
      }
      const body = (await res?.json().catch(() => null)) as { feedback?: Feedback[] } | null;
      if (!body?.feedback) return setError("Kunde inte läsa synpunkterna.");
      setNeedToken(false);
      setItems(body.feedback);
    },
    [headers],
  );

  useEffect(() => {
    let t = "";
    try {
      t = sessionStorage.getItem(TOKEN_KEY) ?? "";
    } catch {
      // Storage blocked: ask each time.
    }
    setToken(t);
    load(t);
  }, [load]);

  const setStatus = async (id: string, status: FeedbackStatus) => {
    const res = await fetch("/api/feedback", { method: "PATCH", headers: { "Content-Type": "application/json", ...headers(token) }, body: JSON.stringify({ id, status }) }).catch(() => null);
    if (!res?.ok) return setError("Kunde inte ändra status.");
    setItems((prev) => prev?.map((f) => (f.id === id ? { ...f, status } : f)) ?? null);
  };

  const shown = (items ?? []).filter((f) => !filter || f.status === filter);
  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page">
        <header className="sf__head">
          <div>
            <h1>Synpunkter</h1>
            <div className="sf__sub">{items ? `${items.filter((f) => f.status === "ny").length} nya av ${items.length}` : needToken ? "Kräver nyckel" : "Läser…"}</div>
          </div>
          <span className="spacer" />
          {items && (
            <select value={filter} onChange={(e) => setFilter(e.target.value as FeedbackStatus | "")} aria-label="Status">
              <option value="">Alla</option>
              {STATUSES.map(([s, l]) => (
                <option key={s} value={s}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </header>
        {needToken && (
          <form
            className="sf__row"
            style={{ maxWidth: 420, marginTop: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              try {
                sessionStorage.setItem(TOKEN_KEY, token);
              } catch {
                // Not remembered; fine.
              }
              load(token);
            }}
          >
            <input type="password" placeholder="Administratörsnyckel" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
            <button className="btn btn--small" type="submit">
              Öppna
            </button>
          </form>
        )}
        {error && <div className="sf__error">{error}</div>}
        <ul className="sf__fb-list">
          {shown.map((f) => (
            <li key={f.id} className="sfc">
              <div className="sfc__head">
                <span className="tag">{KIND_LABEL[f.kind] ?? f.kind}</span>
                <span className="muted small">{dateSv(f.createdAt)}</span>
                {f.claimId && (
                  <Link className="small" href={`/claims?claim=${f.claimId}`}>
                    Påståendet →
                  </Link>
                )}
                {!f.claimId && f.pageUrl && <span className="muted small">{f.pageUrl}</span>}
              </div>
              <p className="sf__fb-msg">{f.message}</p>
              {f.contact && <p className="small">Kontakt: {f.contact}</p>}
              <div className="sf__row">
                {STATUSES.map(([s, l]) => (
                  <button key={s} type="button" className={`btn btn--small${f.status === s ? " btn--primary" : ""}`} onClick={() => setStatus(f.id, s)} aria-pressed={f.status === s}>
                    {l}
                  </button>
                ))}
              </div>
            </li>
          ))}
          {items && !shown.length && <li className="muted small">Inga synpunkter här.</li>}
        </ul>
      </main>
    </div>
  );
}
