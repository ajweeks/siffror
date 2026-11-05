// SCB time codes ("2025", "2026M02", "2025K4", "2024H1") as dates, so the pipeline can tell which
// periods a speaker could have known about and which a table offers.

/** The last day of the period a code denotes, as an ISO date, or null for an unknown format. */
export function periodEnd(code: string): string | null {
  let m = code.match(/^(\d{4})$/);
  if (m) return `${m[1]}-12-31`;
  m = code.match(/^(\d{4})M(\d{2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return `${m[1]}-${m[2]}-${String(last).padStart(2, "0")}`;
  }
  m = code.match(/^(\d{4})K([1-4])$/);
  if (m) return periodEnd(`${m[1]}M${String(Number(m[2]) * 3).padStart(2, "0")}`);
  m = code.match(/^(\d{4})H([12])$/);
  if (m) return m[2] === "1" ? `${m[1]}-06-30` : `${m[1]}-12-31`;
  m = code.match(/^(\d{4})[-/](\d{2,4})$/);
  if (m) {
    const end = m[2].length === 2 ? `${m[1].slice(0, 2)}${m[2]}` : m[2];
    return `${end}-12-31`;
  }
  m = code.match(/^(\d{4})V(\d{2})$/);
  if (m) return `${m[1]}-12-31`;
  return null;
}

/** The latest code whose period ends on or before `date`, from codes in table order. */
export function latestPeriodBefore(codes: string[], date: string): string | null {
  let best: string | null = null;
  let bestEnd = "";
  for (const c of codes) {
    const end = periodEnd(c);
    if (end && end <= date && end > bestEnd) {
      best = c;
      bestEnd = end;
    }
  }
  return best;
}

/** "2026M02" → "februari 2026", "2025K4" → "fjärde kvartalet 2025", "2025" → "2025". */
export function periodLabelSv(code: string): string {
  const months = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];
  let m = code.match(/^(\d{4})M(\d{2})$/);
  if (m) return `${months[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
  m = code.match(/^(\d{4})K([1-4])$/);
  if (m) return `${["första", "andra", "tredje", "fjärde"][Number(m[2]) - 1]} kvartalet ${m[1]}`;
  return code;
}
