import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Nav } from "@/components/Nav";
import { PartyChip, RATE_NOTE, settled, StatementRow, Summary, TallyTable } from "@/components/Record";
import { isReadOnly } from "@/lib/mode";
import { personTallies, records, tally } from "@/lib/repository";
import { PARTY_SITES } from "@/lib/sources";
import "../../siffror.css";

export const dynamic = "force-dynamic";

const PARTIES = ["S", "M", "SD", "V", "C", "KD", "MP", "L"];

export async function generateMetadata({ params }: { params: Promise<{ party: string }> }): Promise<Metadata> {
  const { party } = await params;
  return { title: PARTY_SITES[party]?.name ?? party };
}

export default async function Page({ params }: { params: Promise<{ party: string }> }) {
  const { party } = await params;
  if (!PARTIES.includes(party)) notFound();
  const rows = records()
    .filter((r) => r.evidence.stage === "done" && r.party === party)
    .sort((a, b) => b.date.localeCompare(a.date));
  const people = personTallies(rows);
  const shown = rows.filter(settled);
  return (
    <div className="sf sf--claims">
      <Nav readOnly={isReadOnly()} />
      <main id="main" className="sf__page rec">
        <nav aria-label="Brödsmulor" className="rec__crumbs">
          <Link href="/partier">Partier</Link>
        </nav>
        <h1>
          {PARTY_SITES[party]?.name ?? party} <PartyChip party={party} />
        </h1>
        <Summary t={tally(rows)} />
        <section aria-labelledby="people">
          <h2 id="people">Personer</h2>
          {people.length ? (
            <>
              <TallyTable rows={people} label="Person" nameOf={(k) => people.find((p) => p.key === k)?.speaker.replace(/\s*\([^)]*\)\s*$/, "") ?? k} hrefOf={(k) => `/personer/${k}`} />
              <p className="small muted">{RATE_NOTE}</p>
            </>
          ) : (
            <p className="muted">Inget granskat ännu.</p>
          )}
        </section>
        <section aria-labelledby="statements">
          <h2 id="statements">Granskade uttalanden</h2>
          {shown.length ? (
            <ul className="rec__list">
              {shown.slice(0, 50).map((r) => (
                <StatementRow key={r.evidence.claim.claimId} r={r} />
              ))}
            </ul>
          ) : (
            <p className="muted">Inget granskat ännu.</p>
          )}
          <p>
            <Link href={`/claims?party=${party}`}>Alla uttalanden, även de som inte gick att kontrollera</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
