import { NextResponse } from 'next/server';
import { APP_ORIGIN, MCP_URL } from '@/lib/app-url';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    issuer: APP_ORIGIN,
    authorization_endpoint: `${APP_ORIGIN}/mcp/authorize`,
    token_endpoint: `${MCP_URL}/token`,
    registration_endpoint: `${MCP_URL}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post', 'none'],
    code_challenge_methods_supported: ['S256', 'plain'],
    scopes_supported: ['read', 'write'],
  }, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    }
  });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    }
  });
}
