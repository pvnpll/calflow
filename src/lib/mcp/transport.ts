import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createCalflowMcpServer } from "./server";
import { createClient } from "@supabase/supabase-js";
import { isValidTimezone } from "@/lib/date";

/**
 * For stateless HTTP mode in MCP SDK, each HTTP request must create a fresh
 * instance of WebStandardStreamableHTTPServerTransport and attach it to a server.
 */
export async function handleStatelessMcpRequest(webRequest: Request, authInfo: any) {
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // Stateless per-request
    enableDnsRebindingProtection: false,
    enableJsonResponse: true,
  } as any);
  const defaultSource = authInfo?.clientName || 'claude';
  const server = createCalflowMcpServer(authInfo, defaultSource as any);
  await server.connect(transport);
  return transport.handleRequest(webRequest, { authInfo });
}

// Helper to validate bearer tokens
export async function authenticateToken(req: Request) {
  let token = "";
  
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    token = authHeader.split(" ")[1];
  } else {
    // Fallback to query parameter for SSE (GET)
    try {
      const url = new URL(req.url);
      const queryToken = url.searchParams.get("token");
      if (queryToken) {
        token = queryToken;
      }
    } catch {
      // ignore URL parsing error
    }
  }
  
  if (!token) return null;
  
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
  
  const { TABLES } = await import('@/lib/db-tables');
  
  const { data, error } = await admin
    .from(TABLES.MCP_TOKENS)
    .select("user_id, client_id")
    .eq("access_token", token)
    .neq("client_id", "apple-shortcut")
    .single();
    
  if (error || !data) {
    return null;
  }
  
  // The user's timezone lets MCP tools resolve "today" to their local date.
  const { data: tzRow } = await admin
    .from(TABLES.USER_PROFILES)
    .select("timezone")
    .eq("user_id", data.user_id)
    .maybeSingle();
  const timezone = isValidTimezone(tzRow?.timezone) ? tzRow?.timezone : undefined;

  const userAgent = req.headers.get("user-agent")?.toLowerCase() || "";
  let clientName = 'claude';
  if (data.client_id?.startsWith('claude_')) {
    clientName = 'claude';
  } else if (userAgent.includes('chatgpt') || userAgent.includes('openai') || data.client_id?.startsWith('mcp_') || data.client_id === 'personal-access-token') {
    clientName = 'chatgpt';
  }

  return { 
    token, 
    clientId: data.client_id || "unknown", 
    clientName,
    scopes: [], 
    extra: { userId: data.user_id, timezone }
  };
}

