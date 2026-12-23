import { NextRequest, NextResponse } from 'next/server';
import { userFromRequest } from '@/lib/auth-user';
import { kundrapport } from '@/lib/kundrapport';
import { createServerClient } from '@/lib/supabase-server';

/** GET ?ar=2026: kundens resultat, moms och bokförda händelser det året, för mobilappen (@/lib/kundrapport). */
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Inte inloggad' }, { status: 401 });
  const ar = Number(request.nextUrl.searchParams.get('ar') ?? new Date().getFullYear());
  if (!Number.isInteger(ar) || ar < 2000 || ar > 2100) return NextResponse.json({ error: 'Året stämmer inte' }, { status: 400 });
  try {
    return NextResponse.json(await kundrapport(createServerClient(), user.id, ar));
  } catch (err) {
    console.error('[rapporter]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Rapporten gick inte att hämta. Försök igen.' }, { status: 500 });
  }
}
