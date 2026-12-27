import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const rawNext = requestUrl.searchParams.get('next') ?? '/dashboard';
  // Prevent open-redirect attacks (reject "//evil.com", "/\\evil.com", or external URLs)
  const next =
    rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\')
      ? rawNext
      : '/dashboard';

  const rawForwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const isSafeHost =
    Boolean(rawForwardedHost) &&
    /^[a-zA-Z0-9.-]+(?::\d+)?$/.test(rawForwardedHost!) &&
    !rawForwardedHost!.includes('..');
  const origin =
    process.env.NODE_ENV !== 'development' && isSafeHost
      ? `https://${rawForwardedHost}`
      : requestUrl.origin;

  if (code) {
    // Build the redirect response first so cookies can be written to it
    const redirectUrl = new URL(`${origin}${next}`);
    const response = NextResponse.redirect(redirectUrl);

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          // Write auth cookies onto the response so the browser receives them
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      }
    );

    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('onboarding_completed')
          .eq('id', user.id)
          .single();

        if (profile && profile.onboarding_completed === false) {
          const onboardingResponse = NextResponse.redirect(new URL(`${origin}/onboarding`));
          response.cookies.getAll().forEach((cookie) => {
            onboardingResponse.cookies.set(cookie);
          });
          return onboardingResponse;
        }
      }

      return response;
    }
  }

  return NextResponse.redirect(new URL(`${origin}/login?error=expired_token`));
}
