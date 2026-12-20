// Un petit client MCP (transport HTTP « streamable ») : de quoi lister les outils d'un serveur et les appeler.
// Sert aux agents qui tournent sur l'IA locale (moteur/ollama.ts) : le moteur parle lui-même au serveur MCP,
// rien ne passe par Claude.

export interface McpTool { name: string; description?: string; inputSchema?: unknown; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }
export interface McpClient { tools: McpTool[]; call(name: string, args: Record<string, unknown>): Promise<string>; close(): Promise<void> }

type Fetch = typeof fetch;

/** La dernière réponse JSON-RPC d'un flux SSE, ou le JSON tel quel. */
export function rpcBody(text: string, contentType: string | null): any {
  if (!text.trim()) return null;
  if (contentType?.includes('text/event-stream')) {
    const datas = text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
    for (let i = datas.length - 1; i >= 0; i--) {
      try { const o = JSON.parse(datas[i]!); if (o && ('result' in o || 'error' in o)) return o; } catch { /* morceau illisible */ }
    }
    return null;
  }
  return JSON.parse(text);
}

/** Le texte d'un résultat d'outil MCP (morceaux texte réunis ; le reste décrit en une ligne). */
export function toolText(result: any): string {
  const parts = Array.isArray(result?.content) ? result.content : [];
  const text = parts.map((p: any) => (p?.type === 'text' ? String(p.text ?? '') : `[${p?.type ?? 'contenu'} non lu]`)).join('\n').trim();
  const body = text || (result?.structuredContent ? JSON.stringify(result.structuredContent) : '');
  return result?.isError ? `ERREUR : ${body || 'l’outil a échoué'}` : body;
}

/** Se connecte à un serveur MCP en HTTP : initialize, puis la liste des outils. */
export async function connectMcp(url: string, o: { fetch?: Fetch; timeoutMs?: number; name?: string } = {}): Promise<McpClient> {
  const f = o.fetch ?? fetch;
  const ms = o.timeoutMs ?? 60_000;
  let session: string | null = null;
  let id = 0;
  const send = async (method: string, params: unknown, notify = false) => {
    const res = await f(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(session ? { 'mcp-session-id': session } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notify ? {} : { id: ++id }) }),
      signal: AbortSignal.timeout(ms),
    });
    session = res.headers.get('mcp-session-id') ?? session;
    const text = await res.text();
    if (!res.ok && !(notify && res.status === 202)) throw new Error(`${o.name ?? 'serveur MCP'} : ${res.status} sur ${method}`);
    if (notify) return null;
    const body = rpcBody(text, res.headers.get('content-type'));
    if (!body) throw new Error(`${o.name ?? 'serveur MCP'} : pas de réponse à ${method}`);
    if (body.error) throw new Error(`${o.name ?? 'serveur MCP'} : ${body.error.message ?? 'erreur'} (${method})`);
    return body.result;
  };
  await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'qg-aylabs-moteur', version: '1' } });
  await send('notifications/initialized', {}, true);
  const tools: McpTool[] = [];
  let cursor: string | undefined;
  do {
    const r = await send('tools/list', cursor ? { cursor } : {});
    tools.push(...(r?.tools ?? []));
    cursor = r?.nextCursor;
  } while (cursor);
  return {
    tools,
    call: async (name, args) => toolText(await send('tools/call', { name, arguments: args })),
    close: async () => {
      if (!session) return;
      await f(url, { method: 'DELETE', headers: { 'mcp-session-id': session }, signal: AbortSignal.timeout(5_000) }).catch(() => undefined);
    },
  };
}
