// Public links must be stable across deployment aliases, forwarded hosts and local builds.
export const APP_ORIGIN = 'https://calflow.pvnpll.in';
export const MCP_URL = `${APP_ORIGIN}/api/mcp`;

// Local auth must finish on the same origin that stored the code verifier.
export function authCallbackUrl() {
  const origin = process.env.NODE_ENV === 'development' ? window.location.origin : APP_ORIGIN;
  return `${origin}/auth/callback`;
}
