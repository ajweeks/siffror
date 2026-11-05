// Feedback and spending, on a throwaway database.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { BadRequest } from "litmus/lib/api";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "siffror-fb-"));
process.env.SIFFROR_DB_PATH = path.join(dir, "test.db");
after(() => fs.rmSync(dir, { recursive: true, force: true }));

const req = (body: unknown, ip = "1.2.3.4", headers: Record<string, string> = {}) =>
  new Request("http://x/api/feedback", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip, ...headers }, body: JSON.stringify(body) });
const good = { kind: "fel_bedömning", message: "SCB visar 8,7 procent för februari.", claimId: "c_0123456789abcdef" };

describe("feedback", () => {
  it("validates reports and drops honeypot submissions", async () => {
    const { parseFeedback } = await import("../lib/feedback");
    assert.equal(parseFeedback({ ...good, website: "http://spam" }), null);
    assert.throws(() => parseFeedback({ ...good, kind: "x" }), BadRequest);
    assert.throws(() => parseFeedback({ ...good, message: "kort" }), BadRequest);
    assert.equal(parseFeedback({ ...good, claimId: "nonsense" })!.claimId, null);
  });

  it("is accepted in read-only mode, rate-limited per client, and readable only by an admin", async () => {
    process.env.SIFFROR_READONLY = "1";
    process.env.SIFFROR_ADMIN_TOKEN = "a-long-admin-token-123";
    try {
      const route = await import("../app/api/feedback/route");
      for (let i = 0; i < 5; i++) assert.equal((await route.POST(req(good))).status, 200);
      assert.equal((await route.POST(req(good))).status, 429);
      assert.equal((await route.POST(req(good, "5.6.7.8"))).status, 200);
      assert.equal((await route.GET(new Request("http://x/api/feedback"))).status, 403);
      assert.equal((await route.GET(new Request("http://x/api/feedback", { headers: { "x-admin-token": "wrong-token-of-same-len" } }))).status, 403);
      const ok = await route.GET(new Request("http://x/api/feedback", { headers: { "x-admin-token": "a-long-admin-token-123" } }));
      assert.equal(ok.status, 200);
      const { feedback } = (await ok.json()) as { feedback: { id: string }[] };
      assert.equal(feedback.length, 6);
      const patch = await route.PATCH(new Request("http://x", { method: "PATCH", headers: { "x-admin-token": "a-long-admin-token-123" }, body: JSON.stringify({ id: feedback[0].id, status: "åtgärdad" }) }));
      assert.equal(patch.status, 200);
    } finally {
      delete process.env.SIFFROR_READONLY;
      delete process.env.SIFFROR_ADMIN_TOKEN;
    }
  });
});

describe("spending", () => {
  it("sums finished runs, and estimates unfinished ones from their claims", async () => {
    const sdb = await import("../lib/db");
    const ev = (id: string, cost: number) => ({ claim: { claimId: id, speechId: "HD0000-1", topic: "annat", eligible: true }, verdict: null, comparison: null, query: null, basis: "ingen", cost: { inputTokens: 0, outputTokens: 0, costUsd: cost } }) as never;
    const a = sdb.createRun({ speechId: "HD0000-1", extractorModel: "m", plannerModel: "m" });
    sdb.saveEvidence(a.id, ev("c_aaaaaaaaaaaaaaaa", 0.5));
    sdb.finishRun(a.id, { inputTokens: 0, outputTokens: 0, costUsd: 0.75 }, 1000);
    const b = sdb.createRun({ speechId: "HD0000-2", extractorModel: "m", plannerModel: "m" });
    sdb.saveEvidence(b.id, ev("c_bbbbbbbbbbbbbbbb", 0.2));
    sdb.saveEvidence(b.id, ev("c_cccccccccccccccc", 0.1));
    const s = sdb.spendSummary();
    assert.equal(s.runs, 2);
    assert.equal(s.estimatedRuns, 1);
    assert.equal(s.claims, 3);
    assert.ok(Math.abs(s.costUsd - 1.05) < 1e-9, String(s.costUsd));
  });
});
