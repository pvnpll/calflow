import { NextResponse } from 'next/server';
import { APP_ORIGIN } from '@/lib/app-url';
import { safeNextPath } from '@/lib/redirect';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const next = safeNextPath(requestUrl.searchParams.get('next'), '/');
  const origin = process.env.NODE_ENV === 'development' ? requestUrl.origin : APP_ORIGIN;

  if (code) {
    const supabase = await createClient();
    await supabase.auth.exchangeCodeForSession(code);
  }

  return NextResponse.redirect(`${origin}${next}`);
}
