import { NextResponse, type NextRequest } from 'next/server';

/**
 * Route protection (Architecture.md §10).
 *
 * This is defence in depth. It checks only for the presence of a session cookie, because
 * middleware runs on the Edge runtime where the argon2 and Prisma dependencies of the
 * auth config cannot load. Authorization — is this actor allowed to do this — happens in
 * `requireRole()` inside every loader, action and route handler (Rules.md §9).
 */

const PUBLIC_PATHS = ['/login', '/api/auth', '/api/health'];
const SESSION_COOKIES = ['authjs.session-token', '__Secure-authjs.session-token'];

export function middleware(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  if (PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) {
    return NextResponse.next();
  }

  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  if (hasSession) return NextResponse.next();

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } },
      { status: 401 },
    );
  }

  const login = new URL('/login', request.url);
  // Preserve where they were going so sign-in returns them to it.
  login.searchParams.set('next', `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except Next's own assets and the favicon.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
