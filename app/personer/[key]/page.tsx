import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Nav } from "@/components/Nav";
import { nameOf, PartyChip, settled, StatementRow, Summary } from "@/components/Record";
import { isReadOnly } from "@/lib/mode";
import { personTallies, records, rowsForPerson } from "@/lib/repository";
import { PARTY_SITES } from "@/lib/sources";
import "../../siffror.css";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params;
  const rows = rowsForPerson(key);
  return { title: rows[0] ? nameOf(rows[0].speaker) : "Person" };
}

export default async function Page({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const rows = rowsForPerson(key, records().filter((r) => r.evidence.stage === "done")).sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) notFound();
  const t = personTallies(rows)[0];
  const hasParty = t.party && t.party !== "-";
  return (
    <div className="sf sf--claims">
      <Nav readOnly={isReadOnly()} />
      <main id="main" className="sf__page rec">
        <nav aria-label="Brödsmulor" className="rec__crumbs">
          <Link href="/partier">Partier</Link>
          {hasParty && <Link href={`/partier/${t.party}`}>{PARTY_SITES[t.party]?.name ?? t.party}</Link>}
        </nav>
        <h1>
          {nameOf(t.speaker)} <PartyChip party={t.party} />
        </h1>
        <Summary t={t} />
        <section aria-labelledby="statements">
          <h2 id="statements">Granskade uttalanden</h2>
          <ul className="rec__list">
            {rows.filter(settled).slice(0, 200).map((r) => (
              <StatementRow key={r.evidence.claim.claimId} r={r} showWho={false} />
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
