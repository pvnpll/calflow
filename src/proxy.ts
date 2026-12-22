import { NextResponse, type NextRequest } from 'next/server';
import { APP_ORIGIN } from '@/lib/app-url';
import { updateSession } from '@/lib/supabase/middleware';

export async function proxy(request: NextRequest) {
  // Start browser sessions on the same domain that receives email and OAuth callbacks.
  const { pathname, search } = request.nextUrl;
  if (
    process.env.VERCEL_ENV === 'production' &&
    request.method === 'GET' &&
    request.headers.get('host') !== new URL(APP_ORIGIN).host &&
    !pathname.startsWith('/api/') &&
    !pathname.startsWith('/.well-known/') &&
    !pathname.startsWith('/_next/')
  ) {
    return NextResponse.redirect(`${APP_ORIGIN}${pathname}${search}`);
  }

  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * Feel free to modify this pattern to include more paths.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
