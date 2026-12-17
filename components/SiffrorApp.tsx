"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { authHeaders, loadKeys, saveKeys } from "litmus/lib/client";
import type { Provider } from "litmus/lib/providers";
import { PROVIDERS } from "litmus/lib/providers";
import { keyPlaceholder, keyProblemSv, missingKeyMessage } from "@/lib/keys";
import { markSpans } from "@/lib/claimSpan";
import type { Evidence, SiffrorEvent, Speech, TextKind } from "@/lib/types";
import { TEXT_KIND_LABEL, TEXT_KINDS, VERDICT_LABEL } from "@/lib/types";
import { dateSv, highlightParts, isProblem, loadModelSettings, loadSourceSettings, loadView, missingKeys, PARTIES, readNdjson, saveView, VERDICT_ORDER, verdictClass, verdictLabel, withoutParty, type ClaimView } from "@/lib/ui";
import { CompactClaimCard, type Contest, type Label } from "./ClaimCard";
import { Nav } from "./Nav";
import { SourceTag } from "./SourceTag";
import { Meta } from "./Meta";
import { VerdictCounts } from "./VerdictPill";
import { LinkIcon } from "./LinkIcon";

type Checked = { runId: string; createdAt: number; counts: Record<string, number> } | null;
type SpeechSummary = Omit<Speech, "text"> & { chars: number; checked: Checked };

/**
 * One check started in this tab. Several can run at once; each keeps its own progress, evidence
 * and error, so switching speeches never loses or mixes them. A pasted text's job starts on a
 * placeholder id (`PENDING`) until the server's first event names the stored text.
 */
interface Job {
  jobId: string;
  speechId: string;
  /** The server's run id, from the stream's first event. */
  runId: string | null;
  title: string;
  running: boolean;
  passages: number;
  evidence: Map<string, Evidence>;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
}
const PENDING = "pending:";

/** The open speech's newest stored run, and when this tab loaded it. */
interface Stored {
  runId: string | null;
  evidence: Map<string, Evidence>;
  checkedAt: number | null;
  loadedAt: number;
}
const EMPTY_STORED: Stored = { runId: null, evidence: new Map(), checkedAt: null, loadedAt: 0 };

const sortByPosition = (evs: Iterable<Evidence>) =>
  [...evs].sort((a, b) => (a.claim.charStart < 0 ? 1e9 : a.claim.charStart) - (b.claim.charStart < 0 ? 1e9 : b.claim.charStart));

function countsOf(evs: Iterable<Evidence>) {
  const c: Record<string, number> = {};
  for (const ev of evs) {
    const k = ev.stage === "done" || ev.stage === "error" ? (ev.verdict ?? "fel") : "pågår";
    c[k] = (c[k] ?? 0) + 1;
  }
  return c;
}

/** The months of riksmötet 2025/26, September to August, for the date filter. */
const MONTHS = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.UTC(2025, 8 + i, 1));
  const value = d.toISOString().slice(0, 7);
  return { value, label: d.toLocaleDateString("sv-SE", { month: "long", year: "numeric", timeZone: "UTC" }) };
});

/** Last day of a "YYYY-MM" month. */
const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export function SiffrorApp({ readOnly = false }: { readOnly?: boolean }) {
  const [mode, setMode] = useState<"lista" | "text">("lista");
  const [q, setQ] = useState("");
  // No party selected means every party.
  const [parties, setParties] = useState<Set<string>>(new Set());
  // "" = all dates, "YYYY-MM" = that month, "egen" = the from/to inputs.
  const [period, setPeriod] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  // A published site only has checked speeches worth showing.
  const [onlyChecked, setOnlyChecked] = useState(readOnly);
  const toggleParty = (p: string) =>
    setParties((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  const filtered = parties.size > 0 || period !== "" || (!readOnly && onlyChecked) || q !== "";
  const clearFilters = () => {
    setQ("");
    setParties(new Set());
    setPeriod("");
    setRange({ from: "", to: "" });
    if (!readOnly) setOnlyChecked(false);
  };
  const [list, setList] = useState<SpeechSummary[]>([]);
  const [checkedCount, setCheckedCount] = useState(0);
  const [speech, setSpeech] = useState<Speech | null>(null);
  // The latest stored run of the open speech, as loaded from the server.
  const [stored, setStored] = useState<Stored>(EMPTY_STORED);
  const [labels, setLabels] = useState<Map<string, Label>>(new Map());
  const [contests, setContests] = useState<Record<string, Contest>>({});
  const [jobs, setJobs] = useState<Map<string, Job>>(new Map());
  // Speech ids with a run in flight, read synchronously so a double click can't start two.
  const runningIds = useRef(new Set<string>());
  // The open speech's id, for stream callbacks that outlive the render that started them.
  const speechIdRef = useRef<string | null>(null);
  // "fel": only errors are marked and listed; "alla": every claim, coloured by verdict.
  const [view, setViewState] = useState<ClaimView>("fel");
  const setView = (v: ClaimView) => {
    setViewState(v);
    saveView(v);
  };
  // Page-level problems (missing key, a speech that wouldn't load); a run's own error lives on its job.
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  // Providers the selected models need a key for that this browser won't send. Empty until mounted,
  // so the server render doesn't flash the key box.
  const [missing, setMissing] = useState<Provider[]>([]);
  const [keyDraft, setKeyDraft] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ text: "", speaker: "", party: "", date: "", heading: "", kind: "" as TextKind | "", outlet: "", url: "" });

  useEffect(() => {
    const refresh = () => setMissing(missingKeys());
    refresh();
    setViewState(loadView());
    // A key or model changed on the Om page in another tab, or this tab came back into view.
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    const params = new URLSearchParams(location.search);
    const id = params.get("id");
    if (id) openSpeech(id, params.get("claim"));
    // From the requests page: a reader's link to check.
    const url = params.get("url");
    if (url && !id) {
      setDraft((d) => ({ ...d, url, kind: (TEXT_KINDS as string[]).includes(params.get("kind") ?? "") ? (params.get("kind") as TextKind) : d.kind, speaker: params.get("speaker") ?? d.speaker }));
      setMode("text");
    }
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadList = useCallback(async () => {
    const [from, to] = period === "egen" ? [range.from, range.to] : period ? [`${period}-01`, monthEnd(period)] : ["", ""];
    const params = new URLSearchParams({ q, parties: [...parties].join(","), from, to, limit: "100", checked: onlyChecked ? "1" : "" });
    const res = await fetch(`/api/speeches?${params}`).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { speeches?: SpeechSummary[]; checkedCount?: number } | null;
    setList(body?.speeches ?? []);
    setCheckedCount(body?.checkedCount ?? 0);
  }, [q, parties, period, range, onlyChecked]);

  useEffect(() => {
    const t = setTimeout(loadList, 200);
    return () => clearTimeout(t);
  }, [loadList]);

  const openSpeech = useCallback(async (id: string, claim: string | null = null) => {
    setError(null);
    setActive(null);
    const res = await fetch(`/api/speeches/${encodeURIComponent(id)}`).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { speech?: Speech; latest?: { run: { id: string; createdAt: number }; evidence: Evidence[] } | null; labels?: Label[]; contests?: Record<string, Contest>; error?: string } | null;
    if (!body?.speech) {
      setError(body?.error ?? "Kunde inte läsa anförandet.");
      return;
    }
    setSpeech(body.speech);
    speechIdRef.current = body.speech.id;
    setStored({
      runId: body.latest?.run.id ?? null,
      evidence: new Map((body.latest?.evidence ?? []).map((e) => [e.claim.claimId, e])),
      checkedAt: body.latest?.run.createdAt ?? null,
      loadedAt: Date.now(),
    });
    setLabels(new Map((body.labels ?? []).map((l) => [l.claimId, l])));
    setContests(body.contests ?? {});
    history.replaceState(null, "", `/texter?id=${encodeURIComponent(id)}${claim ? `&claim=${claim}` : ""}`);
    if (claim) {
      // A link to a claim that isn't an error has to show every claim (for this visit only).
      const ev = body.latest?.evidence.find((e) => e.claim.claimId === claim);
      const label = body.labels?.find((l) => l.claimId === claim);
      if (ev && !isProblem(ev, label?.verdict)) setViewState("alla");
      setTimeout(() => select(claim), 300);
    }
  }, []);

  const updateJob = (jobId: string, fn: (j: Job) => Job) =>
    setJobs((prev) => {
      const j = prev.get(jobId);
      return j ? new Map(prev).set(jobId, fn(j)) : prev;
    });

  /** Start a check of a Riksdag speech (`speechId`) or a pasted text, alongside any already running. */
  const runCheck = async (body: Record<string, unknown>, title: string) => {
    const need = missingKeys();
    setMissing(need);
    if (need.length) {
      setError(missingKeyMessage(need));
      return false;
    }
    const jobId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    let speechId = typeof body.speechId === "string" ? body.speechId : `${PENDING}${jobId}`;
    if (runningIds.current.has(speechId)) return false;
    runningIds.current.add(speechId);
    setError(null);
    const job: Job = { jobId, speechId, runId: null, title, running: true, passages: 0, evidence: new Map(), error: null, startedAt: Date.now(), finishedAt: null };
    setJobs((prev) => new Map(prev).set(jobId, job));
    if (!body.speechId) {
      // Show the pasted text straight away; the server's first event replaces the placeholder.
      setSpeech({ ...parseDraftSpeech(body), id: speechId });
      speechIdRef.current = speechId;
      setStored({ ...EMPTY_STORED, loadedAt: Date.now() });
      setLabels(new Map());
      setActive(null);
      history.replaceState(null, "", "/texter");
    }
    let accepted = false;
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ ...body, ...loadModelSettings(), sources: loadSourceSettings() }),
      });
      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error ?? res.statusText);
      }
      accepted = true;
      await readNdjson<SiffrorEvent>(res, (e) => {
        if (e.type === "run") updateJob(jobId, (j) => ({ ...j, runId: e.runId }));
        else if (e.type === "speech") {
          const old = speechId;
          speechId = e.speech.id;
          runningIds.current.delete(old);
          runningIds.current.add(speechId);
          updateJob(jobId, (j) => ({ ...j, speechId, title: titleOf(e.speech) }));
          // Only take over the page if the user is still looking at this job's placeholder.
          if (speechIdRef.current === old && old !== speechId) {
            speechIdRef.current = speechId;
            setSpeech(e.speech);
            history.replaceState(null, "", `/texter?id=${encodeURIComponent(speechId)}`);
          }
        } else if (e.type === "extracting") updateJob(jobId, (j) => ({ ...j, passages: e.passages }));
        else if (e.type === "claim") updateJob(jobId, (j) => ({ ...j, evidence: new Map(j.evidence).set(e.evidence.claim.claimId, e.evidence) }));
        else if (e.type === "error") updateJob(jobId, (j) => ({ ...j, error: e.message }));
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      updateJob(jobId, (j) => ({ ...j, error: message }));
    } finally {
      runningIds.current.delete(speechId);
      updateJob(jobId, (j) => ({ ...j, running: false, finishedAt: Date.now() }));
      loadList();
    }
    return accepted;
  };

  const [fetching, setFetching] = useState(false);
  /** Fill the form from the page at the link (local only: the server fetches it). */
  const fetchFromUrl = async () => {
    setFetching(true);
    setError(null);
    try {
      const res = await fetch("/api/article", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url: draft.url }) });
      const a = (await res.json()) as { error?: string; title?: string; author?: string; outlet?: string; date?: string; text?: string; url?: string };
      if (!res.ok || !a.text) throw new Error(a.error ?? "Kunde inte läsa sidan.");
      setDraft((d) => ({ ...d, text: a.text!, heading: a.title || d.heading, outlet: a.outlet || d.outlet, date: a.date || d.date, speaker: d.speaker || a.author || "", url: a.url || d.url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetching(false);
    }
  };

  const startText = async () => {
    const body = { ...draft };
    // The text moves into the job, which also stops a second click from checking it twice.
    setDraft({ text: "", speaker: "", party: "", date: "", heading: "", kind: "", outlet: "", url: "" });
    const accepted = await runCheck(body, titleOf(parseDraftSpeech(body)));
    // Refused before the server stored anything: give the text back unless a new one was started.
    if (!accepted) setDraft((d) => (d.text ? d : body));
  };

  const saveKey = () => {
    const provider = missing[0];
    if (!provider) return;
    const problem = keyProblemSv(keyDraft, provider);
    setKeyError(problem);
    if (problem) return;
    saveKeys({ ...loadKeys(), [provider]: keyDraft.trim() });
    setKeyDraft("");
    const still = missingKeys();
    setMissing(still);
    // A key switched off in litmus settings is stored but not sent; saving again won't help.
    if (still.includes(provider)) setKeyError(`Nyckeln sparades men skickas inte: ${PROVIDERS[provider].label} är avstängd i litmus inställningar.`);
    else setError(null);
  };

  // The newest job for the open speech is shown instead of the stored run when it is running, is
  // that stored run, or started after the stored run was loaded. A newer run stored by another tab
  // (a different run id, loaded after this job) wins.
  const job = useMemo(() => {
    let best: Job | null = null;
    for (const j of jobs.values()) if (j.speechId === speech?.id && (!best || j.startedAt > best.startedAt)) best = j;
    if (!best) return null;
    const useJob = best.running || !stored.runId || stored.runId === best.runId || stored.loadedAt < best.startedAt;
    return useJob ? best : null;
  }, [jobs, speech?.id, stored]);
  const running = !!job?.running;
  const passages = job?.passages ?? 0;
  // A job that failed before finding any claims didn't check anything.
  const checkedAt = job ? (job.error && !job.evidence.size ? null : job.finishedAt) : stored.checkedAt;
  const shownError = error ?? job?.error ?? null;
  const evidence = job ? job.evidence : stored.evidence;
  const ordered = useMemo(() => sortByPosition(evidence.values()), [evidence]);
  const jobList = useMemo(() => [...jobs.values()].sort((a, b) => b.startedAt - a.startedAt), [jobs]);
  const runningBySpeech = useMemo(() => new Map(jobList.filter((j) => j.running).map((j) => [j.speechId, j])), [jobList]);
  const problemIds = useMemo(
    () => new Set(ordered.filter((ev) => isProblem(ev, labels.get(ev.claim.claimId)?.verdict)).map((ev) => ev.claim.claimId)),
    [ordered, labels],
  );
  const shown = useMemo(() => (view === "fel" ? ordered.filter((ev) => problemIds.has(ev.claim.claimId)) : ordered), [view, ordered, problemIds]);
  const finished = ordered.filter((ev) => ev.stage === "done" || ev.stage === "error").length;
  const counts = useMemo(() => countsOf(ordered), [ordered]);

  const select = (id: string | null) => {
    setActive(id);
    if (!id) return;
    document.getElementById(`card-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    document.getElementById(`mark-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  const Hl = ({ text }: { text: string }) => (
    <>
      {highlightParts(text, q).map((p, i) =>
        p.hit ? (
          <mark key={i} className="hit">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );

  return (
    <div className="sf">
      <Nav readOnly={readOnly} />
      <div className="sf__body">
        <aside className="sf__side">
          {!readOnly && missing.length > 0 && (
            <form
              className="sf__key"
              onSubmit={(e) => {
                e.preventDefault();
                saveKey();
              }}
            >
              <span>
                Ingen {PROVIDERS[missing[0]].label}-nyckel i den här webbläsaren. Klistra in en för att kunna köra kontroller; den sparas bara lokalt och skickas med varje kontroll. Nycklar från litmus syns inte här, eftersom siffror körs på en egen adress.{" "}
                <a href={PROVIDERS[missing[0]].keysUrl} target="_blank" rel="noreferrer noopener">
                  Skapa en nyckel<LinkIcon />
                </a>
              </span>
              <div className="sf__row">
                <input
                  type="password"
                  autoComplete="off"
                  aria-label={`${PROVIDERS[missing[0]].label}-nyckel`}
                  placeholder={keyPlaceholder(missing[0])}
                  value={keyDraft}
                  onChange={(e) => {
                    setKeyDraft(e.target.value);
                    setKeyError(null);
                  }}
                />
                <button className="btn btn--small" type="submit" disabled={!keyDraft.trim()}>
                  Spara
                </button>
              </div>
              {keyError && <span className="sf__key-error">{keyError}</span>}
            </form>
          )}
          {!readOnly && jobList.length > 0 && (
            <section className="sf__jobs" aria-label="Kontroller">
              <h2>Kontroller den här sessionen</h2>
              <ul>
                {jobList.map((j) => {
                  const evs = [...j.evidence.values()];
                  const done = evs.filter((ev) => ev.stage === "done" || ev.stage === "error").length;
                  const wrong = evs.filter((ev) => isProblem(ev)).length;
                  return (
                    <li key={j.jobId} className={speech?.id === j.speechId ? "is-current" : ""}>
                      <button type="button" disabled={j.speechId.startsWith(PENDING)} onClick={() => openSpeech(j.speechId)}>
                        <span className="sf__job-title">{j.title}</span>
                        <span className={`small${j.running ? " live" : j.error ? " sf__key-error" : " muted"}`}>
                          {j.running
                            ? evs.length
                              ? `${done} av ${evs.length} klara`
                              : j.passages
                                ? `Läser ${j.passages} avsnitt…`
                                : "Startar…"
                            : j.error && !evs.length
                              ? "Misslyckades"
                              : `${wrong ? `${wrong} felaktiga` : "Inga fel"} av ${evs.length}${j.error ? ", avbröts" : ""}`}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {!readOnly && <div className="sf__tabs">
            <button className={mode === "lista" ? "is-on" : ""} onClick={() => setMode("lista")}>
              Riksdagen 2025/26
            </button>
            <button className={mode === "text" ? "is-on" : ""} onClick={() => setMode("text")}>
              Egen text
            </button>
          </div>}
          {mode === "lista" ? (
            <>
              <input type="search" placeholder="Sök talare eller debatt…" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="sf__parties" role="group" aria-label="Partier">
                {PARTIES.map((p) => (
                  <label key={p} className={`sf__party party--${p}${parties.has(p) ? " is-on" : ""}`}>
                    <input type="checkbox" checked={parties.has(p)} onChange={() => toggleParty(p)} />
                    {p}
                  </label>
                ))}
              </div>
              <div className="sf__row">
                <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Datum">
                  <option value="">Alla datum</option>
                  {MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                  <option value="egen">Eget intervall…</option>
                </select>
                {!readOnly && (
                  <label className="sf__check">
                    <input type="checkbox" checked={onlyChecked} onChange={(e) => setOnlyChecked(e.target.checked)} /> Kontrollerade ({checkedCount})
                  </label>
                )}
              </div>
              {period === "egen" && (
                <div className="sf__row">
                  <input type="date" aria-label="Från" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
                  <input type="date" aria-label="Till" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
                </div>
              )}
              {filtered && (
                <button type="button" className="sf__clear" onClick={clearFilters}>
                  Rensa filter
                </button>
              )}
              <ul className="sf__list">
                {list.map((s) => (
                  <li key={s.id} className={`${speech?.id === s.id ? "is-current" : ""}${s.checked ? " is-checked" : ""}`}>
                    <button onClick={() => openSpeech(s.id)}>
                      <span className="sf__who">
                        <Hl text={withoutParty(s.speaker)} /> <span className={`party party--${s.party}`}>{s.party}</span>
                      </span>
                      <span className="sf__heading">
                        <Hl text={s.heading} />
                      </span>
                      {s.source && (
                        <span className="sf__source">
                          <SourceTag source={s.source} />
                        </span>
                      )}
                      <span className="sf__meta">
                        <Meta items={[<Hl key="d" text={s.date} />, `${Math.round(s.chars / 100) / 10} k tecken`]} />
                      </span>
                      {runningBySpeech.has(s.id) ? (
                        <span className="sf__checked live small">Kontrolleras…</span>
                      ) : s.checked && (
                        <span className="sf__checked" title={`Kontrollerad ${dateSv(s.checked.createdAt)}`}>
                          <Dots counts={s.checked.counts} />
                        </span>
                      )}
                    </button>
                  </li>
                ))}
                {!list.length && <li className="muted small">Inga träffar.</li>}
              </ul>
            </>
          ) : (
            <>
              <textarea placeholder="Klistra in en debattartikel, ett pressmeddelande, ett inlägg eller annan svensk text…" value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
              <div className="sf__row">
                <select aria-label="Typ av text" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as TextKind | "" })}>
                  <option value="">Typ av text…</option>
                  {TEXT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k === "privat" ? "Privat (visas inte publikt)" : TEXT_KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
                <input placeholder="Publicerad i (tidning, parti, konto)" value={draft.outlet} onChange={(e) => setDraft({ ...draft, outlet: e.target.value })} />
              </div>
              <div className="sf__row">
                <input type="url" placeholder="Länk till originalet" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
                <button className="btn btn--small" disabled={!/^https?:\/\//.test(draft.url) || fetching} onClick={fetchFromUrl} title="Hämta rubrik, skribent, datum och brödtext från sidan">
                  {fetching ? "Hämtar…" : "Hämta"}
                </button>
              </div>
              <div className="sf__row">
                <input placeholder="Talare" value={draft.speaker} onChange={(e) => setDraft({ ...draft, speaker: e.target.value })} />
                <input placeholder="Parti" value={draft.party} onChange={(e) => setDraft({ ...draft, party: e.target.value })} style={{ maxWidth: 70 }} />
              </div>
              <div className="sf__row">
                <input type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
                <input placeholder="Rubrik" value={draft.heading} onChange={(e) => setDraft({ ...draft, heading: e.target.value })} />
              </div>
              <button className="btn btn--primary" disabled={!draft.text.trim() || !draft.kind || missing.length > 0} title={missing.length ? missingKeyMessage(missing) : !draft.kind ? "Ange typ av text." : undefined} onClick={startText}>
                Granska texten
              </button>
              <p className="small muted">
                Datumet styr vilka perioder talaren kan ha känt till. Utan datum används dagens. Granskningen visas på den publika sidan, märkt med typen, om texten inte är privat; av texten visas bara de granskade meningarna (inlägg visas hela). En hel debatt med flera talare läggs in under <Link href="/debatt/ny">Ny debatt</Link>.
              </p>
            </>
          )}
        </aside>

        <main className="sf__main">
          {!speech ? (
            <div className="sf__empty">
              <h2>{readOnly ? "Välj ett anförande" : "Välj ett anförande eller klistra in en text"}</h2>
              <p>Varje sifferpåstående jämförs med officiell statistik. Siffrorna räknas fram av programkod, inte av språkmodellen, och varje bedömning länkar till sin källa.</p>
              <p className="legend">
                {VERDICT_ORDER.map((v) => (
                  <span key={v} className={`pill v-${v}`}>
                    {VERDICT_LABEL[v]}
                  </span>
                ))}
              </p>
            </div>
          ) : (
            <>
              <header className="sf__head">
                <div>
                  <h1>
                    {withoutParty(speech.speaker)} {speech.party && speech.party !== "-" && <span className={`party party--${speech.party}`}>{speech.party}</span>}
                  </h1>
                  <div className="sf__sub">
                    <Meta
                      items={[
                        <SourceTag key="s" source={speech.source} riksdag={!speech.id.startsWith("txt_") && !speech.id.startsWith(PENDING) && !!speech.id} />,
                        speech.date,
                        speech.heading,
                        speech.url && (
                          <a key="u" href={speech.url} target="_blank" rel="noreferrer noopener">
                            {speech.source ? "Originalet" : "Riksdagen"}<LinkIcon />
                          </a>
                        ),
                      ]}
                    />
                  </div>
                </div>
                <span className="spacer" />
                {!readOnly && speech.id && !speech.id.startsWith("txt_") && !speech.id.startsWith(PENDING) && (
                  <button className="btn btn--primary" disabled={running || missing.length > 0} title={missing.length ? missingKeyMessage(missing) : undefined} onClick={() => runCheck({ speechId: speech.id }, titleOf(speech))}>
                    {running ? "Kontrollerar…" : evidence.size ? "Kontrollera igen" : "Kontrollera siffrorna"}
                  </button>
                )}
              </header>
              {speech.excerpt && (
                <p className="sf__excerpt small">
                  Utdrag: här visas bara de meningar som granskats. Texten tillhör {speech.source?.outlet || "sin upphovsperson"}
                  {speech.url ? (
                    <>
                      {" "}
                      och kan läsas i sin helhet i{" "}
                      <a href={speech.url} target="_blank" rel="noreferrer noopener">
                        originalet<LinkIcon />
                      </a>
                    </>
                  ) : null}
                  .
                </p>
              )}
              <div className="sf__status">
                {running && <span className="live">{passages ? `Läser ${passages} avsnitt…` : "Startar…"}{ordered.length > 0 && ` ${finished} av ${ordered.length} påståenden klara.`}</span>}
                {!running && checkedAt && <span className="muted">Kontrollerad {dateSv(checkedAt)}.</span>}
                {!running && !checkedAt && <span className="muted">Inte kontrollerad ännu.</span>}
              </div>
              {ordered.length > 0 && (
                <div className="sf__summary">
                  <div className="sf__view" role="group" aria-label="Visa">
                    <button type="button" className={view === "fel" ? "is-on" : ""} aria-pressed={view === "fel"} onClick={() => setView("fel")}>
                      Felaktiga siffror ({problemIds.size})
                    </button>
                    <button type="button" className={view === "alla" ? "is-on" : ""} aria-pressed={view === "alla"} onClick={() => setView("alla")}>
                      Alla kontrollerade ({ordered.length})
                    </button>
                  </div>
                  {view === "fel" ? (
                    problemIds.size > 0 && (
                      <span className="small">Markerat: siffror som inte stämmer med statistiken{running ? " (hittills)" : ""}. Klicka för underlaget.</span>
                    )
                  ) : (
                    <VerdictCounts counts={counts} order={[...VERDICT_ORDER, "pågår", "fel"]} />
                  )}
                </div>
              )}
              {shownError && <div className="sf__error">{shownError}</div>}
              <SpeechText text={speech.text} evidence={shown} active={active} onSelect={select} errorsOnly={view === "fel"} />
              <div className="sf__cards">
                {shown.map((ev) => (
                  <CompactClaimCard key={ev.claim.claimId} ev={ev} active={active === ev.claim.claimId} label={labels.get(ev.claim.claimId)} contest={contests[ev.claim.claimId]} onSelect={select} />
                ))}
                {view === "fel" && !shown.length && ordered.length > 0 && (
                  <div className="sf__none">
                    <p>{running ? "Inga felaktiga siffror hittills." : `Inga felaktiga siffror bland ${ordered.length} kontrollerade påståenden.`}</p>
                    <button type="button" className="btn btn--small" onClick={() => setView("alla")}>
                      Visa alla påståenden
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

/** A row of coloured dots, one per claim, in verdict order: a glance tells how a checked speech fared. */
function Dots({ counts }: { counts: Record<string, number> }) {
  const dots: string[] = [];
  for (const v of VERDICT_ORDER) for (let i = 0; i < (counts[v] ?? 0); i++) dots.push(v);
  return (
    <span className="dots">
      {dots.slice(0, 24).map((v, i) => (
        <i key={i} className={`v-${v}`} title={verdictLabel(v)} />
      ))}
      {dots.length > 24 && <span className="muted">+{dots.length - 24}</span>}
      {dots.length === 0 && <span className="muted">inga påståenden</span>}
    </span>
  );
}

/** The speech with each claim's span marked (see lib/claimSpan.ts). Paragraphs are split on blank lines. */
function SpeechText({ text, evidence, active, onSelect, errorsOnly }: { text: string; evidence: Evidence[]; active: string | null; onSelect: (id: string | null) => void; errorsOnly: boolean }) {
  // Claims sharing a sentence mark only their number phrase, so none of them is hidden.
  const spans = useMemo(() => markSpans(text, evidence).map(({ start, end, item }) => ({ start, end, ev: item })), [text, evidence]);

  const paragraphs = useMemo(() => {
    const out: { start: number; end: number }[] = [];
    const re = /\n\s*\n/g;
    let pos = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      out.push({ start: pos, end: m.index });
      pos = m.index + m[0].length;
    }
    out.push({ start: pos, end: text.length });
    return out;
  }, [text]);

  return (
    <div className={`sf__text${errorsOnly ? " sf__text--errors" : ""}`}>
      {paragraphs.map((p, i) => {
        const nodes: React.ReactNode[] = [];
        let cursor = p.start;
        for (const s of spans) {
          if (s.end <= p.start || s.start >= p.end) continue;
          const a = Math.max(s.start, p.start);
          const b = Math.min(s.end, p.end);
          if (a > cursor) nodes.push(text.slice(cursor, a));
          const id = s.ev.claim.claimId;
          nodes.push(
            <mark
              key={id + a}
              id={a === s.start ? `mark-${id}` : undefined}
              className={`${verdictClass(s.ev)}${active === id ? " is-active" : ""}`}
              title={verdictLabel(s.ev.verdict, s.ev.stage)}
              onClick={() => onSelect(active === id ? null : id)}
            >
              {text.slice(a, b)}
            </mark>,
          );
          cursor = b;
        }
        if (cursor < p.end) nodes.push(text.slice(cursor, p.end));
        return <p key={i}>{nodes}</p>;
      })}
    </div>
  );
}

/** A Speech for a pasted draft, before the server has stored it. */
function parseDraftSpeech(body: Record<string, unknown>): Speech {
  const str = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim() : fallback);
  const date = str(body.date, "");
  return {
    id: "",
    dokId: "",
    rm: "",
    dokNummer: "",
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
    heading: str(body.heading, "Inklistrad text"),
    activity: "",
    number: "",
    speaker: str(body.speaker, "Okänd talare"),
    party: str(body.party, "-"),
    text: str(body.text, ""),
    intressentId: "",
    relDokId: "",
    replik: false,
    url: str(body.url, ""),
    ...(typeof body.kind === "string" && body.kind ? { source: { kind: body.kind as TextKind, outlet: str(body.outlet, "") } } : {}),
  };
}

/** "Name (S): Heading", short enough for the sidebar. */
function titleOf(sp: Pick<Speech, "speaker" | "party" | "heading">) {
  const who = withoutParty(sp.speaker);
  const party = sp.party && sp.party !== "-" ? ` (${sp.party})` : "";
  const heading = sp.heading.length > 50 ? `${sp.heading.slice(0, 48)}…` : sp.heading;
  return `${who}${party}: ${heading}`;
}
