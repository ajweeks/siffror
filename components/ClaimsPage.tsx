"use client";

import { useEffect, useMemo, useState } from "react";
import type { Evidence, TextSource } from "@/lib/types";
import { VERDICT_LABEL } from "@/lib/types";
import { BASIS_LABEL, PARTIES, TOPIC_LABEL, VERDICT_ORDER, withoutParty } from "@/lib/ui";
import type { SpendSummary } from "@/lib/db";
import { dateSv } from "@/lib/ui";
import { ClaimCard, type Label } from "./ClaimCard";

const usd = (n: number) => `${n.toLocaleString("sv-SE", { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 3 : 2 })} USD`;
import { Nav } from "./Nav";
import { VerdictCounts } from "./VerdictPill";

interface Row {
  evidence: Evidence;
  runCreatedAt: number;
  party: string;
  speaker: string;
  date: string;
  heading: string;
  url: string;
  source?: TextSource;
}

export function ClaimsPage({ readOnly = false }: { readOnly?: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [labels, setLabels] = useState<Map<string, Label>>(new Map());
  const [f, setF] = useState({ q: "", verdict: "", topic: "", party: "", basis: "", errorType: "", labelled: "", review: "", current: "" });
  const [active, setActive] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [spend, setSpend] = useState<SpendSummary | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    fetch("/api/claims?limit=5000")
      .then((r) => r.json())
      .then((body: { claims: Row[]; labels: Label[]; spend?: SpendSummary }) => {
        setRows(body.claims);
        setSpend(body.spend ?? null);
        setLabels(new Map(body.labels.map((l) => [l.claimId, l])));
        // A link from the speech view ("Hela underlaget") opens that claim.
        const claim = new URLSearchParams(location.search).get("claim");
        if (claim && body.claims.some((r) => r.evidence.claim.claimId === claim)) {
          setActive(claim);
          setTimeout(() => document.getElementById(`card-${claim}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 100);
        }
      })
      .catch(() => setError("Kunde inte läsa påståendena."));
  }, []);

  const shown = useMemo(() => {
    const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
    return (rows ?? []).filter((r) => {
      const e = r.evidence;
      if (f.verdict && (e.verdict ?? "ingen") !== f.verdict) return false;
      if (f.topic && e.claim.topic !== f.topic) return false;
      if (f.party && r.party !== f.party) return false;
      if (f.basis && e.basis !== f.basis) return false;
      if (f.current === "aktuella" && e.stale) return false;
      if (f.current === "inaktuella" && !e.stale) return false;
      if (f.review === "ingen" ? !!e.review : f.review && e.review?.outcome !== f.review) return false;
      if (f.errorType && e.comparison?.errorType !== f.errorType) return false;
      if (f.labelled === "ja" && !labels.has(e.claim.claimId)) return false;
      if (f.labelled === "nej" && labels.has(e.claim.claimId)) return false;
      if (words.length) {
        const hay = `${e.claim.quote} ${e.claim.quantitySv} ${e.claim.populationSv} ${r.speaker} ${r.heading} ${e.computation?.tableLabel ?? ""}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }, [rows, f, labels]);

  const staleCount = useMemo(() => (rows ?? []).filter((r) => r.evidence.stale).length, [rows]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    // Stale verdicts (older rules) aren't current findings, so they stay out of the counts.
    for (const r of shown) if (!r.evidence.stale) c[r.evidence.verdict ?? "ingen"] = (c[r.evidence.verdict ?? "ingen"] ?? 0) + 1;
    return c;
  }, [shown]);

  const byParty = useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    for (const r of shown) {
      if (r.evidence.stale) continue;
      const p = r.party || "–";
      m[p] ??= {};
      m[p][r.evidence.verdict ?? "ingen"] = (m[p][r.evidence.verdict ?? "ingen"] ?? 0) + 1;
    }
    return m;
  }, [shown]);

  const saveLabel = async (claimId: string, verdict: string, errorType: string, rationale: string) => {
    const row = rows?.find((r) => r.evidence.claim.claimId === claimId);
    const evidenceUrl = `${location.origin}/texter?id=${encodeURIComponent(row?.evidence.claim.speechId ?? "")}&claim=${claimId}`;
    const res = await fetch("/api/labels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ claimId, verdict, errorType: errorType || null, rationale, evidenceUrl }) });
    if (!res.ok) return setError("Kunde inte spara bedömningen.");
    setLabels((prev) => new Map(prev).set(claimId, { claimId, labeller: "granskare", verdict, errorType: errorType || null, rationale }));
  };

  const exportRows = (format: "json" | "csv") => {
    const data = shown.map((r) => ({ ...r, label: labels.get(r.evidence.claim.claimId) ?? null }));
    let blob: Blob;
    if (format === "json") blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
    else {
      const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
      const head = ["claim_id", "speech_id", "date", "party", "speaker", "heading", "quote", "number", "quantity", "population", "period", "type", "topic", "verdict", "basis", "error_type", "source_value", "table", "explanation", "label_verdict", "label_error_type", "label_rationale"];
      const lines = data.map((r) => {
        const e = r.evidence;
        return [e.claim.claimId, e.claim.speechId, r.date, r.party, r.speaker, r.heading, e.claim.quote, e.claim.numberText, e.claim.quantitySv, e.claim.populationSv, e.claim.periodSv, e.claim.claimType, e.claim.topic, e.verdict ?? "", e.basis, e.comparison?.errorType ?? "", e.computation?.result ?? "", e.computation?.tableId ?? "", e.comparison?.explanationSv ?? e.reasonSv ?? "", r.label?.verdict ?? "", r.label?.errorType ?? "", r.label?.rationale ?? ""].map(cell).join(",");
      });
      blob = new Blob(["﻿" + [head.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pastaenden-${new Date().toISOString().slice(0, 10)}.${format}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page">
        <header className="sf__head">
          <div>
            <h1>Alla kontrollerade påståenden</h1>
            <div className="sf__sub">{rows === null ? "Läser…" : `${shown.length} av ${rows.length} påståenden`}</div>
            {spend && spend.runs > 0 && (
              <div
                className="sf__sub"
                title={`Summan av alla sparade körningar sedan ${dateSv(spend.firstRunAt ?? Date.now())}, enligt leverantörernas listpriser.${spend.estimatedRuns ? ` ${spend.estimatedRuns} körningar saknar slutsumma och är uppskattade utan extraktionskostnad.` : ""} Pilotextraktioner och baslinjer som inte sparats som körningar ingår inte.`}
              >
                Kostnad hittills: {usd(spend.costUsd)} för {spend.runs} körningar och {spend.claims} kontrollerade påståenden ({usd(spend.claims ? spend.costUsd / spend.claims : 0)} per påstående)
                {spend.archived.runs > 0 && `, varav ${usd(spend.archived.costUsd)} för ${spend.archived.runs} körningar som tagits bort`}
              </div>
            )}
          </div>
          <span className="spacer" />
          <button className="btn btn--small" onClick={() => exportRows("csv")}>
            Exportera CSV
          </button>
          <button className="btn btn--small" onClick={() => exportRows("json")}>
            Exportera JSON
          </button>
        </header>
        <div className="sf__filters">
          <input placeholder="Sök i citat, storhet, talare, debatt…" value={f.q} onChange={(e) => set("q", e.target.value)} />
          <select value={f.verdict} onChange={(e) => set("verdict", e.target.value)}>
            <option value="">Alla bedömningar</option>
            {VERDICT_ORDER.map((v) => (
              <option key={v} value={v}>
                {VERDICT_LABEL[v]}
              </option>
            ))}
            <option value="ingen">Ingen bedömning</option>
          </select>
          <select value={f.basis} onChange={(e) => set("basis", e.target.value)}>
            <option value="">Alla underlag</option>
            {Object.entries(BASIS_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select value={f.topic} onChange={(e) => set("topic", e.target.value)}>
            <option value="">Alla ämnen</option>
            {Object.entries(TOPIC_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select value={f.party} onChange={(e) => set("party", e.target.value)}>
            <option value="">Alla partier</option>
            {PARTIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select value={f.review} onChange={(e) => set("review", e.target.value)} aria-label="Andra granskning">
            <option value="">All granskning</option>
            <option value="bekräftad">Fel bekräftat</option>
            <option value="underkänd">Fel underkänt</option>
            <option value="osäker">Fel ej bekräftat</option>
            <option value="ingen">Inte granskade</option>
          </select>
          {staleCount > 0 && (
            <select value={f.current} onChange={(e) => set("current", e.target.value)} aria-label="Aktualitet">
              <option value="">Aktuella och inaktuella</option>
              <option value="aktuella">Bara aktuella</option>
              <option value="inaktuella">Bara inaktuella ({staleCount})</option>
            </select>
          )}
          <select value={f.labelled} onChange={(e) => set("labelled", e.target.value)}>
            <option value="">Granskade och ogranskade</option>
            <option value="ja">Bara granskade</option>
            <option value="nej">Bara ogranskade</option>
          </select>
        </div>
        <div className="sf__status">
          <VerdictCounts counts={counts} order={[...VERDICT_ORDER, "ingen"]} />
        </div>
        {Object.keys(byParty).length > 1 && (
          <table className="sf__table">
            <thead>
              <tr>
                <th>Parti</th>
                {VERDICT_ORDER.map((v) => (
                  <th key={v} className={`v-${v}`}>
                    {VERDICT_LABEL[v]}
                  </th>
                ))}
                <th>Totalt</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(byParty)
                .sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0))
                .map(([p, c]) => (
                  <tr key={p}>
                    <td>
                      <span className={`party party--${p}`}>{p}</span>
                    </td>
                    {VERDICT_ORDER.map((v) => (
                      <td key={v}>{c[v] ?? ""}</td>
                    ))}
                    <td>{Object.values(c).reduce((x, y) => x + y, 0)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
        <p className="small muted">Fördelningen per parti speglar vilka anföranden som råkat bli kontrollerade, inte partiernas pålitlighet. Rangordna inte partier på detta underlag.</p>
        {error && <div className="sf__error">{error}</div>}
        <div className="sf__cards sf__cards--wide">
          {shown.map((r) => (
            <ClaimCard
              key={r.evidence.claim.claimId}
              ev={r.evidence}
              active={active === r.evidence.claim.claimId}
              label={labels.get(r.evidence.claim.claimId)}
              showSpeaker={{ speaker: withoutParty(r.speaker) || "Okänd talare", party: r.party, date: r.date, speechId: r.evidence.claim.speechId, source: r.source }}
              onSelect={setActive}
              onLabel={readOnly ? undefined : saveLabel}
            />
          ))}
          {rows && !shown.length && <p className="muted">Inga påståenden matchar filtren.</p>}
        </div>
      </main>
    </div>
  );
}
