// The open API: what it offers, for people (the /fakta page), agents (the MCP endpoint, llms.txt)
// and code (the OpenAPI document). Every handler reads only the public record (lib/repository.ts).

import { claimText, factText, facts, partyTallies, personTallies, publicClaim, records, rowsForPerson, searchText, tally, type Fact, type PublicClaim } from "./repository";
import { search } from "./search";
import { VERDICTS } from "./types";

export const API_NOTE_SV =
  "Uppgifterna är maskinella bedömningar med källor; varje fel har prövats av en andra granskning. Statistiken per parti och person speglar vilka texter som har granskats, inte ett slumpmässigt urval av vad de säger.";

export interface ClaimQuery {
  q?: string;
  party?: string;
  person?: string;
  verdict?: string;
  kind?: string;
  textKind?: string;
  from?: string;
  to?: string;
  limit?: number;
}

const clampLimit = (n: unknown, max = 200, fallback = 20) => Math.min(max, Math.max(1, Number(n) || fallback));

export function searchFacts(q: string, limit?: number): Fact[] {
  return searchText(
    facts(records({ publicOnly: true })).sort((a, b) => b.retrievedAt.localeCompare(a.retrievedAt)),
    q,
    factText,
    clampLimit(limit),
  );
}

export function searchClaims(f: ClaimQuery): PublicClaim[] {
  let rows = records({ publicOnly: true }).filter((r) => r.evidence.stage === "done");
  if (f.party) rows = rows.filter((r) => r.party === f.party);
  if (f.person) rows = rowsForPerson(f.person, rows);
  if (f.verdict) rows = rows.filter((r) => (r.verdict ?? "ingen") === f.verdict);
  if (f.kind) rows = rows.filter((r) => (r.evidence.claim.kind ?? "statistik") === f.kind);
  if (f.textKind) rows = rows.filter((r) => (r.source?.kind ?? "riksdag") === f.textKind);
  if (f.from) rows = rows.filter((r) => r.date >= f.from!);
  if (f.to) rows = rows.filter((r) => r.date <= f.to!);
  const claims = rows.sort((a, b) => b.date.localeCompare(a.date)).map(publicClaim);
  return searchText(claims, f.q ?? "", claimText, clampLimit(f.limit));
}

/** One query over people, texts and statements, filters read from the words (lib/search.ts). */
export function searchAll(q: string, limit?: number) {
  const res = search(q, records({ publicOnly: true }).filter((r) => r.evidence.stage === "done"), clampLimit(limit, 100));
  return { filters: res.query.facets.map(({ type, label }) => ({ type, label })), people: res.people, texts: res.texts, total: res.total, statements: res.statements.map(publicClaim) };
}

export function partyStats() {
  return partyTallies(records({ publicOnly: true }));
}

export function personStats(key: string) {
  const rows = rowsForPerson(key, records({ publicOnly: true }));
  if (!rows.length) return null;
  const t = personTallies(rows)[0];
  return { ...t, ...tally(rows), recent: rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20).map(publicClaim) };
}

export function people(party?: string) {
  return personTallies(records({ publicOnly: true }), party);
}

/** The MCP tools: name, description and input schema (JSON Schema), and how to run each. */
export const TOOLS: { name: string; description: string; inputSchema: Record<string, unknown>; run: (a: Record<string, unknown>) => unknown }[] = [
  {
    name: "search",
    description:
      "Search the whole record in one query, the way a reader would: names, party (code or name), format (debatt, debattartikel, inlägg, pressmeddelande, riksdagen), verdict words (fel, stämmer, ifrågasatt, retorik) and dates ('2026', 'november 2026', '2026-11-30') are read as filters, and the rest is matched fuzzily (typos, word prefixes, parts of compounds). Returns people, texts and statements.",
    inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } }, required: ["query"] },
    run: (a) => ({ note: API_NOTE_SV, ...searchAll(String(a.query ?? ""), Number(a.limit) || undefined) }),
  },
  {
    name: "search_facts",
    description:
      "Search verified facts about Swedish society and politics: figures computed from official statistics (SCB, Eurostat and others), figures from the Riksdag's documents, and sentences quoted word for word from trusted official pages. Each fact has its source and link. Query in Swedish works best (e.g. 'arbetslöshet ungdomar', 'barnbidrag').",
    inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 200 } }, required: ["query"] },
    run: (a) => ({ note: API_NOTE_SV, facts: searchFacts(String(a.query ?? ""), Number(a.limit) || undefined) }),
  },
  {
    name: "search_claims",
    description:
      "Search statements by Swedish politicians (Riksdag speeches, debates, debate articles, social media posts) that have been checked: figures, statements of fact and rhetorical moves (fallacies), each with a verdict, explanation and sources. Filter by party code (S, M, SD, V, C, KD, MP, L), person key, verdict or kind.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        party: { type: "string", enum: ["S", "M", "SD", "V", "C", "KD", "MP", "L"] },
        person: { type: "string", description: "Person key from list_people, e.g. 'magdalena-andersson'." },
        verdict: { type: "string", enum: VERDICTS },
        kind: { type: "string", enum: ["statistik", "förslag", "påstående", "retorik"] },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
    },
    run: (a) => ({
      note: API_NOTE_SV,
      claims: searchClaims({ q: a.query as string, party: a.party as string, person: a.person as string, verdict: a.verdict as string, kind: a.kind as string, limit: Number(a.limit) || undefined }),
    }),
  },
  {
    name: "party_stats",
    description: "Per party: how many statements were checked, how many were correct, wrong (confirmed errors), disputed, and how many rhetorical moves were found.",
    inputSchema: { type: "object", properties: {} },
    run: () => ({ note: API_NOTE_SV, parties: partyStats() }),
  },
  {
    name: "list_people",
    description: "Politicians with checked statements, with their tallies and the key used by person_stats and search_claims.",
    inputSchema: { type: "object", properties: { party: { type: "string" } } },
    run: (a) => ({ note: API_NOTE_SV, people: people(a.party as string | undefined) }),
  },
  {
    name: "person_stats",
    description: "One politician's tallies and most recent checked statements.",
    inputSchema: { type: "object", properties: { person: { type: "string" } }, required: ["person"] },
    run: (a) => personStats(String(a.person ?? "")) ?? { error: "Ingen sådan person i registret." },
  },
];

export function openApiDocument(base: string) {
  const q = (name: string, description: string, schema: Record<string, unknown> = { type: "string" }) => ({ name, in: "query", required: false, description, schema });
  return {
    openapi: "3.1.0",
    info: { title: "Öppet API för granskade politiska påståenden", version: "1", description: API_NOTE_SV },
    servers: [{ url: base }],
    paths: {
      "/api/v1/search": { get: { summary: "Sök i hela registret med en fråga: namn, parti, format, bedömning och datum läses som filter, resten matchas med felstavningar", parameters: [q("q", "Fråga, t.ex. 'SD debattartikel november 2026'"), q("limit", "Högst antal uttalanden (1–100)", { type: "integer" })], responses: { "200": { description: "{ filters, people, texts, total, statements: PublicClaim[] }" } } } },
      "/api/v1/facts": { get: { summary: "Sök bland verifierade fakta", parameters: [q("q", "Sökord"), q("limit", "Högst antal (1–200)", { type: "integer" })], responses: { "200": { description: "{ facts: Fact[] }" } } } },
      "/api/v1/claims": {
        get: {
          summary: "Sök bland granskade påståenden",
          parameters: [q("q", "Sökord"), q("party", "Partikod"), q("person", "Personnyckel"), q("verdict", "Bedömning"), q("kind", "statistik, förslag, påstående eller retorik"), q("textKind", "riksdag, debatt, debattartikel, pressmeddelande, sociala_medier, tal, övrigt"), q("from", "Från datum"), q("to", "Till datum"), q("limit", "Högst antal (1–200)", { type: "integer" })],
          responses: { "200": { description: "{ claims: PublicClaim[] }" } },
        },
      },
      "/api/v1/parties": { get: { summary: "Statistik per parti", responses: { "200": { description: "{ parties: PartyTally[] }" } } } },
      "/api/v1/people": { get: { summary: "Personer med granskade påståenden", parameters: [q("party", "Partikod")], responses: { "200": { description: "{ people: PersonTally[] }" } } } },
      "/api/v1/people/{key}": { get: { summary: "En persons statistik och senaste påståenden", parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "PersonTally & { recent: PublicClaim[] }" }, "404": { description: "Okänd person" } } } },
      "/api/mcp": { post: { summary: "MCP (Model Context Protocol), strömbar HTTP utan session: verktygen search, search_facts, search_claims, party_stats, list_people, person_stats", responses: { "200": { description: "JSON-RPC 2.0" } } } },
    },
  };
}
