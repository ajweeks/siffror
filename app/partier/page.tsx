import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import { PartyChip, RATE_NOTE, TallyTable } from "@/components/Record";
import { isReadOnly } from "@/lib/mode";
import { partyTallies, records } from "@/lib/repository";
import { PARTY_SITES } from "@/lib/sources";
import "../siffror.css";

export const metadata: Metadata = { title: "Partier" };
export const dynamic = "force-dynamic";

export default function Page() {
  const rows = records().filter((r) => r.evidence.stage === "done");
  const parties = partyTallies(rows);
  return (
    <div className="sf sf--claims">
      <Nav readOnly={isReadOnly()} />
      <main id="main" className="sf__page rec">
        <h1>Partier</h1>
        <p className="rec__lead">{RATE_NOTE}</p>
        <TallyTable
          rows={parties.map((p) => ({ ...p, key: p.party }))}
          label="Parti"
          nameOf={(k) => (
            <>
              <PartyChip party={k} /> {PARTY_SITES[k]?.name ?? ""}
            </>
          )}
          hrefOf={(k) => `/partier/${k}`}
        />
      </main>
    </div>
  );
}
