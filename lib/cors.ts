// The open API (/api/v1, /api/mcp) is read-only and public, so any site or agent may call it.

export function cors(res: Response): Response {
  res.headers.set("Access-Control-Allow-Origin", "*");
  res.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.headers.set("Access-Control-Allow-Headers", "Content-Type, Accept, Mcp-Protocol-Version");
  return res;
}
