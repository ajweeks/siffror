"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { numberInQuote } from "@/lib/claimSpan";
import { formatStatedSv, formatSv } from "@/lib/numbers";
import type { ErrorType, Evidence, TextSource, Verdict, WebCheck } from "@/lib/types";
import { isHttpUrl, withTextFragment } from "litmus/lib/links";
import { CLAIM_KIND_LABEL, ERROR_LABEL, TECHNIQUE_LABEL, VERDICT_LABEL, VERDICTS } from "@/lib/types";
import { BASIS_LABEL, TOPIC_LABEL, TYPE_LABEL, verdictClass, withoutParty } from "@/lib/ui";
import { sourceLinks } from "@/lib/sourceLinks";
import { FeedbackForm } from "./FeedbackForm";
import { SourceTag } from "./SourceTag";
import { VerdictPill } from "./VerdictPill";
import { Meta } from "./Meta";
import { Rich } from "./Rich";
import { LinkIcon } from "./LinkIcon";

export interface Label {
  claimId: string;
  labeller: string;
  verdict: string;
  errorType: string | null;
  rationale: string;
}

interface Related {
  evidence: Evidence;
  party: string;
  speaker: string;
  date: string;
  heading: string;
  match: "cell" | "quantity";
}

const REVIEW_LABEL = { bekräftad: "Felet bekräftades", underkänd: "Felet underkändes", osäker: "Felet kunde inte bekräftas" } as const;

/**
 * A link that opens the source where the quote is: the PDF page, or the quote highlighted on a web
 * page (a text fragment). Only quotes found on the page get a fragment, so the link never promises
 * text that isn't there.
 */
function quoteLink(s: WebCheck["sources"][number]): string {
  if (!isHttpUrl(s.url)) return "#";
  if (s.page) return `${s.url.split("#")[0]}#page=${s.page}`;
  if (s.quote && s.quoteVerified) return withTextFragment(s.url, s.quote);
  return s.url;
}

const hostname = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const StaleTag = () => (
  <span className="tag tag--stale" title="Bedömningen gjordes med äldre regler och behöver kontrolleras igen. Den räknas inte som ett fel.">
    Inaktuell, kontrollera igen
  </span>
);

/** The first sentence of an explanation, for the compact card. */
/** An error type is only shown while the verdict still accuses the speaker (not after the second check withdrew it). */
const isError = (ev: Evidence) => ev.verdict === "stämmer_inte" || ev.verdict === "vilseledande";

export function firstSentence(text: string): string {
  const m = text.match(/^.+?[.!?](?=\s+[A-ZÅÄÖ0-9"”(]|$)/s);
  return (m ? m[0] : text).trim();
}

/** The quote with the claim's own number emphasized, since one sentence can hold several claims. */
function Quote({ claim }: { claim: Evidence["claim"] }) {
  const at = numberInQuote(claim);
  if (!at) return <div className="sfc__quote">”{claim.quote}”</div>;
  return (
    <div className="sfc__quote">
      ”{claim.quote.slice(0, at[0])}
      <span className="sfc__num">{claim.quote.slice(at[0], at[1])}</span>
      {claim.quote.slice(at[1])}”
    </div>
  );
}

/** Readers' objections to a verdict, as the cards show them. */
export interface Contest {
  open: number;
  fixed: number;
  dismissed: number;
}

/** A tag saying how many readers object to the verdict, and what came of it. */
export function ContestTag({ contest }: { contest?: Contest }) {
  if (!contest) return null;
  const total = contest.open + contest.fixed + contest.dismissed;
  if (!total) return null;
  const parts = [contest.open ? `${contest.open} öppna` : "", contest.fixed ? `${contest.fixed} har lett till ändring` : "", contest.dismissed ? `${contest.dismissed} avfärdade` : ""].filter(Boolean).join(", ");
  return (
    <span className="tag tag--contest" title={`Läsare har invänt mot bedömningen: ${parts}.`}>
      {total === 1 ? "1 invändning" : `${total} invändningar`}
    </span>
  );
}

/** The opposite statement from another speaker in the same debate; both were checked together. */
export function CounterpartNote({ ev }: { ev: Evidence }) {
  const o = ev.counterpart;
  if (!o) return null;
  const quote = o.quote.length > 160 ? `${o.quote.slice(0, 157).trimEnd()}…` : o.quote;
  return (
    <p className="sfc__counter">
      {o.speaker} ({o.party}) säger emot i samma debatt: ”{quote}” Båda kontrollerades mot samma källor.{" "}
      <Link href={`/claims?claim=${o.claimId}`} onClick={(e) => e.stopPropagation()}>
        Den bedömningen
      </Link>
    </p>
  );
}

/** What was said, by kind: a figure, a statement of fact, or a rhetorical move. */
function Said({ claim, stated }: { claim: Evidence["claim"]; stated: string }) {
  if (claim.kind === "retorik" && claim.rhetoric) {
    const t = TECHNIQUE_LABEL[claim.rhetoric.technique];
    return (
      <span title={t.definition}>
        <b>{t.label}</b>
        {claim.rhetoric.targetSv ? <span className="muted">, riktat mot {claim.rhetoric.targetSv}</span> : null}
      </span>
    );
  }
  if (claim.kind === "påstående") return <span>Påstår: {claim.quantitySv}</span>;
  return (
    <span>
      Sa <b>{stated}</b>
    </span>
  );
}

const isNumeric = (c: Evidence["claim"]) => !c.kind || c.kind === "statistik" || c.kind === "förslag";

/**
 * The speech view's card: the verdict, the claim, the two figures with a link to the source,
 * and one sentence. Everything else (query, trace, model, cost, labels) is in the claims database.
 */
export function CompactClaimCard({ ev, active, label, contest, onSelect }: { ev: Evidence; active: boolean; label: Label | undefined; contest?: Contest; onSelect: (id: string | null) => void }) {
  const c = ev.claim;
  const stated = c.stated ? formatStatedSv(c.stated, 2) : c.numberText;
  const computed = ev.computation ? formatSv(ev.computation.result, ev.computation.resultUnit, 2) : null;
  const explanation = ev.basis === "webb" && ev.web ? ev.web.summarySv : (ev.comparison?.explanationSv ?? ev.reasonSv ?? (ev.stage === "error" ? ev.error : null));
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const [reporting, setReporting] = useState(false);
  return (
    <div id={`card-${c.claimId}`} className={`sfc sfc--compact ${verdictClass(ev)}${active ? " is-active" : ""}`} onClick={() => onSelect(active ? null : c.claimId)}>
      <div className="sfc__head">
        <VerdictPill ev={ev} />
        {ev.stale && <StaleTag />}
        {!ev.stale && ev.comparison?.errorType && isError(ev) && <span className="tag tag--err">{ERROR_LABEL[ev.comparison.errorType]}</span>}
        {ev.basis === "webb" && <span className="tag tag--basis-webb">{BASIS_LABEL.webb}</span>}
        {ev.basis === "dokument" && <span className="tag tag--basis-dokument">{BASIS_LABEL.dokument}</span>}
        {ev.review?.outcome === "bekräftad" && (
          <span className="tag tag--reviewed" title={c.kind === "retorik" ? "En andra, starkare modell har prövat om avsnittet kan läsas som ett hederligt argument och bekräftat markeringen." : "En andra, starkare modell har prövat om talaren kan ha rätt och bekräftat felet."}>
            Dubbelkontrollerad
          </span>
        )}
        {label && <span className="tag tag--human">Granskad: {VERDICT_LABEL[label.verdict as Verdict] ?? label.verdict}</span>}
        <ContestTag contest={contest} />
      </div>
      <Quote claim={c} />
      <div className="sfc__line">
        <Said claim={c} stated={stated} />
        {computed && (
          <span>
            {ev.computation!.sourceShort} <b>{computed}</b>{" "}
            <a href={sourceLinks(ev.computation!).data ?? sourceLinks(ev.computation!).table} target="_blank" rel="noreferrer noopener" onClick={stop} title={ev.computation!.tableLabel}>
              {sourceLinks(ev.computation!).data ? `siffrorna hos ${ev.computation!.sourceShort}` : "tabellen"}<LinkIcon />
            </a>
          </span>
        )}
        {ev.proposal?.found && (
          <span>
            {ev.proposal.found.typeSv.toLowerCase()} <b>{formatSv(ev.proposal.found.value, ev.proposal.found.unit, 2)}</b>{" "}
            <a href={ev.proposal.found.url} target="_blank" rel="noreferrer noopener" onClick={stop} title={`${ev.proposal.found.title}: "${ev.proposal.found.quote}"`}>
              dokumentet<LinkIcon />
            </a>
          </span>
        )}
        {ev.basis === "webb" &&
          ev.web?.sources.slice(0, 2).map((s) => (
            <a key={s.url} href={quoteLink(s)} target="_blank" rel="noreferrer noopener" onClick={stop} className="src" title={s.quote || undefined}>
              {hostname(s.url)}
              {s.page ? `, s. ${s.page}` : ""}<LinkIcon />
            </a>
          ))}
      </div>
      {explanation && <p className="sfc__expl"><Rich text={firstSentence(explanation)} /></p>}
      <CounterpartNote ev={ev} />
      {(ev.stage === "done" || ev.stage === "error") && (
        <div className="sfc__actions">
          <Link href={`/claims?claim=${c.claimId}`} onClick={stop}>
            Hela underlaget
          </Link>
          {!reporting && (
            <button
              type="button"
              className="sf__clear"
              onClick={(e) => {
                e.stopPropagation();
                setReporting(true);
              }}
            >
              Invänd mot bedömningen
            </button>
          )}
        </div>
      )}
      {reporting && <FeedbackForm claimId={c.claimId} speechId={c.speechId} onDone={() => setReporting(false)} />}
    </div>
  );
}

/** The claims database's card: everything the pipeline recorded, and (unless read-only) the reviewer's form. */
export function ClaimCard({
  ev,
  active,
  label,
  showSpeaker,
  onSelect,
  onLabel,
}: {
  ev: Evidence;
  active: boolean;
  label: Label | undefined;
  /** For the claims page: who said it. */
  showSpeaker?: { speaker: string; party: string; date: string; speechId: string; source?: TextSource };
  onSelect: (id: string | null) => void;
  /** Omitted in read-only mode, which hides the form. */
  onLabel?: (claimId: string, verdict: string, errorType: string, rationale: string) => void;
}) {
  const c = ev.claim;
  const done = ev.stage === "done" || ev.stage === "error";
  const [lv, setLv] = useState(label?.verdict ?? ev.verdict ?? "");
  const [le, setLe] = useState(label?.errorType ?? ev.comparison?.errorType ?? "");
  const [lr, setLr] = useState(label?.rationale ?? "");
  const [related, setRelated] = useState<Related[] | null>(null);
  useEffect(() => {
    if (label) {
      setLv(label.verdict);
      setLe(label.errorType ?? "");
      setLr(label.rationale);
    } else if (done) {
      setLv(ev.verdict ?? "");
      setLe(ev.comparison?.errorType ?? "");
    }
  }, [label, done, ev.verdict, ev.comparison?.errorType]);
  useEffect(() => {
    if (!active || !done || related) return;
    fetch(`/api/claims/${c.claimId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { related?: Related[] } | null) => setRelated(body?.related ?? []))
      .catch(() => setRelated([]));
  }, [active, done, related, c.claimId]);

  const stated = c.stated ? formatStatedSv(c.stated, 2) : c.numberText;
  const computed = ev.computation ? formatSv(ev.computation.result, ev.computation.resultUnit, 2) : null;
  const chosenFrom = ev.query?.selection.find((s) => s.valueCodes.length === 2)?.valueCodes[0];
  // A web-based verdict explains itself; a computed one shows the comparison; otherwise the reason nothing was computed.
  const explanation = ev.basis === "webb" && ev.web ? ev.web.summarySv : (ev.comparison?.explanationSv ?? ev.reasonSv);

  return (
    <div id={`card-${c.claimId}`} className={`sfc ${verdictClass(ev)}${active ? " is-active" : ""}`} onClick={() => onSelect(active ? null : c.claimId)}>
      <div className="sfc__head">
        <VerdictPill ev={ev} />
        {ev.stale && <StaleTag />}
        {ev.comparison?.errorType && isError(ev) && <span className="tag tag--err">{ERROR_LABEL[ev.comparison.errorType]}</span>}
        {done && ev.verdict && ev.verdict !== "ej_kontrollerbar" && ev.verdict !== "annan_källa" && (
          <span className={`tag tag--basis-${ev.basis}`} title={ev.basis === "beräknad" ? "Siffran är hämtad ur en tabell och beräknad av programkod" : ev.basis === "dokument" ? "Siffran är kopierad ur förslagsställarens motion eller proposition och jämförd av programkod" : "Modellen läste betrodda webbsidor; ingen beräkning"}>
            {BASIS_LABEL[ev.basis]}
            {ev.computation ? `, ${ev.computation.sourceShort}` : ""}
          </span>
        )}
        {isNumeric(c) ? (
          <>
            <span className="tag">{TOPIC_LABEL[c.topic] ?? c.topic}</span>
            <span className="tag">{TYPE_LABEL[c.claimType] ?? c.claimType}</span>
          </>
        ) : (
          <span className="tag">{CLAIM_KIND_LABEL[c.kind!]}</span>
        )}
        {label && <span className="tag tag--human">Granskad: {VERDICT_LABEL[label.verdict as Verdict] ?? label.verdict}</span>}
      </div>
      {showSpeaker && (
        <div className="sfc__who">
          {withoutParty(showSpeaker.speaker)} <span className={`party party--${showSpeaker.party}`}>{showSpeaker.party}</span> <SourceTag source={showSpeaker.source} /> <span className="muted">{showSpeaker.date}</span>
          <Link className="sfc__back" href={`/texter?id=${encodeURIComponent(showSpeaker.speechId)}&claim=${c.claimId}`} onClick={(e) => e.stopPropagation()}>
            Läs påståendet i {showSpeaker.source ? "texten" : "anförandet"}
          </Link>
        </div>
      )}
      <Quote claim={c} />
      {!isNumeric(c) && (
        <dl className="sfc__nums">
          <dt>{c.kind === "retorik" ? "Grepp" : "Påstående"}</dt>
          <dd>
            <Said claim={c} stated={stated} />
            {c.kind === "retorik" && c.rhetoric && <div className="muted">{TECHNIQUE_LABEL[c.rhetoric.technique].definition}</div>}
          </dd>
        </dl>
      )}
      <dl className="sfc__nums" hidden={!isNumeric(c)}>
        <dt>Talaren</dt>
        <dd>
          <b>{stated}</b>
          {c.stated && c.stated.modifier !== "exakt" ? ` (${c.stated.modifier})` : ""} <span className="muted">
            {c.kind === "förslag" ? `förslag${c.proposerSv && c.proposerSv !== "okänd" ? ` av ${c.proposerSv}` : ""}: ${c.quantitySv}, ${c.periodSv}` : `${c.quantitySv}, ${c.populationSv}, ${c.periodSv}`}
            {c.comparisonPeriodSv ? ` (från ${c.comparisonPeriodSv})` : ""}
          </span>
        </dd>
        {computed && (
          <>
            <dt>{ev.computation!.sourceShort}</dt>
            <dd>
              <b>{computed}</b>{" "}
              <a href={sourceLinks(ev.computation!).data ?? sourceLinks(ev.computation!).table} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>
                {sourceLinks(ev.computation!).data ? `Visa siffrorna hos ${ev.computation!.sourceShort}` : `Tabellen hos ${ev.computation!.sourceShort}`}<LinkIcon />
              </a>
            </dd>
          </>
        )}
        {ev.proposal?.found && (
          <>
            <dt>{ev.proposal.found.typeSv}</dt>
            <dd>
              <b>{formatSv(ev.proposal.found.value, ev.proposal.found.unit, 2)}</b>{" "}
              <a href={ev.proposal.found.url} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>
                {ev.proposal.found.designation.split(",")[0]}<LinkIcon />
              </a>
            </dd>
          </>
        )}
        {ev.basis === "webb" && ev.web && (
          <>
            <dt>Webben</dt>
            <dd>
              <Rich text={ev.web.correctionSv || ev.web.summarySv} />{" "}
              {ev.web.sources.map((s) => (
                <a key={s.url} href={quoteLink(s)} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()} className="src" title={s.quote || undefined}>
                  {hostname(s.url)}
                  {s.page ? `, s. ${s.page}` : ""}
                </a>
              ))}
            </dd>
          </>
        )}
      </dl>
      {explanation && <p className="sfc__expl"><Rich text={explanation} /></p>}
      <CounterpartNote ev={ev} />
      {ev.error && !ev.reasonSv && <p className="sfc__expl warn">{ev.error}</p>}

      {active && (
        <div className="sfc__detail" onClick={(e) => e.stopPropagation()}>
          {ev.query && ev.computation && (
            <>
              <h4>Källa</h4>
              <p className="small">
                {ev.computation.tableLabel}{" "}
                <span className="muted">
                  ({ev.computation.sourceShort} {ev.computation.tableId.replace(/^[a-z]+:/, "")}
                  {ev.computation.tableUpdated ? `, uppdaterad ${ev.computation.tableUpdated.slice(0, 10)}` : ""}, hämtad {ev.computation.retrievedAt.slice(0, 10)})
                </span>
              </p>
              <p className="small sfc__links">
                {sourceLinks(ev.computation).data && (
                  <a href={sourceLinks(ev.computation).data!} target="_blank" rel="noreferrer noopener">
                    Visa exakt de siffror som användes<LinkIcon />
                  </a>
                )}
                <a href={sourceLinks(ev.computation).table} target="_blank" rel="noreferrer noopener">
                  Öppna tabellen hos {ev.computation.sourceShort}<LinkIcon />
                </a>
              </p>
              <h4>Beräkning</h4>
              <ul className="small sfc__calc">
                {ev.computation.traceSv.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <p className="small muted">Räknat av programkod ur cellerna ovan. Språkmodellen väljer bara tabell och celler; den räknar aldrig.</p>
              {ev.query.reasoningSv && (
                <p className="small">
                  <span className="muted">Varför den här tabellen: </span>
                  {ev.query.reasoningSv}
                </p>
              )}
              {ev.query.metadataNotesSv.length > 0 && <p className="small muted">{ev.query.metadataNotesSv.join("; ")}</p>}
            </>
          )}
          {ev.query && !ev.computation && ev.query.reasoningSv && <p className="small">{ev.query.reasoningSv}</p>}
          {ev.computation && !ev.query && (
            <>
              <h4>Beräkning</h4>
              <ul className="small sfc__calc">
                {ev.computation.traceSv.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </>
          )}
          {ev.proposal && (
            <>
              <h4>Riksdagsdokument ({ev.proposal.model})</h4>
              {ev.proposal.found && (
                <>
                  <p className="small">
                    <a href={ev.proposal.found.url} target="_blank" rel="noreferrer noopener">
                      {ev.proposal.found.typeSv} {ev.proposal.found.designation}: {ev.proposal.found.title}<LinkIcon />
                    </a>{" "}
                    <span className="muted">({ev.proposal.found.date})</span>
                  </p>
                  <blockquote className="small">{ev.proposal.found.quote}</blockquote>
                  <p className="small">
                    &quot;{ev.proposal.found.figureText}&quot;
                    {ev.proposal.found.scale !== 1 ? ` × ${formatSv(ev.proposal.found.scale, "antal")} (tabellens rubrik)` : ""} = {formatSv(ev.proposal.found.value, ev.proposal.found.unit, 2)}
                    {ev.proposal.found.actorSv ? `. Förslagsställare: ${ev.proposal.found.actorSv}` : ""}
                    {ev.proposal.found.scopeSv ? `. ${ev.proposal.found.scopeSv}` : ""}
                  </p>
                  <p className="small muted">Citatet är kontrollerat ordagrant mot dokumentet och siffran jämförd av programkod. Språkmodellen pekar bara ut avsnittet.</p>
                </>
              )}
              {ev.proposal.reasoningSv && <p className="small">{ev.proposal.reasoningSv}</p>}
              {ev.proposal.documents.length > 0 && (
                <details className="small">
                  <summary>{ev.proposal.documents.length} dokument genomsökta</summary>
                  <ul>
                    {ev.proposal.documents.map((d) => (
                      <li key={d.dokId}>
                        <a href={d.url} target="_blank" rel="noreferrer noopener">
                          {d.typeSv} {d.designation}: {d.title}
                        </a>{" "}
                        <span className="muted">{d.date}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {ev.web && (
            <>
              <h4>Webbkontroll ({ev.web.model}, {ev.web.searches} sökningar, säkerhet {Math.round(ev.web.confidence * 100)} %)</h4>
              <p className="small"><Rich text={ev.web.summarySv} /></p>
              {ev.web.correctionSv && <p className="small">Rättelse: <Rich text={ev.web.correctionSv} /></p>}
              <ul className="small sources">
                {ev.web.sources.map((s) => (
                  <li key={s.url} className={`stance--${s.stance}`}>
                    <a href={quoteLink(s)} target="_blank" rel="noreferrer noopener">
                      {s.title || hostname(s.url)}
                      {s.page ? ` (s. ${s.page})` : ""}
                    </a>{" "}
                    <span className="muted">{hostname(s.url)}</span>
                    {!s.retrieved && <span className="warn"> (inte från sökningen)</span>}
                    {s.quote && <blockquote>{s.quote}</blockquote>}
                    {s.quote && s.quoteVerified === false && <span className="small warn">Citatet är sökmotorns utdrag ur sidan; modellens eget citat kunde inte hittas där.</span>}
                    {!s.quote && s.retrieved && <span className="small warn">Inget citat kunde bekräftas på sidan.</span>}
                  </li>
                ))}
              </ul>
              <p className="small muted">Domen bygger på modellens läsning av sidorna ovan, inte på en beräkning. Granska källan innan du använder den.</p>
            </>
          )}
          {ev.review && (
            <>
              <h4>Andra granskning ({ev.review.model})</h4>
              <p className="small">
                <b>{REVIEW_LABEL[ev.review.outcome]}</b>
                {ev.review.outcome !== "bekräftad" && ev.verdict !== ev.review.originalVerdict && <>. Den automatiska bedömningen var {VERDICT_LABEL[ev.review.originalVerdict].toLowerCase()}</>}. <Rich text={ev.review.reasonSv} />
              </p>
              {ev.review.fairReadingSv && <p className="small">Rimligaste läsning: <Rich text={ev.review.fairReadingSv} /></p>}
              {ev.review.objectionsSv.length > 0 && (
                <ul className="small">
                  {ev.review.objectionsSv.map((o, i) => (
                    <li key={i}><Rich text={o} /></li>
                  ))}
                </ul>
              )}
              {ev.review.error && <p className="small warn">{ev.review.error}</p>}
            </>
          )}
          {ev.comparison && ev.comparison.alternatives.length > 0 && (
            <>
              <h4>Siffran matchar i stället</h4>
              <ul className="small">
                {ev.comparison.alternatives.map((a, i) => (
                  <li key={i}>
                    {a.dimensionSv}: {a.label} = {formatSv(a.value, ev.computation!.resultUnit, 2)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {ev.comparison?.sensitivity && (
            <>
              <h4>Känslighet för startperiod</h4>
              <table className="sfc__sens">
                <tbody>
                  {ev.comparison.sensitivity.map((s) => (
                    <tr key={s.fromLabel} className={s.fromLabel === chosenFrom ? "is-chosen" : ""}>
                      <td>{s.fromLabel}</td>
                      <td>{formatSv(s.result, ev.computation!.resultUnit, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {!ev.query && ev.candidates.length > 0 && (
            <>
              <h4>Kandidattabeller</h4>
              <ul className="small">
                {ev.candidates.slice(0, 6).map((t) => (
                  <li key={t.id}>
                    <span className="muted">{t.source}</span> {t.label}
                  </li>
                ))}
              </ul>
            </>
          )}
          <h4>Andra talare om samma uppgift</h4>
          {related === null ? (
            <p className="small muted">Hämtar…</p>
          ) : related.length === 0 ? (
            <p className="small muted">Inga andra kontrollerade påståenden om samma uppgift ännu.</p>
          ) : (
            <ul className="small related">
              {related.map((r) => (
                <li key={r.evidence.claim.claimId}>
                  <VerdictPill ev={r.evidence} small />{" "}
                  <Link href={`/texter?id=${encodeURIComponent(r.evidence.claim.speechId)}&claim=${r.evidence.claim.claimId}`}>
                    {withoutParty(r.speaker)}
                  </Link>{" "}
                  <span className={`party party--${r.party}`}>{r.party}</span> <span className="muted">{r.date}</span>: ”{r.evidence.claim.numberText}” — {r.evidence.claim.quantitySv}
                  {r.evidence.computation ? ` (${r.evidence.computation.sourceShort}: ${formatSv(r.evidence.computation.result, r.evidence.computation.resultUnit, 2)})` : ""}
                  <span className="muted"> ({r.match === "cell" ? "samma tabellcell" : "samma storhet"})</span>
                </li>
              ))}
            </ul>
          )}
          {c.notesSv && <p className="small muted">Extraktorn: {c.notesSv}</p>}
          <p className="small muted">
            <Meta items={[c.extractorModel, ev.query?.plannerModel, `${Math.round(ev.ms / 100) / 10} s`, `$${ev.cost.costUsd.toFixed(3)}`, c.claimId]} />
          </p>

          {/* One form per card: locally the reviewer's own label; on the published site, a reader's report. */}
          {!onLabel && (
            <details className="sfc__report">
              <summary>Invänd mot bedömningen</summary>
              <FeedbackForm claimId={c.claimId} speechId={c.speechId} />
            </details>
          )}
          {onLabel && <div className="sfc__label">
            <h4>Din bedömning</h4>
            <div className="sf__row">
              <select value={lv} onChange={(e) => setLv(e.target.value)}>
                <option value="">Bedömning…</option>
                {VERDICTS.map((v) => (
                  <option key={v} value={v}>
                    {VERDICT_LABEL[v]}
                  </option>
                ))}
              </select>
              <select value={le} onChange={(e) => setLe(e.target.value)}>
                <option value="">Feltyp (om fel)</option>
                {(Object.keys(ERROR_LABEL) as ErrorType[]).map((t) => (
                  <option key={t} value={t}>
                    {ERROR_LABEL[t]}
                  </option>
                ))}
              </select>
            </div>
            <textarea style={{ minHeight: 60 }} placeholder="Motivering med hänvisning till källan" value={lr} onChange={(e) => setLr(e.target.value)} />
            <button className="btn btn--small" disabled={!lv} onClick={() => onLabel(c.claimId, lv, le, lr)}>
              Spara bedömning
            </button>
          </div>}
        </div>
      )}
    </div>
  );
}
