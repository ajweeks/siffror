"use client";

import { useState } from "react";
import type { FeedbackKind } from "@/lib/db";

// Labels duplicated from lib/feedback.ts, which imports Node's crypto and can't load in the browser.
const KINDS: [FeedbackKind, string][] = [
  ["fel_bedömning", "Bedömningen är fel"],
  ["fel_tolkning", "Citatet eller siffran är feltolkad"],
  ["fel_i_verktyget", "Något fungerar inte"],
  ["annat", "Annat"],
];

/**
 * A reader's report about one claim (`claimId`) or the tool in general. Works on the published
 * site too; the route rate-limits it.
 */
export function FeedbackForm({ claimId, speechId, onDone, general = false }: { claimId?: string; speechId?: string; onDone?: () => void; general?: boolean }) {
  const [kind, setKind] = useState<FeedbackKind | "">(general ? "" : "fel_bedömning");
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    setState("sending");
    setError(null);
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, message, contact, website, claimId, speechId, pageUrl: location.href }),
    }).catch(() => null);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? "Kunde inte skicka. Försök igen.");
      setState("idle");
      return;
    }
    setState("sent");
  };

  if (state === "sent")
    return (
      <div className="sf__feedback" onClick={(e) => e.stopPropagation()}>
        <p className="small">Tack! Synpunkten är skickad och läses av en människa.</p>
        {onDone && (
          <button type="button" className="btn btn--small" onClick={onDone}>
            Stäng
          </button>
        )}
      </div>
    );

  return (
    <form className="sf__feedback" onSubmit={send} onClick={(e) => e.stopPropagation()}>
      <select value={kind} onChange={(e) => setKind(e.target.value as FeedbackKind)} aria-label="Vad gäller det?" required>
        {general && (
          <option value="" disabled>
            Vad gäller det?
          </option>
        )}
        {KINDS.filter(([k]) => general || k !== "fel_i_verktyget").map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      <textarea
        required
        minLength={10}
        maxLength={3000}
        placeholder={claimId ? "Vad är fel, och vilken källa visar det? En länk hjälper." : "Beskriv felet eller förslaget."}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <input type="email" placeholder="E-post (frivilligt, om du vill ha svar)" name="contact" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={200} autoComplete="off" data-1p-ignore data-lpignore="true" data-bwignore />
      {/* Honeypot: hidden from people, filled in by bots. */}
      <input className="sf__hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
      {error && <p className="small sf__key-error">{error}</p>}
      <div className="sf__row">
        <button type="submit" className="btn btn--small btn--primary" disabled={state === "sending" || !kind || message.trim().length < 10}>
          {state === "sending" ? "Skickar…" : "Skicka"}
        </button>
        {onDone && (
          <button type="button" className="btn btn--small" onClick={onDone}>
            Avbryt
          </button>
        )}
      </div>
      <p className="small muted">Skickas till den som driver verktyget. E-postadressen visas aldrig offentligt.</p>
    </form>
  );
}
