"use client";

// A transcribed debate: every turn in order, each with its checked statements. Locally, turns can be
// checked from here (each turn is its own text and run). On the published site a turn's text is only
// the sentences holding a checked statement.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Evidence, Speech } from "@/lib/types";
import { checkSavedText, isProblem, missingKeys } from "@/lib/ui";
import { missingKeyMessage } from "@/lib/keys";
import { CompactClaimCard, type Contest } from "./ClaimCard";
import { Nav } from "./Nav";
import { Meta } from "./Meta";
import { LinkIcon } from "./LinkIcon";

interface Turn {
  speech: Speech;
  evidence: Evidence[];
}

const clock = (s?: number) => (s === undefined ? "" : `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`);
const POLITICIAN = ["S", "M", "SD", "V", "C", "KD", "L", "MP"];

export function DebatePage({ id, readOnly = false }: { id: string; readOnly?: boolean }) {
  const [data, setData] = useState<{ debate: { title: string; outlet: string; date: string; url: string }; turns: Turn[]; contests: Record<string, Contest> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [running, setRunning] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const res = await fetch(`/api/debates/${id}`).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (!res?.ok || !body?.turns) setError(body?.error ?? "Kunde inte läsa debatten.");
    else setData(body);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const check = async (turnIds: string[]) => {
    const need = missingKeys();
    if (need.length) {
      setError(missingKeyMessage(need));
      return;
    }
    setError(null);
    setRunning((s) => new Set([...s, ...turnIds]));
    // A few at a time: each turn's claims already run in parallel on the server.
    const queue = [...turnIds];
    const worker = async () => {
      for (let t = queue.shift(); t; t = queue.shift()) {
        try {
          await checkSavedText(t, () => {});
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        }
        setRunning((s) => {
          const n = new Set(s);
          n.delete(t!);
          return n;
        });
        load();
      }
    };
    await Promise.all([worker(), worker()]);
  };

  if (error && !data) return <Shell readOnly={readOnly}><p className="sf__error">{error}</p></Shell>;
  if (!data) return <Shell readOnly={readOnly}><p className="muted">Läser…</p></Shell>;
  const unchecked = data.turns.filter((t) => !t.evidence.length && POLITICIAN.includes(t.speech.party)).map((t) => t.speech.id);
  const problems = data.turns.reduce((n, t) => n + t.evidence.filter((e) => isProblem(e)).length, 0);
  return (
    <Shell readOnly={readOnly}>
      <header className="sf__head">
        <div>
          <h1>{data.debate.title}</h1>
          <div className="sf__sub">
            <Meta
              items={[
                data.debate.outlet ? `Debatt i ${data.debate.outlet}` : "Debatt",
                data.debate.date,
                `${data.turns.length} inlägg`,
                problems ? `${problems} med anmärkning` : null,
                data.debate.url && (
                  <a key="u" href={data.debate.url} target="_blank" rel="noreferrer noopener">
                    Inspelningen<LinkIcon />
                  </a>
                ),
              ]}
            />
          </div>
        </div>
        <span className="spacer" />
        <div className="sf__view">
          <button className={!all ? "is-on" : ""} onClick={() => setAll(false)}>
            Fel och anmärkningar
          </button>
          <button className={all ? "is-on" : ""} onClick={() => setAll(true)}>
            Allt granskat
          </button>
        </div>
        {!readOnly && unchecked.length > 0 && (
          <button className="btn btn--primary btn--small" disabled={running.size > 0} onClick={() => check(unchecked)}>
            Granska {unchecked.length} inlägg
          </button>
        )}
      </header>
      {error && <p className="sf__error">{error}</p>}
      <ol className="deb__turns">
        {data.turns.map((t) => {
          const shown = t.evidence.filter((e) => all || isProblem(e));
          return (
            <li key={t.speech.id} className={POLITICIAN.includes(t.speech.party) ? "" : "deb__moderator"}>
              <div className="deb__who">
                <span className="muted small">{clock(t.speech.source?.startSec)}</span> <b>{t.speech.speaker}</b> {t.speech.party !== "-" && <span className={`party party--${t.speech.party}`}>{t.speech.party}</span>}
                <span className="spacer" />
                {running.has(t.speech.id) ? (
                  <span className="muted small">Granskas…</span>
                ) : (
                  <>
                    <Link className="small" href={`/texter?id=${t.speech.id}`}>
                      Öppna inlägget
                    </Link>
                    {!readOnly && POLITICIAN.includes(t.speech.party) && (
                      <button className="sf__clear" onClick={() => check([t.speech.id])}>
                        {t.evidence.length ? "Granska igen" : "Granska"}
                      </button>
                    )}
                  </>
                )}
              </div>
              {t.speech.text && <p className="deb__text">{t.speech.text.length > 600 && !all ? `${t.speech.text.slice(0, 600)}…` : t.speech.text}</p>}
              {shown.length > 0 && (
                <div className="deb__cards">
                  {shown.map((ev) => (
                    <CompactClaimCard key={ev.claim.claimId} ev={ev} active={active === ev.claim.claimId} label={undefined} contest={data.contests[ev.claim.claimId]} onSelect={setActive} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </Shell>
  );
}

function Shell({ readOnly, children }: { readOnly: boolean; children: React.ReactNode }) {
  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page">{children}</main>
    </div>
  );
}
