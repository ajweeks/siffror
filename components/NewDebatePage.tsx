"use client";

// Import a transcribed debate (local only): paste the transcript, name the debate, and the turns are
// saved as texts sharing a debate id. Checking happens on the debate's page.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Nav } from "./Nav";

const EXAMPLE = `[00:01:12] Programledare: Välkomna till kvällens debatt.
[00:01:30] Magdalena Andersson (S): Arbetslösheten har stigit under hela mandatperioden…
[00:02:45] Ulf Kristersson (M): Det stämmer inte. Ni lämnade efter er…`;

export function NewDebatePage({ readOnly = false }: { readOnly?: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ title: "", outlet: "", date: "", url: "", transcript: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/debates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const body = (await res.json()) as { debateId?: string; error?: string };
      if (!res.ok || !body.debateId) throw new Error(body.error ?? "Kunde inte spara debatten.");
      router.push(`/debatt/${body.debateId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page sf__prose">
        <h1>Ny debatt</h1>
        {readOnly ? (
          <p>Debatter läggs in i den lokala versionen. Vill du att en debatt granskas, <a href="/granska">begär granskning</a>.</p>
        ) : (
          <>
            <p>
              Klistra in en utskrift av en tv- eller radiodebatt. Varje inlägg börjar på en ny rad med talarens namn och parti, gärna med tidskod: <code>[00:12:34] Namn (S): …</code>. WebVTT med röstetiketter (<code>&lt;v Namn (M)&gt;</code>) går också. Rader utan namn hör till inlägget före. Programledare och journalister (utan parti) sparas som sammanhang men granskas inte.
            </p>
            <div className="sf__form">
              <input placeholder="Debattens namn (t.ex. SVT:s partiledardebatt)" value={f.title} onChange={(e) => set("title", e.target.value)} />
              <div className="sf__row">
                <input placeholder="Program eller kanal" value={f.outlet} onChange={(e) => set("outlet", e.target.value)} />
                <input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
              </div>
              <input type="url" placeholder="Länk till inspelningen" value={f.url} onChange={(e) => set("url", e.target.value)} />
              <textarea rows={18} placeholder={EXAMPLE} value={f.transcript} onChange={(e) => set("transcript", e.target.value)} />
              <button className="btn btn--primary" disabled={busy || !f.title.trim() || !f.date || !f.transcript.trim()} onClick={save}>
                {busy ? "Sparar…" : "Spara debatten"}
              </button>
              {error && <p className="sf__error">{error}</p>}
            </div>
            <p className="small muted">Utskriften sparas lokalt. Den publika sidan visar bara de meningar som innehåller ett granskat uttalande, med länk till inspelningen.</p>
          </>
        )}
      </main>
    </div>
  );
}
