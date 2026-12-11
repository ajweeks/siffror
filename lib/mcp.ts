// A minimal MCP server (Model Context Protocol, streamable HTTP without sessions) over the open
// API's tools (lib/openapi.ts), so someone can point their agent at the site and ask it questions.
// Read-only: no tool writes, calls a model or reads a private text. JSON-RPC 2.0, JSON responses.

import { TOOLS } from "./openapi";

const PROTOCOL = "2025-06-18";

type RpcRequest = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };

const ok = (id: RpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0" as const, id: id ?? null, result });
const fail = (id: RpcRequest["id"], code: number, message: string) => ({ jsonrpc: "2.0" as const, id: id ?? null, error: { code, message } });

/** One JSON-RPC message → its response, or null for a notification. */
export function handleRpc(msg: unknown): object | null {
  if (!msg || typeof msg !== "object" || (msg as RpcRequest).jsonrpc !== "2.0" || typeof (msg as RpcRequest).method !== "string") return fail(null, -32600, "Invalid Request");
  const m = msg as RpcRequest;
  const isNotification = m.id === undefined;
  switch (m.method) {
    case "initialize":
      return ok(m.id, {
        protocolVersion: typeof m.params?.protocolVersion === "string" ? m.params.protocolVersion : PROTOCOL,
        capabilities: { tools: {} },
        serverInfo: { name: "svensk-politisk-retorik", version: "1" },
        instructions:
          "Ett register över granskade påståenden av svenska politiker (riksdagen, debatter, debattartiklar, inlägg) och verifierade fakta med källor. Använd search_facts för fakta, search_claims för vad politiker har sagt och hur det bedömdes. Ange alltid källan och att bedömningarna är maskinella.",
      });
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema, annotations: { readOnlyHint: true } })) });
    case "tools/call": {
      const name = m.params?.name;
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) return fail(m.id, -32602, `Unknown tool: ${String(name)}`);
      try {
        const out = tool.run((m.params?.arguments as Record<string, unknown>) ?? {});
        return ok(m.id, { content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
      } catch (err) {
        return ok(m.id, { content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }], isError: true });
      }
    }
    default:
      if (isNotification) return null;
      return fail(m.id, -32601, `Method not found: ${m.method}`);
  }
}
