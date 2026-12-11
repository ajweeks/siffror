// Reading a debate article, press release or post from its URL, so a reader's request can be checked
// without pasting. Only what the page itself declares is used: its JSON-LD or Open Graph metadata and
// the paragraphs of its <article>. The text is kept locally for the check; the published site shows
// only the checked sentences (lib/excerpt.ts). No model.

import { safeFetchText } from "litmus/lib/safeFetch";

export interface FetchedArticle {
  url: string;
  title: string;
  /** The writers, as the page names them ("Magdalena Andersson, partiordförande (S)"). */
  author: string;
  /** The site's name ("Aftonbladet"), or the host. */
  outlet: string;
  /** ISO date, or "". */
  date: string;
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "", ndash: "–", mdash: "—", hellip: "…", laquo: "«", raquo: "»", rdquo: "”", ldquo: "“", rsquo: "’", lsquo: "‘", aring: "å", auml: "ä", ouml: "ö", Aring: "Å", Auml: "Ä", Ouml: "Ö", eacute: "é" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e] ?? all;
  });
}

const stripTags = (html: string) => decodeEntities(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t ]+/g, " ").trim();

function meta(html: string, key: string): string {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  return tag ? decodeEntities(tag.match(/content=["']([^"']*)["']/i)?.[1] ?? "").trim() : "";
}

/** Every JSON-LD object on the page, flattened out of arrays and @graph. */
function jsonLd(html: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const add = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") {
      out.push(v as Record<string, unknown>);
      const graph = (v as Record<string, unknown>)["@graph"];
      if (graph) add(graph);
    }
  };
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      add(JSON.parse(m[1]));
    } catch {
      // A broken block is skipped.
    }
  }
  return out;
}

const names = (v: unknown): string =>
  Array.isArray(v) ? v.map(names).filter(Boolean).join(", ") : v && typeof v === "object" ? String((v as Record<string, unknown>).name ?? "") : typeof v === "string" ? v : "";

/** Title, writers, outlet, date and body text from a page's HTML. */
export function readArticle(html: string, url: string): FetchedArticle {
  const clean = html.replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, (m) => (/application\/ld\+json/i.test(m) ? m : ""));
  const ld = jsonLd(html).find((o) => /Article|NewsArticle|BlogPosting|Report|SocialMediaPosting|WebPage/i.test(String(o["@type"] ?? ""))) ?? {};
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // Left empty.
  }
  const title = String(ld.headline ?? "") || meta(html, "og:title") || stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const author = names(ld.author) || meta(html, "author") || meta(html, "article:author");
  const outlet = names(ld.publisher) || meta(html, "og:site_name") || host;
  const date = (String(ld.datePublished ?? "") || meta(html, "article:published_time") || meta(html, "date")).slice(0, 10);
  // The body: JSON-LD articleBody when given, else the paragraphs of <article>, else of the page.
  let text = typeof ld.articleBody === "string" ? decodeEntities(ld.articleBody).trim() : "";
  if (text.length < 200) {
    const scope = clean.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ?? clean;
    const paras = [...scope.matchAll(/<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => stripTags(m[2])).filter((p) => p.length > 1);
    text = paras.join("\n\n");
  }
  return { url, title: stripTags(title), author: stripTags(author), outlet: stripTags(outlet), date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "", text };
}

/** Fetch and read a page. Throws with a Swedish message when it can't be read. */
export async function fetchArticle(url: string): Promise<FetchedArticle> {
  let res;
  try {
    res = await safeFetchText(url, { maxBytes: 3_000_000, timeoutMs: 15_000, headers: { "User-Agent": "Mozilla/5.0 (compatible; granskning/1.0)", Accept: "text/html,application/xhtml+xml" } });
  } catch (err) {
    throw new Error(`Sidan kunde inte hämtas: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (res.status >= 400) throw new Error(`Sidan svarade med status ${res.status}.`);
  if (!/html/i.test(res.contentType)) throw new Error("Sidan är inte en webbsida (HTML).");
  const a = readArticle(res.text, res.url);
  if (a.text.length < 100) throw new Error("Ingen brödtext hittades på sidan. Klistra in texten i stället.");
  return a;
}
