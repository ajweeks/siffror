// Read-only mode: the routes that run models or write refuse, and texts marked private stay private.
// Uses a throwaway database, so it runs offline and leaves data/ alone.

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "siffror-ro-"));
process.env.SIFFROR_DB_PATH = path.join(dir, "test.db");

const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("read-only mode", () => {
  let textId = "";
  let oldTextId = "";
  let articleId = "";
  before(async () => {
    const sdb = await import("../lib/db");
    const text = (id: string, extra: object) => sdb.saveText({ id, dokId: "", rm: "", dokNummer: "", date: "2026-01-01", heading: "Rubrik", activity: "", number: "", speaker: "X", party: "-", text: "Text.", intressentId: "", relDokId: "", replik: false, url: "", ...extra });
    textId = sdb.newId("txt");
    text(textId, { source: { kind: "privat", outlet: "" } });
    // Saved before texts had a kind: private, as they were then.
    oldTextId = sdb.newId("txt");
    text(oldTextId, {});
    articleId = sdb.newId("txt");
    text(articleId, { source: { kind: "debattartikel", outlet: "Aftonbladet" } });
    process.env.SIFFROR_READONLY = "1";
  });
  after(() => {
    delete process.env.SIFFROR_READONLY;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("refuses checks and labels with 403", async () => {
    const check = await import("../app/api/check/route");
    const labels = await import("../app/api/labels/route");
    assert.equal((await check.POST(post({ text: "Arbetslösheten är 8,7 procent." }))).status, 403);
    assert.equal((await labels.POST(post({ claimId: "c_0123456789abcdef", verdict: "stämmer" }))).status, 403);
  });

  it("shows debate articles but hides private texts", async () => {
    const sdb = await import("../lib/db");
    const speech = await import("../app/api/speeches/[id]/route");
    const get = (id: string) => speech.GET(new Request("http://x"), { params: Promise.resolve({ id }) });
    const article = await get(articleId);
    assert.equal(article.status, 200);
    // Only checked sentences are quoted; with no run, nothing of the article is served.
    const body = (await article.json()) as { speech: { text: string; excerpt?: boolean } };
    assert.equal(body.speech.excerpt, true);
    assert.equal(body.speech.text, "");
    const release = sdb.newId("txt");
    sdb.saveText({ id: release, dokId: "", rm: "", dokNummer: "", date: "2026-01-01", heading: "Rubrik", activity: "", number: "", speaker: "S", party: "S", text: "Hela pressmeddelandet.", intressentId: "", relDokId: "", replik: false, url: "", source: { kind: "pressmeddelande", outlet: "S" } });
    // Press releases are excerpted too now; only posts are shown whole.
    const cut = (await (await get(release)).json()) as { speech: { text: string; excerpt?: boolean } };
    assert.equal(cut.speech.excerpt, true);
    const post = sdb.newId("txt");
    sdb.saveText({ id: post, dokId: "", rm: "", dokNummer: "", date: "2026-01-01", heading: "Rubrik", activity: "", number: "", speaker: "S", party: "S", text: "Hela inlägget.", intressentId: "", relDokId: "", replik: false, url: "", source: { kind: "sociala_medier", outlet: "X" } });
    const whole = (await (await get(post)).json()) as { speech: { text: string; excerpt?: boolean } };
    assert.equal(whole.speech.text, "Hela inlägget.");
    assert.equal(whole.speech.excerpt, undefined);
    assert.equal((await get(oldTextId)).status, 404);
    const res = await get(textId);
    assert.equal(res.status, 404);
    const list = await import("../app/api/speeches/route");
    const ids = ((await (await list.GET(new Request("http://x/api/speeches?q=Rubrik"))).json()) as { speeches: { id: string }[] }).speeches.map((s) => s.id);
    assert.ok(ids.includes(articleId) && !ids.includes(textId) && !ids.includes(oldTextId), ids.join(","));
    delete process.env.SIFFROR_READONLY;
    const open = await speech.GET(new Request("http://x"), { params: Promise.resolve({ id: textId }) });
    assert.equal(open.status, 200);
    process.env.SIFFROR_READONLY = "1";
  });
});
