// Server-rendered pieces of the public record: statement rows, a party's or person's summary, and
// the party table. Shares are shown only from MIN_CHECKED_FOR_RATES checked statements, in the
// order "stämmer, ifrågasatt, stämmer inte", and rhetoric is never added up per party or person:
// the record is about statements, not a ranking of who lies.

import Link from "next/link";
import type { RecordRow, Tally } from "@/lib/repository";
import { MIN_CHECKED_FOR_RATES, personKey } from "@/lib/repository";
import { TECHNIQUE_LABEL, TEXT_KIND_LABEL, VERDICT_LABEL } from "@/lib/types";
import { Meta } from "./Meta";
import { Rich } from "./Rich";

/** Verdicts that say something: a source settled the statement, or a move was confirmed. Lists show these. */
export const SETTLED: ReadonlySet<string> = new Set([
  "stämmer",
  "stämmer_ungefär",
  "stämmer_inte",
  "vilseledande",
  "ifrågasatt",
  "retorik",
]);
export const settled = (r: RecordRow) => !!r.verdict && SETTLED.has(r.verdict);

export const textPath = (speechId: string, claimId?: string) =>
  `/texter?id=${encodeURIComponent(speechId)}${claimId ? `&claim=${claimId}` : ""}`;

/** Where a statement was made: "Debattartikel i DN", or the Riksdag. */
export function whereLabel(r: Pick<RecordRow, "source">): string {
  if (!r.source) return "Riksdagen";
  return `${TEXT_KIND_LABEL[r.source.kind]}${r.source.outlet ? ` i ${r.source.outlet}` : ""}`;
}

export const nameOf = (speaker: string) =>
  speaker.replace(/\s*\([^)]*\)\s*$/, "");

export function PartyChip({ party }: { party: string }) {
  if (!party || party === "-") return null;
  return <span className={`party party--${party}`}>{party}</span>;
}

/** One checked statement: verdict, quote, who and where, and the reason in one sentence. */
export function StatementRow({
  r,
  showWho = true,
}: {
  r: RecordRow;
  showWho?: boolean;
}) {
  const c = r.evidence.claim;
  const v = r.verdict;
  const technique =
    c.kind === "retorik" && c.rhetoric
      ? TECHNIQUE_LABEL[c.rhetoric.technique].label
      : null;
  const why =
    r.evidence.basis === "webb" && r.evidence.web
      ? r.evidence.web.summarySv
      : (r.evidence.comparison?.explanationSv ?? r.evidence.reasonSv ?? "");
  return (
    <li className={`rec__row v-${v ?? "pending"}`}>
      <div className="rec__top">
        <span className={`pill v-${v ?? "pending"}`}>
          {v ? VERDICT_LABEL[v] : "Ingen bedömning"}
        </span>
        {technique && <span className="tag">{technique}</span>}
        {r.labelled && <span className="tag">Granskad av människa</span>}
        <Meta
          className="muted"
          items={[
            showWho && (
              <span key="w" className="rec__who">
                <Link href={`/personer/${personKey(r.speaker)}`}>
                  {nameOf(r.speaker)}
                </Link>{" "}
                <PartyChip party={r.party} />
              </span>
            ),
            whereLabel(r),
            r.date,
          ]}
        />
      </div>
      <Link className="rec__quote" href={textPath(c.speechId, c.claimId)}>
        ”{c.quote}”
      </Link>
      {why && <p className="rec__why"><Rich text={firstSentence(why)} /></p>}
    </li>
  );
}

function firstSentence(text: string): string {
  text = text.replace(/\*\*/g, "");
  const m = text.match(/^.+?[.!?](?=\s+[A-ZÅÄÖ0-9"”(]|$)/s);
  return (m ? m[0] : text).trim();
}

const pct = (x: number) => `${Math.round(100 * x)} %`;

/**
 * A party's or person's record in one or two sentences. Below the minimum only the counts of what
 * was looked at are given; from it, how the checked statements came out.
 */
export function Summary({ t }: { t: Tally }) {
  if (!t.statements) return <p className="muted">Inget granskat ännu.</p>;
  return (
    <div className="rec__summary">
      <p>
        {t.statements} granskade uttalanden i {t.texts}{" "}
        {t.texts === 1 ? "text" : "texter"}, varav {t.checked} gick att
        kontrollera mot en källa.
      </p>
      {t.rates ? (
        <p>
          Av dem stämde {t.correct} ({pct(t.rates.correct)}), {t.disputed}{" "}
          ifrågasattes ({pct(t.rates.disputed)}) och {t.errors} stämde inte (
          {pct(t.rates.errors)}).
        </p>
      ) : (
        <p className="muted">
          Andelar visas från {MIN_CHECKED_FOR_RATES} kontrollerade uttalanden.
        </p>
      )}
    </div>
  );
}

/** The party (or person) table: what was checked, and shares only where there is enough. */
export function TallyTable({
  rows,
  label,
  nameOf,
  hrefOf,
}: {
  rows: (Tally & { key: string })[];
  label: string;
  nameOf: (k: string) => React.ReactNode;
  hrefOf: (k: string) => string;
}) {
  return (
    <div className="rec__scroll">
      <table className="rec__table">
        <thead>
          <tr>
            <th scope="col">{label}</th>
            <th scope="col" className="num">
              Granskade
            </th>
            <th scope="col" className="num">
              Kontrollerade
            </th>
            <th scope="col" className="num">
              Stämmer
            </th>
            <th scope="col" className="num">
              Ifrågasatta
            </th>
            <th scope="col" className="num">
              Stämmer inte
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">
                <Link href={hrefOf(r.key)}>{nameOf(r.key)}</Link>
              </th>
              <td className="num">{r.statements}</td>
              <td className="num">{r.checked}</td>
              {r.rates ? (
                <>
                  <td className="num">{pct(r.rates.correct)}</td>
                  <td className="num">{pct(r.rates.disputed)}</td>
                  <td className="num">{pct(r.rates.errors)}</td>
                </>
              ) : (
                <td colSpan={3} className="num muted">
                  För få för andelar
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const RATE_NOTE = `Andelar visas från ${MIN_CHECKED_FOR_RATES} kontrollerade uttalanden. De beskriver de texter som har granskats, inte allt som har sagts.`;
