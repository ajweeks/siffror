// A row of metadata ("Debattartikel", "DN", "2026-11-02"): items are separated by space, never by a
// character, and wrap cleanly.

export function Meta({ items, className = "" }: { items: React.ReactNode[]; className?: string }) {
  const shown = items.filter((x) => x !== null && x !== undefined && x !== false && x !== "");
  return (
    <span className={`meta ${className}`}>
      {shown.map((x, i) => (
        <span key={i}>{x}</span>
      ))}
    </span>
  );
}
