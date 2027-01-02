import { NextRequest, NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { bokforingsar } from '@/lib/bokforingsar';
import { createServerClient } from '@/lib/supabase-server';

/** GET ?ar=2026: kundens bokföring ett räkenskapsår, till rapporterna i portalen (@/lib/bokforingsar). Utan ar det senaste året. */
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  try {
    return NextResponse.json(await bokforingsar(createServerClient(), user.id, request.nextUrl.searchParams.get('ar')));
  } catch (err) {
    console.error('[rapporter/bokforing]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Rapporten gick inte att hämta. Försök igen.' }, { status: 500 });
  }
}
