import { API_NOTE_SV, TOOLS } from "@/lib/openapi";
import { SITE_NAME } from "@/lib/site";

export const dynamic = "force-dynamic";

/** GET /llms.txt: how an agent can use the record. */
export function GET(req: Request) {
  const base = process.env.SIFFROR_PUBLIC_URL || new URL(req.url).origin;
  const text = `# ${SITE_NAME}

> An open record of statements by Swedish politicians (Riksdag speeches, TV and radio debates, debate articles, social media posts), each checked: figures against official statistics, proposals against the parties' own documents, statements of fact against trusted official pages, and rhetorical moves (fallacies) named. Every accusation passed a second, adversarial review. Text is in Swedish.

${API_NOTE_SV}

## MCP

- Endpoint: ${base}/api/mcp (streamable HTTP, stateless, read-only)
${TOOLS.map((t) => `- \`${t.name}\`: ${t.description}`).join("\n")}

## HTTP API (JSON, no key, CORS open)

- [OpenAPI](${base}/api/v1/openapi.json)
- ${base}/api/v1/facts?q=arbetslöshet — verified facts with sources
- ${base}/api/v1/claims?q=&party=S&verdict=stämmer_inte — checked statements
- ${base}/api/v1/parties — per-party tallies
- ${base}/api/v1/people?party=M — politicians with checked statements
- ${base}/api/v1/people/{key} — one politician

When citing, link the source in each record and say the verdicts are machine-made and reviewed, not final.
`;
  return new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
