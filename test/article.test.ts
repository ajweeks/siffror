// Reading an article page. Offline.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeEntities, readArticle } from "../lib/article";

const body = "Arbetslösheten är 8,7 procent. ".repeat(10);

describe("article pages", () => {
  it("prefers JSON-LD", () => {
    const html = `<html><head><title>X | Tidningen</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"NewsArticle","headline":"Vi ger vården en miljard","author":[{"@type":"Person","name":"Anna Svensson"}],"publisher":{"@type":"Organization","name":"Aftonbladet"},"datePublished":"2026-11-02T06:00:00+01:00","articleBody":"${body}"}</script>
</head><body><nav><p>Meny</p></nav><article><p>Annat.</p></article></body></html>`;
    const a = readArticle(html, "https://www.aftonbladet.se/debatt/a/x");
    assert.equal(a.title, "Vi ger vården en miljard");
    assert.equal(a.author, "Anna Svensson");
    assert.equal(a.outlet, "Aftonbladet");
    assert.equal(a.date, "2026-11-02");
    assert.equal(a.text, body.trim());
  });

  it("falls back to Open Graph and the paragraphs of <article>", () => {
    const html = `<html><head><meta property="og:title" content="R&auml;tt om skatten"><meta property="og:site_name" content="DN"><meta property="article:published_time" content="2026-10-01T08:00:00Z"><meta name="author" content="Per P"></head>
<body><header><p>Logga in</p></header><article><h2>Ingress</h2><p>${body}</p><p>Andra stycket &amp; mer.</p></article><footer><p>Kontakt</p></footer></body></html>`;
    const a = readArticle(html, "https://www.dn.se/debatt/x/");
    assert.equal(a.title, "Rätt om skatten");
    assert.equal(a.outlet, "DN");
    assert.equal(a.author, "Per P");
    assert.equal(a.date, "2026-10-01");
    assert.equal(a.text, `Ingress\n\n${body.trim()}\n\nAndra stycket & mer.`);
  });

  it("decodes entities", () => {
    assert.equal(decodeEntities("&#229;&#x00e4;&ouml; &amp; &hellip;"), "åäö & …");
  });
});
