// The public record, requests and the open API, on a throwaway database. Offline.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import type { Evidence, Speech } from "../lib/types";
import { PIPELINE_VERSION } from "../lib/version";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "siffror-rep-"));
process.env.SIFFROR_DB_PATH = path.join(dir, "test.db");
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const text = (id: string, extra: Partial<Speech>): Speech => ({ id, dokId: "", rm: "", dokNummer: "", date: "2026-11-01", heading: "Rubrik", activity: "", number: "", speaker: "Anna Andersson", party: "S", text: "Text.", intressentId: "", relDokId: "", replik: false, url: "https://x.se/a", source: { kind: "debattartikel", outlet: "DN" }, ...extra });

function ev(speechId: string, claimId: string, verdict: Evidence["verdict"], extra: Partial<Evidence> = {}, claimExtra: object = {}): Evidence {
  return {
    version: PIPELINE_VERSION,
    claim: { claimId, speechId, quote: `Citat ${claimId}`, charStart: 0, charEnd: 5, numberText: "8,7 procent", stated: null, quantitySv: "arbetslösheten", populationSv: "Sverige", periodSv: "2026M09", comparisonPeriodSv: "", claimType: "level", topic: "arbetsmarknad", eligible: true, notesSv: "", searchTermsSv: [], extractorModel: "m", ...claimExtra },
    stage: "done",
    candidates: [],
    query: null,
    computation: null,
    comparison: null,
    verdict,
    basis: "ingen",
    web: null,
    reasonSv: "skäl.",
    error: null,
    cost: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
    ms: 0,
    ...extra,
  };
}

const computed = (speechId: string, claimId: string, verdict: Evidence["verdict"]) =>
  ev(speechId, claimId, verdict, {
    basis: "beräknad",
    query: { tableId: "TAB1", operation: "level", selection: [{ variableCode: "Tid", valueCodes: ["2026M09"] }], metadataNotesSv: [], reasoningSv: "", plannerModel: "m" },
    computation: { tableId: "TAB1", sourceId: "scb", sourceShort: "SCB", tableLabel: "Arbetslösa 15–74 år", tableUrl: "", scbUnit: "procent", scale: 1, cells: [{ coords: { Tid: { code: "2026M09", label: "2026M09" } }, value: 8.9 }], result: 8.9, resultUnit: "procent", traceSv: [], tableUpdated: "", retrievedAt: "2026-11-02T00:00:00Z", cacheKeys: [] },
  });

describe("the public record", () => {
  const ids: Record<string, string> = {};
  before(async () => {
    const sdb = await import("../lib/db");
    ids.a = sdb.newId("txt");
    ids.b = sdb.newId("txt");
    ids.p = sdb.newId("txt");
    sdb.saveText(text(ids.a, {}));
    sdb.saveText(text(ids.b, { speaker: "Bo Berg", party: "M", source: { kind: "sociala_medier", outlet: "X" } }));
    sdb.saveText(text(ids.p, { speaker: "Hemlig", party: "S", source: { kind: "privat", outlet: "" } }));
    const save = (speechId: string, evs: Evidence[]) => {
      const run = sdb.createRun({ speechId, extractorModel: "m", plannerModel: "m" });
      for (const e of evs) sdb.saveEvidence(run.id, e);
    };
    save(ids.a, [computed(ids.a, "c_000000000000000a", "stämmer"), ev(ids.a, "c_000000000000000b", "stämmer_inte"), ev(ids.a, "c_000000000000000c", "retorik", {}, { kind: "retorik", rhetoric: { technique: "halmgubbe", explanationSv: "x", targetSv: "M" } })]);
    save(ids.b, [computed(ids.b, "c_000000000000000d", "stämmer_inte"), ev(ids.b, "c_000000000000000e", "ifrågasatt", { version: 1 })]);
    save(ids.p, [ev(ids.p, "c_000000000000000f", "stämmer_inte")]);
  });

  it("tallies parties and people without private texts", async () => {
    const rep = await import("../lib/repository");
    rep.clearRecordCache();
    const rows = rep.records({ publicOnly: true });
    assert.ok(!rows.some((r) => r.evidence.claim.speechId === ids.p));
    const s = rep.partyTallies(rows).find((p) => p.party === "S")!;
    assert.equal(s.statements, 3);
    assert.equal(s.checked, 2);
    assert.equal(s.errors, 1);
    assert.equal(s.rhetoric, 1);
    assert.deepEqual(s.byTechnique, { halmgubbe: 1 });
    const people = rep.personTallies(rows);
    assert.deepEqual(people.map((p) => p.key).sort(), ["anna-andersson", "bo-berg"]);
    assert.equal(rep.personKey("Åsa Öberg (MP)"), "asa-oberg");
  });

  it("drops stale verdicts publicly when a minimum version is set", async () => {
    const rep = await import("../lib/repository");
    process.env.SIFFROR_MIN_VERSION = "2";
    rep.clearRecordCache();
    try {
      assert.ok(!rep.records({ publicOnly: true }).some((r) => r.evidence.claim.claimId === "c_000000000000000e"));
    } finally {
      delete process.env.SIFFROR_MIN_VERSION;
      rep.clearRecordCache();
    }
  });

  it("merges facts from the same table cells, whatever the verdicts", async () => {
    const rep = await import("../lib/repository");
    rep.clearRecordCache();
    const facts = rep.facts(rep.records({ publicOnly: true }));
    assert.equal(facts.length, 1);
    assert.equal(facts[0].value, 8.9);
    assert.equal(facts[0].claimIds.length, 2);
    assert.match(facts[0].statement, /Arbetslösa 15–74 år/);
    assert.deepEqual(rep.searchText(facts, "arbetslös", rep.factText).length, 1);
    assert.deepEqual(rep.searchText(facts, "barnbidrag", rep.factText).length, 0);
  });

  it("answers MCP calls from the public record only", async () => {
    const { handleRpc } = await import("../lib/mcp");
    const rep = await import("../lib/repository");
    rep.clearRecordCache();
    const init = handleRpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }) as { result: { capabilities: object } };
    assert.ok(init.result.capabilities);
    assert.equal(handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
    const list = handleRpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }) as { result: { tools: { name: string }[] } };
    assert.ok(list.result.tools.some((t) => t.name === "search_facts"));
    const call = handleRpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_claims", arguments: { verdict: "stämmer_inte" } } }) as { result: { structuredContent: { claims: { id: string; speaker: string }[] } } };
    const claims = call.result.structuredContent.claims;
    assert.deepEqual(claims.map((c) => c.id).sort(), ["c_000000000000000b", "c_000000000000000d"]);
    assert.ok(!claims.some((c) => c.speaker === "Hemlig"));
    const bad = handleRpc({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope" } }) as { error: { code: number } };
    assert.equal(bad.error.code, -32602);
  });

  it("takes requests in read-only mode, rate-limited, and hides links until approved", async () => {
    process.env.SIFFROR_READONLY = "1";
    try {
      const route = await import("../app/api/requests/route");
      const post = (body: unknown, ip = "9.9.9.9") => route.POST(new Request("http://x/api/requests", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) }));
      assert.equal((await post({ url: "javascript:alert(1)", kind: "debattartikel" })).status, 400);
      assert.equal((await post({ url: "https://x.se/1", kind: "privat" })).status, 400);
      const ok = await post({ url: "https://x.se/1", kind: "debattartikel", note: "hemlig kommentar" });
      assert.equal(ok.status, 200);
      const dup = (await (await post({ url: "https://x.se/1", kind: "debattartikel" })).json()) as { duplicate?: boolean };
      assert.equal(dup.duplicate, true);
      for (let i = 2; i <= 5; i++) assert.equal((await post({ url: `https://x.se/${i}`, kind: "debattartikel" })).status, 200);
      assert.equal((await post({ url: "https://x.se/6", kind: "debattartikel" })).status, 429);
      const list = (await (await route.GET(new Request("http://x/api/requests"))).json()) as { admin: boolean; requests: { url: string | null; note?: string; host: string }[] };
      assert.equal(list.admin, false);
      assert.ok(list.requests.every((r) => r.url === null && r.note === undefined && r.host === "x.se"));
      const patch = await import("../app/api/requests/[id]/route");
      const res = await patch.PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify({ status: "godkänd" }) }), { params: Promise.resolve({ id: "req_x" }) });
      assert.equal(res.status, 403);
    } finally {
      delete process.env.SIFFROR_READONLY;
    }
  });

  it("refuses debate imports and page fetches in read-only mode", async () => {
    process.env.SIFFROR_READONLY = "1";
    try {
      const debates = await import("../app/api/debates/route");
      const article = await import("../app/api/article/route");
      const post = (body: unknown) => new Request("http://x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      assert.equal((await debates.POST(post({ title: "x", date: "2026-01-01", transcript: "A (S): x\nB (M): y" }))).status, 403);
      assert.equal((await article.POST(post({ url: "https://x.se" }))).status, 403);
    } finally {
      delete process.env.SIFFROR_READONLY;
    }
  });
});
