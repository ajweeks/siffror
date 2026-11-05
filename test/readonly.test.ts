// Read-only mode: the routes that run models or write refuse, and pasted texts stay private.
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
  before(async () => {
    const sdb = await import("../lib/db");
    textId = sdb.newId("txt");
    sdb.saveText({ id: textId, dokId: "", rm: "", dokNummer: "", date: "2026-01-01", heading: "Privat", activity: "", number: "", speaker: "X", party: "-", text: "Hemligt.", intressentId: "", relDokId: "", replik: false, url: "" });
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

  it("hides pasted texts", async () => {
    const speech = await import("../app/api/speeches/[id]/route");
    const res = await speech.GET(new Request("http://x"), { params: Promise.resolve({ id: textId }) });
    assert.equal(res.status, 404);
    delete process.env.SIFFROR_READONLY;
    const open = await speech.GET(new Request("http://x"), { params: Promise.resolve({ id: textId }) });
    assert.equal(open.status, 200);
    process.env.SIFFROR_READONLY = "1";
  });
});
