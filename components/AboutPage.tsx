"use client";

import { useEffect, useState } from "react";
import { EUROSTAT_DATASETS, PARTY_SITES, RIKSDAGEN_DOCUMENTS, STRUCTURED_SOURCES, WEB_SOURCES, type SourceSettings } from "@/lib/sources";
import { ERROR_LABEL, VERDICT_LABEL } from "@/lib/types";
import { DEFAULT_MODELS, loadModelSettings, MODEL_CHOICES, loadSourceSettings, saveModelSettings, saveSourceSettings, VERDICT_ORDER, type ModelSettings } from "@/lib/ui";
import { loadKeys, saveKeys } from "litmus/lib/client";
import { modelLabel, providerOf } from "litmus/lib/models";
import type { ApiKeys, Provider } from "litmus/lib/providers";
import { maskKey, PROVIDERS } from "litmus/lib/providers";
import { keyPlaceholder, keyProblemSv } from "@/lib/keys";
import { FeedbackForm } from "./FeedbackForm";
import type { SpendSummary } from "@/lib/db";
import { Nav } from "./Nav";
import { SITE_NAME } from "@/lib/site";
import { LinkIcon } from "./LinkIcon";


export function AboutPage({ readOnly = false }: { readOnly?: boolean }) {
  const [s, setS] = useState<SourceSettings | null>(null);
  const [m, setM] = useState<ModelSettings>(DEFAULT_MODELS);
  const [spend, setSpend] = useState<SpendSummary | null>(null);
  useEffect(() => {
    setS(loadSourceSettings());
    setM(loadModelSettings());
    if (!readOnly)
      fetch("/api/spend")
        .then((r) => (r.ok ? r.json() : null))
        .then(setSpend)
        .catch(() => {});
  }, []);
  const update = (next: SourceSettings) => {
    setS(next);
    saveSourceSettings(next);
  };
  const toggle = (list: "structured" | "webDomains", id: string) => {
    if (!s) return;
    const cur = new Set(s[list]);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    update({ ...s, [list]: [...cur] });
  };
  const setModels = (next: ModelSettings) => {
    setM(next);
    saveModelSettings(next);
  };
  // A switch per source when checks can be run here; a plain list on the published site.
  const Switch = ({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) =>
    readOnly ? null : <input type="checkbox" checked={on} onChange={onChange} aria-label={`Använd ${label}`} />;

  return (
    <div className="sf sf--claims">
      <Nav readOnly={readOnly} />
      <main className="sf__page sf__prose sf__about">
        <h1>Om {SITE_NAME}</h1>
        <p>
          Verktyget hittar sifferpåståenden i riksdagsanföranden och jämför dem med officiell statistik. Påståenden om vad ett parti eller regeringen föreslår jämförs med förslagsställarens egna motioner och propositioner. Verktyget granskar också debattartiklar, pressmeddelanden och inlägg; de märks med typ och var de publicerades, till skillnad från anföranden i riksdagen. Språkmodellen plockar ut påståendena och väljer tabell; all aritmetik görs av programkod. Varje bedömning visar källan och beräkningen och är ett förslag som kräver mänsklig granskning.
        </p>
        <p>
          Projektet är gjort av <a href="https://ajweeks.com">AJ Weeks</a> för att visa ett sätt att använda AI för att värna vår epistemik, det vill säga vår förmåga att skaffa oss och bevara kunskap i en tid präglad av ett vanskligt informationslandskap.
        </p>
        <p>
          <span className="tag tag--basis-beräknad">Beräknad ur tabell</span> betyder att siffran hämtats ur en statistikdatabas. <span className="tag tag--basis-dokument">Läst i riksdagsdokument</span> betyder att påståendet gäller ett förslag och att siffran kopierats ur partiets motion eller regeringens proposition. <span className="tag tag--basis-webb">Läst på webben</span> betyder att ingen tabell passade och att modellen läste en betrodd webbplats i stället.
        </p>

        <h2>Bedömningar</h2>
        <table className="sf__table sf__verdicts">
          <tbody>
            {VERDICT_ORDER.map((v) => (
              <tr key={v}>
                <td>
                  <span className={`pill v-${v}`}>{VERDICT_LABEL[v]}</span>
                </td>
                <td>{VERDICT_HELP[v]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <details className="small">
          <summary>Feltyper</summary>
          <ul>
            {Object.entries(ERROR_LABEL).map(([k, l]) => (
              <li key={k}>
                <b>{l}</b>: {ERROR_HELP[k]}
              </li>
            ))}
          </ul>
        </details>

        <h2>Källor</h2>
        <p className="small">
          För varje påstående söker verktyget bland tabellerna i alla påslagna databaser nedan och låter modellen välja den som mäter samma sak, period och grupp. Passar ingen tabell används de betrodda webbplatserna.
        </p>
        <ul className="sf__sources">
          {STRUCTURED_SOURCES.map((src) => (
            <li key={src.id}>
              <label>
                <Switch on={s ? s.structured.includes(src.id) : src.enabled} onChange={() => toggle("structured", src.id)} label={src.name} />
                <a href={src.url} target="_blank" rel="noreferrer noopener" title={src.descriptionSv}>
                  {src.name}
                </a>{" "}
                <span className="muted small">{src.licenseSv}</span>
              </label>
              {src.id === "eurostat" && (
                <details className="small">
                  <summary>{EUROSTAT_DATASETS.length} dataset</summary>
                  <ul>
                    {EUROSTAT_DATASETS.map((d) => (
                      <li key={d.code}>
                        <code>{d.code}</code> {d.labelSv}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
        <h3>Förslag</h3>
        <p className="small">
          Gäller påståendet vad ett parti eller regeringen föreslår (&quot;de vill skära ned 10 miljarder på a-kassan&quot;) söker verktyget i{" "}
          <a href={RIKSDAGEN_DOCUMENTS.url} target="_blank" rel="noreferrer noopener">
            {RIKSDAGEN_DOCUMENTS.name.toLowerCase()}
          </a>
          : partiets egna motioner (inte enskilda ledamöters) och, för regeringspartierna, propositionerna, från innevarande och föregående riksmöte fram till uttalandets datum. Modellen pekar ut avsnittet; programkod kontrollerar att citatet står i dokumentet och jämför siffran. Står förslaget inte där får webbsökningen läsa partiets egen webbplats ({Object.values(PARTY_SITES)
            .map((p) => p.domain)
            .join(", ")}), men bara för det partiets egna förslag. Att ett förslag inte hittas gör aldrig talaren fel.
        </p>
        {!readOnly && (
          <p className="small">
            <label>
              <input type="checkbox" checked={s?.documents ?? true} onChange={(e) => s && update({ ...s, documents: e.target.checked })} /> Kontrollera förslag mot riksdagsdokument
            </label>
          </p>
        )}
        <h3>Faktapåståenden utan siffror och retoriska grepp</h3>
        <p className="small">
          En andra genomläsning hittar faktapåståenden utan siffror ("partiet röstade emot förslaget"), som kontrolleras mot de betrodda webbplatserna nedan med samma krav som andra webbkontroller, och tydliga retoriska grepp och argumentationsfel (halmgubbe, falskt dilemma, personangrepp med flera). Ett retoriskt grepp är ingen bedömning av om något är sant. Det visas bara när den andra granskningen, som letar efter en välvillig läsning, har bekräftat det.
        </p>
        {!readOnly && (
          <p className="small">
            <label>
              <input type="checkbox" checked={s?.statements ?? true} onChange={(e) => s && update({ ...s, statements: e.target.checked })} /> Leta efter faktapåståenden utan siffror och retoriska grepp
            </label>
          </p>
        )}
        <h3>Betrodda webbplatser</h3>
        <p className="small">När ingen tabell passar söker modellen på webben men får bara läsa och citera dessa webbplatser. En sådan bedömning märks "Läst på webben".</p>
        {!readOnly && (
          <p className="small">
            <label>
              <input type="checkbox" checked={s?.webFallback ?? true} onChange={(e) => s && update({ ...s, webFallback: e.target.checked })} /> Använd webbplatserna nedan när ingen tabell passar
            </label>
            <span className="muted"> Avstängt blir sådana påståenden "Ej kontrollerbar".</span>
          </p>
        )}
        <ul className="sf__webs">
          {WEB_SOURCES.map((w) => (
            <li key={w.domain}>
              <label>
                <Switch on={s ? s.webDomains.includes(w.domain) : w.enabled} onChange={() => toggle("webDomains", w.domain)} label={w.name} />
                <a href={`https://${w.domain}`} target="_blank" rel="noreferrer noopener" title={w.descriptionSv}>
                  {w.name}
                </a>
              </label>
            </li>
          ))}
        </ul>

        {!readOnly && (
          <>
            <h2>Inställningar</h2>
            {spend && spend.runs > 0 && (
              <p className="small">
                <b>Kostnad hittills:</b> {spend.costUsd.toLocaleString("sv-SE", { maximumFractionDigits: 2, minimumFractionDigits: 2 })} USD för {spend.runs} körningar och {spend.claims} påståenden, enligt leverantörernas listpriser. <a href="/claims">Per påstående i databasen</a>
              </p>
            )}
            <div className="sf__models small">
              {(
                [
                  ["extractorModel", "Hittar påståenden"],
                  ["plannerModel", "Väljer tabell och söker på webben"],
                  ["reviewerModel", "Granskar varje möjligt fel"],
                ] as const
              ).map(([k, label]) => (
                <label key={k}>
                  <span>{label}</span>
                  <select value={m[k]} onChange={(e) => setModels({ ...m, [k]: e.target.value })}>
                    {MODEL_CHOICES[k].map((o) => (
                      <option key={o} value={o}>
                        {modelLabel(o)}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <ApiKeysSection models={m} />
          </>
        )}

        <h2>Begränsningar</h2>
        <ul>
          <li>Databaserna visar dagens siffror; en uppgift kan ha reviderats efter anförandet.</li>
          <li>Valet av tabell kan skilja mellan körningar. Bedömningen visar alltid vilken tabell som användes.</li>
          <li>Fördelningar per parti speglar vilka anföranden som kontrollerats, inte partiernas pålitlighet.</li>
        </ul>
        <h2 id="synpunkter">Synpunkter och felrapporter</h2>
        <p className="small">Har verktyget fel om ett påstående, eller fungerar något inte? Varje rapport läses av en människa. Gäller det ett visst påstående, använd "Invänd mot bedömningen" på påståendet.</p>
        <FeedbackForm general />

        <p className="small muted">Data: Sveriges riksdag, SCB (CC0), Folkhälsomyndigheten, Konjunkturinstitutet, Eurostat (CC BY 4.0).</p>
      </main>
    </div>
  );
}

/** Keys for the providers the selected models use (Anthropic always), stored only in this browser. */
function ApiKeysSection({ models }: { models: ModelSettings }) {
  const [keys, setKeys] = useState<ApiKeys>({});
  const [drafts, setDrafts] = useState<Partial<Record<Provider, string>>>({});
  const [problems, setProblems] = useState<Partial<Record<Provider, string | null>>>({});
  useEffect(() => setKeys(loadKeys()), []);
  // Anthropic and OpenAI always, so either can be set up before switching models.
  const providers = [...new Set<Provider>(["anthropic", "openai", providerOf(models.extractorModel), providerOf(models.plannerModel), providerOf(models.reviewerModel)])];

  const store = (p: Provider, value: string | null) => {
    const next = { ...loadKeys() };
    if (value === null) delete next[p];
    else next[p] = value;
    saveKeys(next);
    setKeys(loadKeys());
  };
  const save = (p: Provider) => {
    const problem = keyProblemSv(drafts[p] ?? "", p);
    setProblems({ ...problems, [p]: problem });
    if (problem) return;
    store(p, drafts[p]!.trim());
    setDrafts({ ...drafts, [p]: "" });
  };

  return (
    <>
      <h3 id="nycklar">API-nycklar</h3>
      <p className="small">
        Nycklarna sparas bara i den här webbläsaren och skickas med varje kontroll; servern sparar dem inte. {SITE_NAME} körs på en egen adress, så nycklar som sparats i litmus syns inte här.
      </p>
      <ul className="sf__keys">
        {providers.map((p) => (
          <li key={p}>
            <b>{PROVIDERS[p].label}</b>
            {keys[p] ? <code>{maskKey(keys[p]!)}</code> : <span className="muted">ingen nyckel</span>}
            <form
              className="sf__row"
              style={{ flex: "1 1 260px" }}
              onSubmit={(e) => {
                e.preventDefault();
                save(p);
              }}
            >
              <input
                type="password"
                // Not a login: keep password managers from filling this, or the e-mail field below as a "username".
                autoComplete="new-password"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                aria-label={`Ny ${PROVIDERS[p].label}-nyckel`}
                placeholder={keys[p] ? "Byt nyckel…" : keyPlaceholder(p)}
                value={drafts[p] ?? ""}
                onChange={(e) => {
                  setDrafts({ ...drafts, [p]: e.target.value });
                  setProblems({ ...problems, [p]: null });
                }}
              />
              <button className="btn btn--small" type="submit" disabled={!drafts[p]?.trim()}>
                Spara
              </button>
              {keys[p] && (
                <button className="btn btn--small" type="button" onClick={() => store(p, null)}>
                  Ta bort
                </button>
              )}
            </form>
            {problems[p] && <span className="small sf__key-error">{problems[p]}</span>}
            {!keys[p] && (
              <a className="small" href={PROVIDERS[p].keysUrl} target="_blank" rel="noreferrer noopener">
                Skapa en nyckel<LinkIcon />
              </a>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

const VERDICT_HELP: Record<string, string> = {
  stämmer_inte: "Motsäger statistiken.",
  vilseledande: "Siffran stämmer men ger en felaktig bild. Sätts bara av en granskare.",
  ifrågasatt: "En betrodd webbplats anger en annan siffra eller säger något annat, men underlaget räcker inte för att säga att talaren har fel: talaren kan syfta på något annat. Prövas av den andra kontrollen som ett fel.",
  stämmer_ungefär: "Inom 10 procent (högst 2 procentenheter).",
  stämmer: "Inom 5 procent (högst 1 procentenhet), eller inom avrundningen av talarens siffra. Ett bråk som \"var fjärde\" stämmer när andelen ligger närmare det än något annat vanligt bråk. En jämförelse utan siffra (\"högre nu än då\") stämmer när utvecklingen gått åt det håll talaren säger.",
  ej_kontrollerbar: "För vagt, eller ingen källa täcker uppgiften.",
  annan_källa: "Bygger troligen på en källa verktyget inte kan fråga.",
};

const ERROR_HELP: Record<string, string> = {
  fel_värde: "siffran är fel utan att någon annan läsning förklarar den",
  fel_period: "siffran gäller en annan tidsperiod",
  fel_nämnare: "procenttalet har fel bas",
  fel_population: "siffran gäller en annan grupp eller region",
  procent_procentenhet: "procent och procentenheter har blandats ihop",
  nominellt_reellt: "löpande och fasta priser har blandats",
  fel_definition: "olika definitioner har blandats (t.ex. AKU och registrerad arbetslöshet)",
  vald_baslinje: "startåret är valt så att trenden vänds eller förstoras",
  fel_riktning: "det gick åt andra hållet än talaren säger",
  annan: "passar inte i taxonomin",
};
