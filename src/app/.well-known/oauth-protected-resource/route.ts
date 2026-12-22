import { NextResponse } from 'next/server';
import { APP_ORIGIN, MCP_URL } from '@/lib/app-url';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    resource: MCP_URL,
    authorization_servers: [APP_ORIGIN],
    scopes_supported: ['read', 'write'],
    bearer_methods_supported: ['header'],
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
