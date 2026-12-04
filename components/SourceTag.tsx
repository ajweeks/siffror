import type { TextSource } from "@/lib/types";
import { TEXT_KIND_LABEL } from "@/lib/types";

/** What a text is and where it appeared ("Debattartikel · Aftonbladet"), or that it is a Riksdag speech. */
export function SourceTag({ source, riksdag = false }: { source?: TextSource; riksdag?: boolean }) {
  if (!source) return riksdag ? <span className="tag tag--source">Anförande i riksdagen</span> : null;
  return (
    <span className={`tag tag--source tag--text${source.kind === "privat" ? " tag--private" : ""}`} title={source.kind === "privat" ? "Visas inte på den publika sidan." : "Inte ett riksdagsanförande."}>
      {TEXT_KIND_LABEL[source.kind]}
      {source.outlet ? ` · ${source.outlet}` : ""}
    </span>
  );
}
