import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const protectedPaths = [
    '/onboarding',
    '/dashboard',
    '/jobs',
    '/interviews',
    '/prep',
    '/arena',
    '/practice',
    '/resumes',
    '/resume',
    '/settings',
    '/report',
  ];
  const isGuestAllowedPath = request.nextUrl.pathname === '/resumes/new';
  const isProtectedPath =
    !isGuestAllowedPath &&
    protectedPaths.some((path) => request.nextUrl.pathname.startsWith(path));

  // Skip remote Supabase auth call when no session cookie exists at all.
  const hasAuthCookie = request.cookies.getAll().some((c) => c.name.startsWith('sb-'));
  if (!hasAuthCookie) {
    if (isProtectedPath) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      return NextResponse.redirect(url);
    }
    return supabaseResponse;
  }

  // Refresh auth token
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtectedPath && !user) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  // Return a real HTTP 404 for malformed UUID routes before loading.tsx streams a 200 header.
  const uuidRouteMatch = request.nextUrl.pathname.match(/^\/(arena|report)\/([^/]+)(?:\/|$)/);
  if (uuidRouteMatch) {
    const candidateId = uuidRouteMatch[2];
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      candidateId
    );
    if (!isUuid) {
      const notFoundUrl = request.nextUrl.clone();
      notFoundUrl.pathname = '/_trace-not-found';
      return NextResponse.rewrite(notFoundUrl, { status: 404 });
    }
  }

  return supabaseResponse;
}
